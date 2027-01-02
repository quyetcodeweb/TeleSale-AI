// Run only as the isolated Playwright server. Never enable live CRM in the app configuration.
import { createRequire } from "node:module";
createRequire(new URL("../apps/api/package.json", import.meta.url))(
  "reflect-metadata",
);
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
const { createApp } = await import("../apps/api/dist/app.js");
import { serveWeb } from "../apps/api/dist/web.js";
import { runtime } from "../apps/api/dist/config.js";
const { CrmPolicy } = await import("../apps/api/dist/modules/crm/privacy.js");
import { ContactVault } from "../apps/api/dist/modules/crm/contact-vault.js";
const config = runtime();
assert.equal(config.APP_ORIGIN, "https://localhost:35443");
assert.equal(new URL(config.DATABASE_URL).hostname, "127.0.0.1");
assert.equal(new URL(config.DATABASE_URL).pathname, "/ts_test");
assert.equal(config.LIVE_DATA_ENABLED, "false");
const app = await createApp({
  key: readFileSync(config.TLS_KEY),
  cert: readFileSync(config.TLS_CERT),
});
const vault = new ContactVault("qa", randomBytes(32), randomBytes(32));
app.get(CrmPolicy).resolve = () => ({ vault, days: null });
serveWeb(app);
await app.listen(35443, "127.0.0.1");
