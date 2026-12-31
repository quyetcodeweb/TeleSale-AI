import "reflect-metadata";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { hash, argon2id } from "argon2";
import request from "supertest";
import { createApp } from "../src/app.js";
import { Database, connect } from "../src/db.js";
import { runtime, localDatabase } from "../src/config.js";
import { SettingsController } from "../src/modules/settings.js";
import { CSRF, SESSION } from "../src/modules/security.js";

test("isolated PostGIS, one owner, permissions and session lifecycle", async (t) => {
  const cfg = runtime(),
    url = localDatabase.parse(process.env.MIGRATION_URL);
  const dbUrl = new URL(cfg.DATABASE_URL),
    adminUrl = new URL(url);
  assert.equal(adminUrl.pathname, "/ts_test");
  assert.equal(dbUrl.host + dbUrl.pathname, adminUrl.host + adminUrl.pathname);
  const admin = connect(url);
  const app = await createApp();
  await app.init();
  t.after(async () => {
    await app.close();
    await admin.$disconnect();
  });
  const db = app.get(Database).client;
  const api = request(app.getHttpServer());
  await api.get("/api/v1/ready").expect(200);
  const rows = await db.$queryRaw<
    { srid: number }[]
  >`SELECT ST_SRID(ST_SetSRID(ST_MakePoint(${1},${2}),4326)) AS srid`;
  assert.equal(rows[0]?.srid, 4326);
  await assert.rejects(db.$executeRaw`CREATE TABLE no_runtime_ddl(id INT)`);
  await assert.rejects(db.$executeRaw`DELETE FROM audit_events WHERE false`);
  const password = randomUUID();
  const loginName = "fixture";
  const passwordHash = await hash(password, { type: argon2id });
  const existing = await admin.user.findFirst();
  if (existing) {
    assert.equal(existing.loginName, loginName);
    await admin.user.update({
      where: { id: existing.id },
      data: { passwordHash },
    });
  }
  const make = (name: string) =>
    admin.user.create({
      data: { loginName: name, passwordHash, settings: { create: {} } },
    });
  if (!existing) await make(loginName);
  const attempts = await Promise.allSettled([make("other1"), make("other2")]);
  assert.ok(attempts.every((result) => result.status === "rejected"));
  assert.equal(await admin.user.count(), 1);
  await assert.rejects(
    app
      .get(SettingsController)
      .get({ id: randomUUID(), sessionId: randomUUID(), loginName: "foreign" }),
    { status: 404 },
  );
  const auth = "/api/v1/auth/",
    settings = "/api/v1/settings";
  const credentials = { loginName, password };
  const challenge = async () => {
    const result = await api
      .get(auth + "csrf")
      .expect("Cache-Control", "no-store")
      .expect(200);
    return result.body.csrfToken as string;
  };
  const pre = await challenge();
  const post = (route: string, csrf: string, sid = "") =>
    api
      .post(route)
      .set("Origin", cfg.APP_ORIGIN)
      .set("x-csrf-token", csrf)
      .set("Cookie", CSRF + "=" + csrf + "; " + sid);
  await post(auth + "login", pre)
    .send({ ...credentials, ownerId: "spoof" })
    .expect(400);
  await post(auth + "login", pre)
    .send({ ...credentials, password: "incorrect" })
    .expect(401);
  const login = async () => {
    const result = await post(auth + "login", pre)
      .send(credentials)
      .expect(200, { loginName });
    const cookie = String(result.headers["set-cookie"]?.[0]);
    for (const flag of ["HttpOnly", "SameSite=Lax", "Secure", SESSION])
      assert.ok(cookie.includes(flag));
    return cookie.split(";")[0]!;
  };
  const first = await login(),
    csrf = await challenge();
  await api
    .get(auth + "me")
    .set("Cookie", first)
    .expect(200, { loginName });
  await api
    .patch(settings)
    .set("Cookie", first)
    .send({ aiDailyLimit: 2 })
    .expect(403);
  const patch = () =>
    api
      .patch(settings)
      .set("Cookie", first + "; " + CSRF + "=" + csrf)
      .set("x-csrf-token", csrf)
      .set("Origin", cfg.APP_ORIGIN);
  await patch()
    .set("Origin", "https://invalid.example")
    .send({ aiDailyLimit: 2 })
    .expect(403);
  await patch().send({ aiDailyLimit: 1, liveMode: true }).expect(400);
  await patch().send({ aiDailyLimit: 0 }).expect(200);
  for (let n = 0; n < 2; n++)
    await post(settings + "/publishing/disable", csrf, first)
      .send({})
      .expect(200);
  await post(auth + "logout", csrf, first).expect(204);
  const denied = (cookie: string) =>
    api.get(settings).set("Cookie", cookie).expect(401);
  await denied(first);
  const expired = await login();
  await admin.session.updateMany({
    where: { revokedAt: null },
    data: { expiresAt: new Date(0) },
  });
  await denied(expired);
  const revoked = await login();
  await admin.session.updateMany({
    where: { revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await denied(revoked);
  await post(auth + "login", pre)
    .send(credentials)
    .expect(429);
  const logs = JSON.stringify(await admin.auditEvent.findMany());
  assert.ok(
    !logs.includes(password) &&
      !logs.includes(passwordHash) &&
      !logs.includes(first.split("=")[1]!),
  );
});
