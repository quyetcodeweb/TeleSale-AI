import { z } from "zod";
import { createHash } from "node:crypto";

export function validCrmKeys(env: NodeJS.ProcessEnv) {
  const a = env.CRM_WRAPPING_KEY,
    b = env.CRM_LOOKUP_KEY;
  if (!a || !b || a === b) return false;
  for (const raw of [a, b]) {
    const bytes = Buffer.from(raw, "base64url");
    if (bytes.length !== 32 || bytes.toString("base64url") !== raw)
      return false;
  }
  return (
    createHash("sha256")
      .update(a + "." + b)
      .digest("hex")
      .slice(0, 24) === env.CRM_KEY_ID
  );
}
const project = /^[a-z0-9]{20}$/;
export const pooler = (role: "ts_app" | "postgres") =>
  z.url({ protocol: /^postgresql$/ }).refine((value) => {
    const uri = new URL(value);
    const [user, ref, ...extra] = uri.username.split(".");
    return (
      user === role &&
      !!ref &&
      project.test(ref) &&
      !extra.length &&
      !!uri.password &&
      /^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(uri.hostname) &&
      uri.port === "5432" &&
      uri.pathname === "/postgres" &&
      !uri.search &&
      !uri.hash
    );
  });
export const origin = z
  .url({ protocol: /^https$/ })
  .refine((value) => /^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(value));
export const renderEnv = z.object({
  RENDER: z.literal("true"),
  RENDER_EXTERNAL_URL: origin,
  PORT: z.coerce.number().int().min(1024).max(65535),
  DATABASE_URL: pooler("ts_app"),
  WIFI_PREVIEW: z.literal("false").default("false"),
  MIGRATION_URL: z.never().optional(),
  OWNER_PASSPHRASE: z.never().optional(),
  SUPABASE_CA: z.string().startsWith("-----BEGIN CERTIFICATE-----").optional(),
});
export function cloudConfig(env: NodeJS.ProcessEnv) {
  const parsed = renderEnv.safeParse(env);
  if (!parsed.success) throw new Error("Cấu hình Render chưa hợp lệ.");
  const value = parsed.data;
  return { ...value, APP_ORIGIN: value.RENDER_EXTERNAL_URL };
}
