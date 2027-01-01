import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
import { z } from "zod";

// No default or environment-based keys. An approved deployment must provision
// the wrapping and lookup keys separately from the database.
export const locationSchema = z
  .strictObject({
    address: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .regex(/^[^\p{Cc}\p{Cf}<>"\\]+$/u)
      .optional(),
    point: z
      .strictObject({
        lat: z.number().min(-85.051128).max(85.051128),
        lng: z.number().min(-180).max(180),
      })
      .optional(),
  })
  .refine((v) => !!v.address || !!v.point);
export type CustomerLocation = z.infer<typeof locationSchema>;
export const surveySchema = z.strictObject({
  provider: z.enum([
    "UNKNOWN",
    "NONE",
    "FPT",
    "VNPT",
    "VIETTEL",
    "SCTV",
    "OTHER",
  ]),
  services: z
    .array(z.enum(["INTERNET", "TV", "CAMERA", "MOBILE", "OTHER"]))
    .max(5)
    .refine((v) => new Set(v).size === v.length),
  potential: z.enum(["UNKNOWN", "YES", "NO"]),
  result: z
    .enum([
      "NOT_REACHED",
      "NO_ANSWER",
      "NO_INTEREST",
      "INTERESTED",
      "FOLLOW_UP",
      "EXISTING_CUSTOMER",
    ])
    .optional(),
  visitOn: z.iso.date().optional(),
});
export type Survey = z.infer<typeof surveySchema>;
const identity = z.strictObject({
  survey: surveySchema.optional(),
  surveyConsentAt: z.iso.datetime().optional(),
  location: locationSchema.optional(),
  exportAllowed: z.boolean().optional(),
  locationConsentAt: z.iso.datetime().optional(),
  name: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .refine((s) => !/[\p{Cc}]/u.test(s)),
  phone: z.string().regex(/^\+[1-9][0-9]{6,14}$/),
});
type Scope = { ownerId: string; contactId: string };
type Identity = z.infer<typeof identity>;
const envelope = z.strictObject({
  version: z.literal(1),
  keyId: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/),
  lookup: z.string().regex(/^[a-f0-9]{64}$/),
  wrapped: z.string().regex(/^[A-Za-z0-9_-]{80}$/),
  ciphertext: z.string().regex(/^[A-Za-z0-9_-]{40,2048}$/),
});
type Sealed = z.infer<typeof envelope>;
function seal(key: Buffer, clear: Buffer, aad: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  cipher.setAAD(aad);
  return Buffer.concat([
    iv,
    cipher.update(clear),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64url");
}
function open(key: Buffer, value: string, aad: Buffer) {
  const blob = Buffer.from(value, "base64url");
  if (blob.toString("base64url") !== value) throw Error("Invalid envelope");
  const decipher = createDecipheriv("aes-256-gcm", key, blob.subarray(0, 12), {
    authTagLength: 16,
  });
  decipher.setAAD(aad);
  decipher.setAuthTag(blob.subarray(-16));
  return Buffer.concat([
    decipher.update(blob.subarray(12, -16)),
    decipher.final(),
  ]);
}
function context(scope: Scope, lookup: string, keyId: string) {
  return Buffer.from(
    JSON.stringify([
      "tsai/contact/v1",
      scope.ownerId,
      scope.contactId,
      lookup,
      keyId,
    ]),
  );
}

export class ContactVault {
  readonly #master: Buffer;
  readonly #index: Buffer;
  constructor(
    private readonly keyId: string,
    master: Buffer,
    index: Buffer,
  ) {
    if (
      !envelope.shape.keyId.safeParse(keyId).success ||
      master.length !== 32 ||
      index.length !== 32 ||
      master.equals(index)
    )
      throw Error("Invalid contact keys");
    this.#master = Buffer.from(master);
    this.#index = Buffer.from(index);
  }
  lookup(ownerId: string, phone: string) {
    if (!identity.shape.phone.safeParse(phone).success)
      throw Error("Canonical E.164 required");
    return createHmac("sha256", this.#index)
      .update(JSON.stringify(["tsai/phone/v1", ownerId, phone]))
      .digest("hex");
  }
  encrypt(scope: Scope, person: Identity): Sealed {
    const parsed = identity.safeParse(person);
    if (!parsed.success) throw Error("Invalid identity");
    const lookup = this.lookup(scope.ownerId, parsed.data.phone);
    const aad = context(scope, lookup, this.keyId);
    const dek = randomBytes(32);
    const clear = Buffer.from(JSON.stringify(parsed.data));
    try {
      return {
        version: 1,
        keyId: this.keyId,
        lookup,
        wrapped: seal(this.#master, dek, aad),
        ciphertext: seal(dek, clear, aad),
      };
    } finally {
      dek.fill(0);
      clear.fill(0);
    }
  }
  decrypt(scope: Scope, input: unknown): Identity {
    let dek: Buffer | undefined;
    let clear: Buffer | undefined;
    try {
      const row = envelope.parse(input);
      if (row.keyId !== this.keyId) throw Error();
      const aad = context(scope, row.lookup, row.keyId);
      dek = open(this.#master, row.wrapped, aad);
      clear = open(dek, row.ciphertext, aad);
      const value = identity.parse(JSON.parse(clear.toString("utf8")));
      if (this.lookup(scope.ownerId, value.phone) !== row.lookup) throw Error();
      return value;
    } catch {
      throw Error("Contact unavailable");
    } finally {
      dek?.fill(0);
      clear?.fill(0);
    }
  }
}
