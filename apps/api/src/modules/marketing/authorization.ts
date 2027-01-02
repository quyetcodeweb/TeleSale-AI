import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { z } from "zod";

// Adapter primitives only. No callback endpoint, registered app or network client.
export type Binding = {
  owner: string;
  account: string;
  provider: "FACEBOOK_PAGE" | "INSTAGRAM" | "ZALO_OA";
};
export const scopeKey = (b: Binding) =>
  JSON.stringify([b.owner, b.provider, b.account]);
const opaque = () => randomBytes(32).toString("base64url");

export class AuthorizationFlow {
  private pending = new Map<
    string,
    { scope: string; session: string; until: number; verifier: string }
  >();
  constructor(private readonly callback: string) {
    const url = new URL(callback);
    if (
      url.protocol !== "https:" ||
      url.hash ||
      url.username ||
      url.password ||
      url.href !== callback
    )
      throw Error("Invalid callback");
  }
  start(binding: Binding, session: string) {
    const now = Date.now();
    for (const [key, flow] of this.pending)
      if (flow.until <= now || flow.scope === scopeKey(binding))
        this.pending.delete(key);
    const state = opaque(),
      verifier = opaque();
    this.pending.set(state, {
      session,
      scope: scopeKey(binding),
      until: now + 300000,
      verifier,
    });
    return {
      state,
      redirect_uri: this.callback,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    };
  }
  consume(binding: Binding, session: string, state: string, redirect: string) {
    const flow = this.pending.get(state);
    if (
      !flow ||
      flow.until <= Date.now() ||
      flow.session !== session ||
      flow.scope !== scopeKey(binding) ||
      redirect !== this.callback
    )
      throw Error("Invalid callback");
    this.pending.delete(state);
    return flow.verifier;
  }
  cancel(binding: Binding) {
    for (const [key, flow] of this.pending)
      if (flow.scope === scopeKey(binding)) this.pending.delete(key);
  }
}

const tokens = z.strictObject({
  access: z.string().min(1),
  refresh: z.string().min(1).optional(),
  expires: z.number().int().positive(),
  scopes: z.array(z.string().min(1)).min(1),
});
type Tokens = z.infer<typeof tokens>;
export class ChannelVault {
  constructor(
    private readonly key: Buffer,
    readonly keyId: string,
  ) {
    if (key.length !== 32 || !keyId) throw Error("Missing social key");
  }
  private aad(b: Binding) {
    return Buffer.from(JSON.stringify(["social", this.keyId, scopeKey(b)]));
  }
  seal(b: Binding, value: Tokens) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(this.aad(b));
    const body = Buffer.concat([
      cipher.update(JSON.stringify(tokens.parse(value)), "utf8"),
      cipher.final(),
    ]);
    return {
      keyId: this.keyId,
      ciphertext: Buffer.concat([iv, cipher.getAuthTag(), body]).toString(
        "base64url",
      ),
    };
  }
  read(
    b: Binding,
    row: { keyId: string; ciphertext: string } | undefined,
    permission: string,
  ) {
    if (!row || row.keyId !== this.keyId) return null;
    try {
      const raw = Buffer.from(row.ciphertext, "base64url");
      const cipher = createDecipheriv(
        "aes-256-gcm",
        this.key,
        raw.subarray(0, 12),
      );
      cipher.setAAD(this.aad(b));
      cipher.setAuthTag(raw.subarray(12, 28));
      const secret = tokens.parse(
        JSON.parse(
          Buffer.concat([
            cipher.update(raw.subarray(28)),
            cipher.final(),
          ]).toString(),
        ),
      );
      return secret.expires > Date.now() && secret.scopes.includes(permission)
        ? secret.access
        : null;
    } catch {
      return null;
    }
  }
}
export interface CredentialStore {
  remove(scope: string): Promise<void>;
  read(
    scope: string,
  ): Promise<{ keyId: string; ciphertext: string } | undefined>;
}
export class ChannelSession {
  constructor(
    private flow: AuthorizationFlow,
    private vault: ChannelVault,
    private store: CredentialStore,
  ) {}
  async token(binding: Binding, permission: string) {
    return this.vault.read(
      binding,
      await this.store.read(scopeKey(binding)),
      permission,
    );
  }
  async disconnect(binding: Binding) {
    this.flow.cancel(binding);
    await this.store.remove(scopeKey(binding));
  }
}
