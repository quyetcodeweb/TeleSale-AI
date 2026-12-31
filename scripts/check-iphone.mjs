import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { get } from "node:https";
const cfg = parseEnv(readFileSync(".local/iphone.env", "utf8"));
const ca = readFileSync("apps/api/" + cfg.TLS_CERT);
for (const [path, status] of [
  ["/", 200],
  ["/manifest.webmanifest", 200],
  ["/sw.js", 200],
  ["/api/v1/ready", 200],
  ["/api/v1/dashboard", 401],
  ["/api/v1/unknown", 404],
  ["/bad-host", 403],
]) {
  const res = await new Promise((resolve, reject) => {
    get(
      cfg.APP_ORIGIN + path,
      { ca, headers: path === "/bad-host" ? { host: new URL(cfg.APP_ORIGIN).hostname+":4443" } : {} },
      resolve,
    ).on("error", reject);
  });
  assert.equal(res.statusCode, status, path);
  if (path.startsWith("/api")) {
    assert.match(res.headers["content-type"], /json/);
    assert.equal(res.headers["cache-control"], "no-store");
  }
  res.resume();
  console.log(path, status);
}
