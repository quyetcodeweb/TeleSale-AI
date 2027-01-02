import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { scopeKey, type Binding } from "./authorization.js";

export type Intent = Binding & {
  kind: "POST" | "MESSAGE";
  target: string;
  version: string;
  contentHash: string;
  mediaHash: string;
  factHash: string;
  scheduledAt: number;
  mode: "API";
};
export function fingerprint(v: Intent) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        scopeKey(v),
        v.kind,
        v.target,
        v.version,
        v.contentHash,
        v.mediaHash,
        v.factHash,
        v.scheduledAt,
        v.mode,
      ]),
    )
    .digest("hex");
}
export type Grant = {
  id: string;
  digest: string;
  expires: number;
  revoked: boolean;
  confirmed: boolean;
};
export type Access = {
  connected: boolean;
  enabled: boolean;
  scope: boolean;
  allowedNow: boolean;
  g2: boolean;
  g3: boolean;
};
export type Outcome = "UNKNOWN" | "CONFIRMED" | "NOT_SENT";
export interface AttemptLog {
  // Atomic insert and audit. A duplicate approval cannot be sent under a new operation key.
  reserve(scope: string, grantId: string, digest: string): Promise<boolean>;
  settle(
    scope: string,
    grantId: string,
    digest: string,
    status: Exclude<Outcome, "UNKNOWN">,
  ): Promise<boolean>;
}
// Deliberately has no controller, production store or background worker before G2/G3.
export async function dispatch(
  intent: Intent,
  approval: Grant,
  access: () => Access,
  log: AttemptLog,
  send: (snapshot: Readonly<Intent>) => Promise<Outcome>,
) {
  const snapshot = Object.freeze({ ...intent });
  const digest = fingerprint(snapshot),
    scope = scopeKey(snapshot),
    id = approval.id;
  function eligible() {
    const a = access(),
      now = Date.now();
    return (
      a.enabled &&
      a.connected &&
      a.scope &&
      a.allowedNow &&
      a.g2 &&
      a.g3 &&
      approval.id === id &&
      !!id &&
      approval.confirmed &&
      !approval.revoked &&
      approval.expires > now &&
      approval.digest === digest &&
      snapshot.mode === "API" &&
      snapshot.scheduledAt <= now &&
      ["FACEBOOK_PAGE", "INSTAGRAM", "ZALO_OA"].includes(snapshot.provider)
    );
  }
  if (!eligible()) return "BLOCKED";
  if (!(await log.reserve(scope, id, digest))) return "DUPLICATE";
  if (!eligible()) {
    await log.settle(scope, id, digest, "NOT_SENT");
    return "BLOCKED";
  }
  try {
    const result = await send(snapshot);
    if (result !== "UNKNOWN" && (await log.settle(scope, id, digest, result)))
      return result;
  } catch {
    /* Timeout or missing acknowledgement. Reconcile without retry. */
  }
  return "UNKNOWN";
}

export async function reconcile(
  intent: Intent,
  grantId: string,
  log: AttemptLog,
  lookup: () => Promise<{ digest: string; status: Outcome }>,
) {
  const expected = fingerprint(intent);
  const proof = await lookup();
  if (proof.status === "UNKNOWN" || proof.digest !== expected) return false;
  return log.settle(scopeKey(intent), grantId, expected, proof.status);
}

// An adapter must select the provider-specific format and signed fields before decoding.
export function validSignature(body: Buffer, signature: string, key: Buffer) {
  if (!key.length || !/^sha256=[0-9a-f]{64}$/.test(signature)) return false;
  return timingSafeEqual(
    createHmac("sha256", key).update(body).digest(),
    Buffer.from(signature.slice(7), "hex"),
  );
}
export async function receiveEvent(
  binding: Binding,
  raw: Buffer,
  signature: string,
  key: Buffer,
  decode: (body: Buffer) => { account: string; eventId: string; at: number },
  insert: (scope: string, eventId: string) => Promise<boolean>,
) {
  if (raw.length > 262144 || !validSignature(raw, signature, key))
    return "REJECTED";
  let event;
  try {
    event = decode(raw);
  } catch {
    return "REJECTED";
  }
  if (
    event.account !== binding.account ||
    !event.eventId ||
    !Number.isSafeInteger(event.at) ||
    Math.abs(Date.now() - event.at) > 300000
  )
    return "REJECTED";
  return (await insert(scopeKey(binding), event.eventId))
    ? "ACCEPTED"
    : "DUPLICATE";
}
