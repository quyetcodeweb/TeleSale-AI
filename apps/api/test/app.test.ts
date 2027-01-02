import "reflect-metadata";
import { cloudConfig } from "../src/cloud.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp, specification } from "../src/app.js";
import { envSchema, config, sameWifi } from "../src/config.js";
import { Database } from "../src/db.js";
import { readFile } from "node:fs/promises";
test("only local trial features are allowed", () => {
  const base = { APP_ORIGIN: "https://localhost:3443" };
  assert.equal(envSchema.parse(base).LIVE_DATA_ENABLED, "false");
  for (const key of Object.keys(envSchema.shape).filter((key) =>
    key.endsWith("_ENABLED"),
  )) {
    assert.equal(
      envSchema.safeParse({ ...base, [key]: "true" }).success,
      false,
    );
  }
  assert.equal(
    envSchema.safeParse({ APP_ORIGIN: "http://localhost:3443" }).success,
    false,
  );
});
test("Wi-Fi preview needs opt-in, a LAN address, matching /24 and dev DB", () => {
  const base = {
    APP_ORIGIN: "https://192.168.2.5:3443",
    TLS_KEY: "unused",
    TLS_CERT: "unused",
    DATABASE_URL: "postgresql://ts_app@localhost:1/ts_dev",
  };
  assert.equal(config.safeParse(base).success, false);
  assert.equal(
    config.safeParse({ ...base, WIFI_PREVIEW: "true" }).success,
    true,
  );
  for (const host of ["0.0.0.0", "8.8.8.8", "localhost", "172.32.0.2"]) {
    assert.equal(
      config.safeParse({
        ...base,
        APP_ORIGIN: "https://" + host + ":3443",
        WIFI_PREVIEW: "true",
      }).success,
      false,
    );
  }
  assert.ok(sameWifi("192.168.2.5", "192.168.2.6"));
  assert.ok(!sameWifi("192.168.2.5", "192.168.20.6"));
  assert.ok(!sameWifi("192.168.2.5", "::1"));
});
test("Render uses a single HTTPS origin and a restricted TLS pooler role", () => {
  const url = new URL(
    "postgresql://aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres",
  );
  url.username = "ts_app." + "x".repeat(20);
  url.password = crypto.randomUUID();
  const env = {
    RENDER: "true",
    RENDER_EXTERNAL_URL: "https://pilot.onrender.com",
    PORT: "10000",
    DATABASE_URL: url.href,
  };
  assert.equal(cloudConfig(env).APP_ORIGIN, env.RENDER_EXTERNAL_URL);
  for (const override of [
    { WIFI_PREVIEW: "true" },
    { RENDER_EXTERNAL_URL: "http://pilot.onrender.com" },
    { DATABASE_URL: url.href + "?sslmode=disable" },
    { DATABASE_URL: url.href.replace("ts_app.", "postgres.") },
    { MIGRATION_URL: url.href },
    { RENDER_EXTERNAL_URL: "https://pilot.onrender.com.example.com" },
  ]) {
    assert.throws(() => cloudConfig({ ...env, ...override }));
  }
});
test("health, ready without DB and OpenAPI", async (t) => {
  Object.assign(process.env, {
    APP_ORIGIN: "https://localhost:3443",
    DATABASE_URL: "postgresql://ts_app@localhost:1/ts_test",
    TLS_KEY: "unused",
    TLS_CERT: "unused",
  });
  const app = await createApp();
  await app.init();
  t.after(() => app.close());
  const api = request(app.getHttpServer());
  await api.get("/api/v1/health").expect(200, { status: "ok" });
  t.mock.method(app.get(Database), "checkReady", async () => {
    throw Error("private");
  });
  await api
    .get("/api/v1/ready")
    .expect(503)
    .expect((res) => assert.doesNotMatch(res.text, /private/));
  await api.get("/api/v1/no-route").expect(404).expect("Content-Type", /json/);
  for (const route of ["dashboard", "auth/me", "settings"]) {
    await api
      .get("/api/v1/" + route)
      .expect(401)
      .expect("Cache-Control", "no-store");
  }
  await api.post("/api/v1/auth/login").send({}).expect(403);
  const current = JSON.parse(JSON.stringify(specification(app)));
  assert.deepEqual(
    current,
    JSON.parse(await readFile("../../packages/contracts/openapi.json", "utf8")),
  );
});
test("application traffic cannot exhaust readiness checks", async (t) => {
  Object.assign(process.env, {
    APP_ORIGIN: "https://localhost:3443",
    DATABASE_URL: "postgresql://ts_app@localhost:1/ts_test",
    TLS_KEY: "unused",
    TLS_CERT: "unused",
  });
  const app = await createApp();
  await app.init();
  t.after(() => app.close());
  t.mock.method(app.get(Database), "checkReady", async () => {});
  const api = request(app.getHttpServer());
  for (let i = 0; i < 240; i++) await api.get("/api/v1/auth/me").expect(401);
  await api.get("/api/v1/auth/me").expect(429);
  await api.get("/api/v1/ready").expect(200, { status: "ok" });
  await api.get("/api/v1/health").expect(200, { status: "ok" });
});
