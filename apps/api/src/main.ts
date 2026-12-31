import "reflect-metadata";
import { readFileSync } from "node:fs";
import { createApp } from "./app.js";
import { runtime } from "./config.js";
import { serveWeb } from "./web.js";
const cfg = runtime();
const cloud = "RENDER" in cfg;
const app = await createApp(
  cloud
    ? undefined
    : { key: readFileSync(cfg.TLS_KEY), cert: readFileSync(cfg.TLS_CERT) },
);
serveWeb(app);
app.enableShutdownHooks();
const origin = new URL(cfg.APP_ORIGIN);
const wifi = cfg.WIFI_PREVIEW === "true";
// Render terminates TLS before the service. No other profile binds all interfaces.
if (cloud) await app.listen(cfg.PORT, "0.0.0.0");
else
  await app.listen(
    Number(origin.port || 443),
    wifi ? origin.hostname : "127.0.0.1",
  );
if (wifi) setTimeout(() => void app.close(), 30 * 60 * 1000).unref();
console.log("TeleSales AI · " + cfg.APP_ORIGIN);
