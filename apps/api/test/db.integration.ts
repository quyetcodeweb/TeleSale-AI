import "reflect-metadata";
import { checkMarketing } from "./marketing-check.js";
import { checkField } from "./field-check.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { hash, argon2id } from "argon2";
import request from "supertest";
import { createApp } from "../src/app.js";
import { Database, connect } from "../src/db.js";
import { runtime, localDatabase } from "../src/config.js";
import { SettingsController } from "../src/modules/settings.js";
import { ContactsController } from "../src/modules/crm/contacts.js";
import type { Context } from "../src/modules/security.js";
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
  const crm = (
    path: string,
    method: "get" | "patch" | "post" | "delete" = "post",
  ) =>
    api[method]("/api/v1/" + path)
      .set("Origin", cfg.APP_ORIGIN)
      .set("Cookie", first + "; " + CSRF + "=" + csrf)
      .set("x-csrf-token", csrf);
  for (const endpoint of [
    "contacts",
    "leads",
    "follow-ups",
    "products",
    "knowledge",
    "reports/summary",
    "social-accounts",
    "social-groups",
    "campaigns",
    "posts",
    "publications",
    "inbox/tasks",
    "ai/usage",
    "media",
  ])
    await api.get("/api/v1/" + endpoint).expect(401);
  const phone =
    "0000" + String(Math.floor(Math.random() * 1000000)).padStart(6, "0");
  const fields = {
    fixtureName: "Khách mẫu 123",
    phone,
    tag: "HOME",
    contactMethod: "CALL",
  };
  await crm("contacts").send(fields).expect(400);
  await crm("contacts")
    .send({ ...fields, consent: true, phone: "0123456789" })
    .expect(400);
  const { body: contact } = await crm("contacts")
    .send({ ...fields, consent: true })
    .expect(201);
  const path = "contacts/" + contact.id;
  await assert.rejects(
    app
      .get(ContactsController)
      .get({ actor: { id: randomUUID() } } as Context, contact.id),
    { status: 404 },
  );
  await crm("contacts")
    .send({ ...fields, phone: "+84" + phone.slice(1), consent: true })
    .expect(409);
  await crm("contacts/duplicate-check")
    .send({ phone })
    .expect(201)
    .expect((res) => assert.equal(res.body[0].id, contact.id));
  const leadInput = {
    contactId: contact.id,
    sourceType: "FIELD",
    serviceInterest: "INTERNET",
    urgent: true,
    requested: true,
  };
  const { body: lead } = await crm("leads").send(leadInput).expect(201);
  const lp = "leads/" + lead.id;
  const task = {
    leadId: lead.id,
    channel: "CALL",
    dueAt: new Date(Date.now() - 1000).toISOString(),
  };
  await crm("follow-ups")
    .send({ ...task, channel: "CHAT" })
    .expect(403);
  const { body: task1 } = await crm("follow-ups").send(task).expect(201);
  const tp = "follow-ups/" + task1.id;
  await crm(tp, "patch")
    .send({ status: "OPEN", dueAt: new Date().toISOString(), baseVersion: 1 })
    .expect(200);
  await crm(tp, "patch").send({ status: "DONE", baseVersion: 1 }).expect(409);
  await crm(tp, "patch").send({ status: "DONE", baseVersion: 2 }).expect(200);
  await crm(lp + "/interactions")
    .send({ baseVersion: 1, kind: "CALL", outcome: "ANSWERED" })
    .expect(201);
  const { body: product } = await crm("products")
    .send({ name: "Gói mẫu T1", serviceType: "INTERNET", active: true })
    .expect(201);
  const input = {
    terms: "MONTHLY",
    priceVnd: 10000,
    setupFeeVnd: 0,
    regionScope: "ALL",
    verified: true,
    sourceUrl: "https://example.invalid/sample/1",
    validFrom: new Date(Date.now() - 86400000).toISOString(),
    validTo: new Date(Date.now() - 1000).toISOString(),
  };
  const { body: offer } = await crm("products/" + product.id + "/offers")
    .send(input)
    .expect(201);
  const reg = {
    stage: "REGISTERED",
    reasonCode: "PROGRESS",
    baseVersion: 2,
    offerId: offer.id,
    offerVersion: 1,
  };
  await crm(lp + "/stage")
    .send(reg)
    .expect(409);
  await crm("offers/" + offer.id, "patch")
    .send({
      ...input,
      validTo: new Date(Date.now() + 86400000).toISOString(),
      baseVersion: 1,
    })
    .expect(200);
  await crm(lp + "/stage")
    .send(reg)
    .expect(409);
  await crm(lp + "/stage")
    .send({ ...reg, offerVersion: 2 })
    .expect(201);
  await crm(lp + "/stage")
    .send({ stage: "INSTALLED", baseVersion: 3, reasonCode: "PROGRESS" })
    .expect(201);
  await crm("reports/summary", "get")
    .expect(200)
    .expect((res) =>
      assert.ok(
        res.body.converted >= 1 &&
          res.body.installed >= 1 &&
          res.body.done >= 1,
      ),
    );
  await crm("follow-ups").send(task).expect(201);
  await crm(path + "/consents")
    .send({ action: "WITHDRAWN", baseVersion: 1 })
    .expect(201);
  await crm(path + "/consents")
    .send({ action: "GRANTED", baseVersion: 1 })
    .expect(409);
  await crm("leads").send(leadInput).expect(403);
  await crm("follow-ups").send(task).expect(403);
  await crm(lp + "/interactions")
    .send({ baseVersion: 4, kind: "CALL", outcome: "ANSWERED" })
    .expect(403);
  await crm(lp, "get")
    .expect(200)
    .expect((res) => {
      assert.equal(res.body.events.length, 3);
      assert.equal(
        res.body.followUps.filter(
          (x: { status: string }) => x.status === "OPEN",
        ).length,
        0,
      );
    });
  await crm(path, "delete").send({ baseVersion: 2 }).expect(200);
  await crm(lp, "get").expect(404);
  await assert.rejects(
    db.$executeRaw`UPDATE consent_events SET purpose='test' WHERE false`,
  );
  assert.ok(!JSON.stringify(await admin.auditEvent.findMany()).includes(phone));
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
  await checkField(crm);
  await checkMarketing(crm);
  await assert.rejects(
    db.$executeRaw`UPDATE post_versions SET version_no=2 WHERE false`,
  );
  await assert.rejects(
    db.$executeRaw`UPDATE approvals SET version_hash='bad' WHERE false`,
  );
  await assert.rejects(
    db.$executeRaw`DELETE FROM publish_attempts WHERE false`,
  );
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
