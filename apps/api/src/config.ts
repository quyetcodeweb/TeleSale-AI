import { cloudConfig, validCrmKeys } from "./cloud.js";
import { isIPv4 } from "node:net";
import { z } from "zod";
export function privateIPv4(ip: string) {
  return isIPv4(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
}
export function sameWifi(ip: string, peer: string) {
  return (
    privateIPv4(ip) &&
    privateIPv4(peer) &&
    ip.slice(0, ip.lastIndexOf(".")) === peer.slice(0, peer.lastIndexOf("."))
  );
}
export const envSchema = z.object({
  WIFI_PREVIEW: z.enum(["true", "false"]).default("false"),
  APP_ORIGIN: z
    .url({ protocol: /^https$/ })
    .refine(
      (value) =>
        new URL(value).origin === value &&
        (["localhost", "127.0.0.1"].includes(new URL(value).hostname) ||
          privateIPv4(new URL(value).hostname)),
    ),
  LIVE_DATA_ENABLED: z.literal("false").default("false"),
  PUBLISHING_ENABLED: z.literal("false").default("false"),
  PUBLIC_LEADS_ENABLED: z.literal("false").default("false"),
  GOOGLE_MAPS_ENABLED: z.literal("false").default("false"),
  SOCIAL_API_ENABLED: z.literal("false").default("false"),
  AI_ENABLED: z.literal("false").default("false"),
});
export const localDatabase = z
  .url({ protocol: /^postgresql$/ })
  .refine((value) => {
    const db = new URL(value);
    return (
      ["localhost", "127.0.0.1"].includes(db.hostname) &&
      /^\/ts_(dev|test|restore)$/.test(db.pathname) &&
      !db.search
    );
  });
export const config = envSchema
  .extend({
    DATABASE_URL: localDatabase.refine(
      (value) => new URL(value).username === "ts_app",
    ),
    TLS_KEY: z.string().min(1),
    TLS_CERT: z.string().min(1),
  })
  .refine((cfg) => {
    const origin = new URL(cfg.APP_ORIGIN);
    if (cfg.WIFI_PREVIEW === "true")
      return (
        privateIPv4(origin.hostname) &&
        origin.port === "3443" &&
        new URL(cfg.DATABASE_URL).pathname === "/ts_dev"
      );
    return ["localhost", "127.0.0.1"].includes(origin.hostname);
  });
export function runtime() {
  if (process.env.DEPLOY_TARGET === "render") {
    const cloud = cloudConfig(process.env);
    const flags = envSchema
      .omit({ APP_ORIGIN: true })
      .extend({ LIVE_DATA_ENABLED: z.enum(["false", "true"]).default("false") })
      .safeParse(process.env);
    if (
      !flags.success ||
      (flags.data.LIVE_DATA_ENABLED === "true" && !validCrmKeys(process.env))
    )
      throw new Error("Cấu hình quyền CRM chưa hợp lệ.");
    return cloud;
  }
  if (process.env.DEPLOY_TARGET || process.env.RENDER === "true")
    throw new Error("Môi trường chưa được phép.");
  const result = config.safeParse(process.env);
  if (!result.success)
    throw new Error("Cấu hình thử nghiệm thiếu hoặc không hợp lệ.");
  return result.data;
}
