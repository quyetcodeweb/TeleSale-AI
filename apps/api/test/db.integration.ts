import "reflect-metadata";
import { checkDelivery } from "./delivery-check.js";
import { checkMarketing } from "./marketing-check.js";
import { checkField } from "./field-check.js";
import { createRequire } from "node:module";
const jsQR: typeof import("jsqr").default = createRequire(import.meta.url)(
  "jsqr",
);
import { unzipSync, strFromU8 } from "fflate";
import { reportSheet } from "../src/modules/reports.js";
import { PNG } from "pngjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { ContactVault } from "../src/modules/crm/contact-vault.js";
import { CrmPolicy } from "../src/modules/crm/privacy.js";
import { hash, argon2id } from "argon2";
import request from "supertest";
import { createApp } from "../src/app.js";
import { Database, connect, verifyRuntime } from "../src/db.js";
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
  await admin.$transaction(checkDelivery, { timeout: 15000 });
  const db = app.get(Database).client;
  const api = request(app.getHttpServer());
  await api.get("/api/v1/ready").expect(200);
  const rows = await db.$queryRaw<
    { srid: number }[]
  >`SELECT ST_SRID(ST_SetSRID(ST_MakePoint(${1},${2}),4326)) AS srid`;
  assert.equal(rows[0]?.srid, 4326);
  await assert.rejects(db.$executeRaw`CREATE TABLE no_runtime_ddl(id INT)`);
  await assert.rejects(db.$executeRaw`DELETE FROM audit_events WHERE false`);
  await assert.rejects(
    db.$executeRaw`UPDATE audit_events SET outcome='OK' WHERE false`,
  );
  await assert.rejects(
    db.$executeRaw`UPDATE owner_settings SET live_mode=false WHERE false`,
  );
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
  await verifyRuntime(db, false, false);
  await assert.rejects(
    verifyRuntime(db, false, true, "fixture"),
    /Runtime unavailable/,
  );
  // Rehearse a missed grant only in a rolled-back transaction on ts_test.
  const rollback = Error("end of readiness test");
  await assert.rejects(
    admin.$transaction(async (tx) => {
      await tx.$executeRaw`REVOKE INSERT ON public.kpi_targets FROM ts_app`;
      await tx.$executeRaw`SET LOCAL ROLE ts_app`;
      await assert.rejects(
        verifyRuntime(tx, false, false),
        /Runtime unavailable/,
      );
      throw rollback;
    }),
    (e) => e === rollback,
  );
  await api.get("/api/v1/ready").expect(200, { status: "ok" });
  // No live columns or keys on pilot databases. Scope the rehearsal to this transaction.
  await admin.$transaction(async (tx) => {
    const vault = new ContactVault(
      "ephemeral",
      randomBytes(32),
      randomBytes(32),
    );
    const scope = {
      ownerId: (await tx.user.findFirstOrThrow()).id,
      contactId: randomUUID(),
    };
    const person = { name: "Khách mẫu 100", phone: "+999000000000" };
    const sealed = vault.encrypt(scope, person);
    await tx.$executeRaw`CREATE TEMP TABLE test_contact_vault (owner_id uuid, contact_id uuid, envelope jsonb NOT NULL, UNIQUE(owner_id,contact_id)) ON COMMIT DROP`;
    await tx.$executeRaw`CREATE UNIQUE INDEX test_number ON test_contact_vault (owner_id,(envelope->>'lookup'))`;
    await tx.$executeRaw`INSERT INTO test_contact_vault VALUES (${scope.ownerId}::uuid,${scope.contactId}::uuid,${JSON.stringify(sealed)}::jsonb)`;
    const duplicate = vault.encrypt(
      { ...scope, contactId: randomUUID() },
      person,
    );
    assert.equal(
      await tx.$executeRaw`INSERT INTO test_contact_vault VALUES (${scope.ownerId}::uuid,${randomUUID()}::uuid,${JSON.stringify(duplicate)}::jsonb) ON CONFLICT DO NOTHING`,
      0,
    );
    const rows = await tx.$queryRaw<
      { envelope: unknown }[]
    >`SELECT envelope FROM test_contact_vault WHERE owner_id=${scope.ownerId}::uuid AND envelope->>'lookup'=${vault.lookup(scope.ownerId, person.phone)}`;
    assert.equal(rows.length, 1);
    assert.deepEqual(vault.decrypt(scope, rows[0]!.envelope), person);
    assert.ok(
      !JSON.stringify(rows).includes(person.phone) &&
        !JSON.stringify(rows).includes(person.name),
    );
  });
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
    .send({ name: "Dịch vụ QA T1", serviceType: "INTERNET", active: true })
    .expect(201);
  const input = {
    terms: "MONTHLY",
    priceVnd: 10000,
    setupFeeVnd: 0,
    regionScope: "ALL",
    verified: true,
    sourceUrl: "https://fpt.vn/qa-only",
    validFrom: new Date(Date.now() - 86400000).toISOString(),
    validTo: new Date(Date.now() - 1000).toISOString(),
  };
  for (const sourceUrl of [
    "https://example.invalid/sample/1",
    "https://fpt.vn.external.invalid/qa",
    "https://fpt.vn/qa?token=private",
  ]) {
    await crm("products/" + product.id + "/offers")
      .send({ ...input, sourceUrl })
      .expect(400);
  }
  const imported = {
    title: "SUPPORT",
    notes: ["Hướng dẫn riêng " + randomUUID().replace(/\d/g, "x")],
  };
  await crm("knowledge/import")
    .send({ ...imported, notes: ["<bad>"] })
    .expect(400);
  await crm("knowledge/import")
    .send(imported)
    .expect(201, { added: 1, skipped: 0 });
  await crm("knowledge/import")
    .send(imported)
    .expect(201, { added: 0, skipped: 1 });
  const importedRow = await admin.knowledgeItem.findFirstOrThrow({
    where: { approvedExcerpt: imported.notes[0] },
  });
  assert.equal(importedRow.classification, "INTERNAL");
  assert.equal(importedRow.verifiedAt, null);
  const { body: knowledge } = await crm("knowledge")
    .send({
      title: "INSTALLATION",
      approvedExcerpt: "Kiểm tra điều kiện lắp đặt.",
      classification: "PUBLIC_APPROVED",
      sourceUrl: input.sourceUrl,
      verified: true,
      validUntil: new Date(Date.now() + 86400000).toISOString(),
    })
    .expect(201);
  assert.equal(knowledge.approvedExcerpt, "Kiểm tra điều kiện lắp đặt.");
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
      publicSafe: true,
      validTo: new Date(Date.now() + 86400000).toISOString(),
      baseVersion: 1,
    })
    .expect(200);
  await crm(lp + "/stage")
    .send(reg)
    .expect(409);
  // A separate server keeps the public rate window isolated from the long M1–5 regression.
  // Do not keep both pools open on the pilot-sized role during this suite.
  await db.$disconnect();
  const intake = await createApp();
  await intake.init();
  t.after(async () => {
    await intake.close();
  });
  const intakeDb = intake.get(Database).client;
  const m6api = request(intake.getHttpServer());
  for (const endpoint of [
    "audit",
    "contacts",
    "leads",
    "follow-ups",
    "products",
    "knowledge",
    "reports/summary",
    "tracking-links",
    "referral-links",
    "submissions",
    "commission-rules",
    "commissions",
    "kpi-targets",
    "social-accounts/readiness",
    "social-accounts",
    "social-groups",
    "campaigns",
    "posts",
    "publications",
    "inbox/tasks",
    "ai/usage",
    "media",
  ])
    await m6api.get("/api/v1/" + endpoint).expect(401);
  const m6 = (path: string, method: "get" | "post" | "patch" = "post") =>
    m6api[method]("/api/v1/" + path)
      .set("Origin", cfg.APP_ORIGIN)
      .set("Cookie", first + "; " + CSRF + "=" + csrf)
      .set("x-csrf-token", csrf);
  const readiness = (await m6("social-accounts/readiness", "get").expect(200))
    .body;
  assert.equal(readiness.length, 7);
  for (const row of readiness) {
    assert.equal(
      row.connected || row.publishingApi || row.messagingApi || row.background,
      false,
    );
    assert.equal(
      row.eligibility,
      ["INSTAGRAM", "FACEBOOK_PAGE", "ZALO_OA"].includes(row.platform)
        ? "NOT_VERIFIED"
        : "MANUAL_ONLY",
    );
  }
  await m6("social-accounts/" + randomUUID() + "/connect")
    .send({})
    .expect(404);
  await m6("publications/" + randomUUID() + "/publish-now")
    .send({})
    .expect(404);
  const advice = { situation: "DEVICES", mode: "PRICE" };
  const emptyAdvice = await m6("ai/advice").send(advice).expect(201);
  assert.equal(emptyAdvice.body.source, null);
  assert.ok(emptyAdvice.body.warning.includes("Thiếu giá"));
  await m6("ai/advice")
    .send({ ...advice, phone })
    .expect(400);
  await m6("ai/advice")
    .send({ ...advice, offerId: offer.id, situation: "FAMILY" })
    .expect(409);
  const answer = await m6("ai/advice")
    .send({ ...advice, offerId: offer.id })
    .expect(201);
  assert.deepEqual(answer.body.sourceIds, [offer.id]);
  assert.equal(answer.body.source.source, input.sourceUrl);
  assert.equal(answer.body.provider, "TEMPLATE");
  assert.ok(!JSON.stringify(answer.body).includes(phone));
  const month = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 7);
  const target = {
    month,
    metric: "INSTALLED",
    targetValue: 12,
    baseVersion: 0,
  };
  const currentTarget = (
    await m6("kpi-targets?month=" + month, "get")
  ).body.find((p: { metric: string }) => p.metric === "INSTALLED");
  await m6("kpi-targets")
    .send({ ...target, baseVersion: currentTarget?.version ?? 0 })
    .expect(201);
  await m6("kpi-targets").send(target).expect(409);
  const rule = {
    productId: product.id,
    effectiveFrom: "2020-01-01",
    effectiveTo: "2049-12-31",
    qualifyingStatus: "INSTALLED",
    fixedAmountVnd: 15000,
  };
  await m6("commission-rules").send(rule).expect(201);
  await m6("commission-rules")
    .send({ ...rule, fixedAmountVnd: 20000 })
    .expect(409);
  const campaign = (
    await m6("campaigns")
      .send({
        name: "QR QA",
        objective: "CONSULT",
        active: true,
        startAt: new Date(Date.now() - 30000).toISOString(),
        endAt: new Date(Date.now() + 86400000).toISOString(),
      })
      .expect(201)
  ).body;
  const link = (
    await m6("referral-links")
      .send({ label: "GT-TEST", campaignId: campaign.id })
      .expect(201)
  ).body;
  const png = PNG.sync.read(
    (await m6("tracking-links/" + link.id + "/qr", "get").expect(200)).body,
  );
  assert.equal(
    jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data,
    link.url,
  );
  const src = new URL(link.url).searchParams.get("src");
  assert.match(
    link.url,
    /^https:\/\/(localhost|127\.0\.0\.1):\d+\/tu-van\?src=[\w-]{24}$/,
  );
  const landing = await m6api
    .get("/api/v1/public/landing?src=" + src)
    .expect(200);
  assert.ok(landing.body.services.includes("INTERNET"));
  const form = {
    src,
    name: "Khách mẫu 9",
    phone,
    requestKey: randomUUID(),
    service: "INTERNET",
    region: "CENTRAL",
    consent: true,
    website: "",
    noticeVersion: landing.body.noticeVersion,
  };
  const sendForm = (fields: object) =>
    m6api
      .post("/api/v1/public/leads")
      .set("Origin", cfg.APP_ORIGIN)
      .set("Cookie", CSRF + "=" + csrf)
      .set("x-csrf-token", csrf)
      .send(fields);
  await sendForm({ ...form, consent: false }).expect(400);
  await sendForm({ ...form, website: "spam" }).expect(400);
  await sendForm({ ...form, phone: "123" }).expect(400);
  await Promise.all([
    sendForm(form).expect(201, { received: true }),
    sendForm(form).expect(201, { received: true }),
  ]);
  assert.equal(
    await intakeDb.publicSubmission.count({
      where: { requestKey: form.requestKey },
    }),
    1,
  );
  const pending = (await m6("submissions", "get").expect(200)).body.find(
    (p: { phone: string }) => p.phone === phone,
  );
  assert.equal(pending.duplicate.id, contact.id);
  await m6("submissions/" + pending.id, "patch")
    .send({ baseVersion: 1, decision: "ACCEPT" })
    .expect(409);
  const attached = (
    await m6("submissions/" + pending.id, "patch")
      .send({ baseVersion: 1, decision: "LINK", contactId: contact.id })
      .expect(200)
  ).body;
  const attachedLead = await intakeDb.lead.findUniqueOrThrow({
    where: { id: attached.leadId },
  });
  assert.equal(attachedLead.sourceType, "REFERRAL");
  assert.equal(attachedLead.trackingLinkId, link.id);
  assert.equal(
    (await intakeDb.contact.findUniqueOrThrow({ where: { id: contact.id } }))
      .fixtureName,
    fields.fixtureName,
  );
  await sendForm({ ...form, requestKey: randomUUID() }).expect(201);
  await sendForm({ ...form, requestKey: randomUUID() }).expect(429);
  await m6("tracking-links/" + link.id, "patch")
    .send({ baseVersion: 1, active: false })
    .expect(200);
  await m6api.get("/api/v1/public/landing?src=" + src).expect(404);
  await m6(lp + "/stage")
    .send({ ...reg, offerVersion: 2 })
    .expect(201);
  await m6(lp + "/stage")
    .send({ stage: "INSTALLED", baseVersion: 3, reasonCode: "PROGRESS" })
    .expect(201);
  const entries = (
    await m6("commissions?month=" + month, "get").expect(200)
  ).body.filter(
    (p: { ruleSnapshot: { productId: string } }) =>
      p.ruleSnapshot.productId === product.id,
  );
  assert.equal(entries.length, 1);
  const entry = entries[0];
  assert.equal(entry.amountVnd, 15000);
  await m6("commission-rules")
    .send({
      ...rule,
      effectiveFrom: "2050-01-01",
      effectiveTo: "2050-12-31",
      fixedAmountVnd: 25000,
    })
    .expect(201);
  const payout = (status: string, baseVersion: number, extra = {}) =>
    m6("commissions/" + entry.id, "patch").send({
      status,
      baseVersion,
      ...extra,
    });
  await payout("PAID", 1).expect(409);
  await payout("CONFIRMED", 1, { adjustmentVnd: -1000 }).expect(400);
  await payout("CONFIRMED", 1, {
    adjustmentVnd: -1000,
    reason: "QA điều chỉnh",
  }).expect(200);
  const paid = (await payout("PAID", 2).expect(200)).body;
  assert.equal(paid.ruleSnapshot.amount, 15000);
  assert.equal(paid.amountVnd + paid.adjustmentVnd, 14000);
  await payout("PAID", 3).expect(409);
  await m6("reports/export").send({ includeContactDetails: true }).expect(400);
  const exported = await m6("reports/export")
    .send({ source: "FIELD", includeContactDetails: false })
    .buffer(true)
    .parse((res, done) => {
      const parts: Buffer[] = [];
      res.on("data", (chunk) => parts.push(Buffer.from(chunk)));
      res.on("end", () => done(null, Buffer.concat(parts)));
    })
    .expect(200);
  const sheets = unzipSync(exported.body);
  const book = strFromU8(sheets["xl/workbook.xml"]!);
  for (const name of [
    "Overview",
    "Leads",
    "Field visits",
    "Publications",
    "Commission",
  ])
    assert.ok(book.includes('name="' + name + '"'));
  const sheet5 = strFromU8(sheets["xl/worksheets/sheet5.xml"]!);
  const total = (
    await m6("reports/summary?source=FIELD", "get")
  ).body.commissions.find((c: { status: string }) => c.status === "PAID");
  assert.ok(
    sheet5.includes("<v>" + (total.amount + total.adjustment) + "</v>"),
  );
  const xml = Object.values(sheets)
    .map((x) => strFromU8(x))
    .join("");
  assert.ok(!xml.includes(phone) && !xml.includes("<f>"));
  assert.equal(
    (reportSheet("QA", ["Data"], [["=1+1"]]).data[1]?.[0] as { value: string })
      .value,
    "'=1+1",
  );
  await intakeDb.$disconnect();
  await crm("reports/summary?source=OTHER", "get").expect(400);
  await crm("reports/summary?territoryId=invalid", "get").expect(400);
  const emptyReport = await crm(
    "reports/summary?from=2000-01-01&to=2000-01-01",
    "get",
  ).expect(200);
  assert.equal(emptyReport.body.conversion, null);
  assert.equal(emptyReport.body.cutoff, "2000-01-01T16:59:59.999Z");
  await crm("reports/summary?source=FIELD", "get")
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
  const mobile = "03" + "0".repeat(8),
    e164 = "+84" + mobile.slice(1);
  const privateBody = {
    phone: mobile,
    name: "Liên hệ kiểm thử",
    tag: "SHOP",
    contactMethod: "CALL",
    consent: true,
  };
  await crm("contacts").send(privateBody).expect(400);
  // A failed run may leave disposable envelopes encrypted with an expired test key.
  await admin.contact.updateMany({
    where: { deletedAt: null, identityBox: { path: ["keyId"], equals: "qa" } },
    data: { retireAt: new Date(0) },
  });
  const vault = new ContactVault("qa", randomBytes(32), randomBytes(32));
  const simulated = t.mock.method(app.get(CrmPolicy), "resolve", () => ({
    vault,
    days: null,
  }));
  try {
    await crm("contacts")
      .send({ ...privateBody, consent: false })
      .expect(400);
    await crm("contacts")
      .send({ ...privateBody, fixtureName: "Khách mẫu 1" })
      .expect(400);
    await crm("contacts")
      .send({ ...privateBody, phone: "0000" })
      .expect(400);
    const location = {
      address: "=QA",
      point: { lat: -33.123456, lng: 77.654321 },
    };
    await crm("contacts")
      .send({ ...privateBody, location })
      .expect(400);
    await crm("contacts")
      .send({
        ...privateBody,
        locationConsent: true,
        location: { point: { lat: 91, lng: 0 } },
      })
      .expect(400);
    const survey = {
      provider: "VNPT",
      services: ["INTERNET", "CAMERA"],
      potential: "YES",
      result: "FOLLOW_UP",
      visitOn: "2027-03-08",
    };
    await crm("contacts")
      .send({ ...privateBody, survey })
      .expect(400);
    for (const invalid of [
      { provider: "unknown" },
      { services: ["TV", "TV"] },
      { potential: "MAYBE" },
      { visitOn: "2027-02-29" },
      { extra: true },
    ]) {
      await crm("contacts")
        .send({
          ...privateBody,
          survey: { ...survey, ...invalid },
          surveyConsent: true,
        })
        .expect(400);
    }
    const privateOnly = {
      ...privateBody,
      consent: false,
      personalRecord: true,
      location,
      survey,
    };
    const { body: note } = await crm("contacts").send(privateOnly).expect(201);
    assert.equal(note.personalOnly, true);
    assert.equal(note.doNotContact, true);
    assert.equal(
      await admin.consentEvent.count({ where: { contactId: note.id } }),
      0,
    );
    const notePath = "contacts/" + note.id;
    assert.equal(
      (await crm(notePath, "get")).body.location.address,
      location.address,
    );
    await crm("contacts/export").send({ confirmed: true }).expect(409);
    await crm(notePath, "patch")
      .send({
        ...privateBody,
        consent: undefined,
        personalRecord: true,
        baseVersion: 1,
        name: "Liên hệ riêng",
      })
      .expect(200);
    await crm(notePath, "delete").send({ baseVersion: 2 }).expect(200);
    const { body: created } = await crm("contacts")
      .send({
        ...privateBody,
        location,
        locationConsent: true,
        survey,
        surveyConsent: true,
      })
      .expect(201);
    assert.equal(created.phone, "•••• 0000");
    assert.equal(created.phoneLookup, null);
    assert.equal(created.retireAt, undefined);
    const privateList = await crm("contacts", "get").expect(200);
    assert.ok(
      privateList.body.some((x: { id: string }) => x.id === created.id),
    );
    assert.ok(
      !privateList.text.includes(e164) &&
        !privateList.text.includes("identityBox"),
    );
    assert.ok(!("identityBox" in created));
    const privatePath = "contacts/" + created.id;
    const stored = await admin.contact.findUniqueOrThrow({
      where: { id: created.id },
    });
    assert.ok(
      stored.identityBox &&
        !JSON.stringify(stored).includes(privateBody.name) &&
        !JSON.stringify(stored).includes(e164),
    );
    await crm("contacts")
      .send({ ...privateBody, phone: e164 })
      .expect(409);
    const dupe = await crm("contacts/duplicate-check")
      .send({ phone: e164 })
      .expect(201);
    assert.equal(dupe.body[0].id, created.id);
    const detail = await crm(privatePath, "get")
      .expect(200)
      .expect("Cache-Control", "no-store");
    assert.equal(detail.body.phone, e164);
    assert.deepEqual(detail.body.location, location);
    assert.deepEqual(detail.body.survey, survey);
    assert.ok(
      !privateList.text.includes("survey") &&
        !JSON.stringify(stored.identityBox).includes("VNPT"),
    );
    const pins = await crm("contacts/pins", "get").expect(200);
    const pin = pins.body.find((x: { id: string }) => x.id === created.id);
    assert.equal(pin.visitOn, survey.visitOn);
    assert.equal(pin.potential, "YES");
    assert.equal(pin.provider, undefined);
    assert.equal(pin.address, undefined);
    assert.ok(
      !privateList.text.includes("77.654321") &&
        !JSON.stringify(stored).includes("77.654321"),
    );
    await crm("contacts/export").send({ confirmed: true }).expect(409);
    await crm("contacts/export").send({ confirmed: false }).expect(400);
    assert.ok(
      (await crm("contacts/pins", "get").expect(200)).body.some(
        (p: { id: string }) => p.id === created.id,
      ),
    );
    await crm("contacts?q=private", "get").expect(400);
    const edit = {
      name: "Liên hệ đã sửa",
      exportAllowed: true,
      tag: "HOME",
      phone: e164,
      contactMethod: "CALL",
      baseVersion: 1,
    };
    const updated = await crm(privatePath, "patch").send(edit).expect(200);
    assert.equal(updated.body.name, edit.name);
    assert.deepEqual((await crm(privatePath, "get")).body.survey, survey);
    const { body: opportunity } = await crm("leads")
      .send({ ...leadInput, contactId: created.id })
      .expect(201);
    const linked = await crm("leads/" + opportunity.id, "get").expect(200);
    assert.ok(
      !linked.text.includes(edit.name) && !linked.text.includes("identityBox"),
    );
    await crm("follow-ups")
      .send({ ...task, leadId: opportunity.id })
      .expect(201);
    assert.deepEqual((await crm(privatePath, "get")).body.location, location);
    const file = await crm("contacts/export")
      .send({ confirmed: true })
      .expect(200)
      .expect("Cache-Control", "no-store");
    assert.match(file.headers["content-type"] ?? "", /spreadsheetml/);
    await crm(privatePath + "/consents")
      .send({ baseVersion: 2, action: "WITHDRAWN" })
      .expect(201);
    assert.equal(
      (await crm(privatePath, "get").expect(200)).body.phone,
      "•••• 0000",
    );
    assert.equal(
      await admin.followUp.count({
        where: { leadId: opportunity.id, status: "OPEN" },
      }),
      0,
    );
    assert.equal((await crm(privatePath, "get")).body.location, undefined);
    assert.equal((await crm(privatePath, "get")).body.survey, undefined);
    assert.equal((await crm("contacts/pins", "get")).body.length, 0);
    await crm("contacts/export").send({ confirmed: true }).expect(409);
    await crm(privatePath, "patch")
      .send({
        ...privateBody,
        consent: undefined,
        personalRecord: true,
        baseVersion: 3,
        location,
      })
      .expect(403);
    await crm(privatePath, "delete").send({ baseVersion: 3 }).expect(200);
    assert.equal(
      (await admin.contact.findUniqueOrThrow({ where: { id: created.id } }))
        .identityBox,
      null,
    );
    const again = await crm("contacts").send(privateBody).expect(201);
    await admin.contact.update({
      where: { id: again.body.id },
      data: { retireAt: new Date(0) },
    });
    await crm("contacts/" + again.body.id, "get").expect(404);
    const retired = await admin.contact.findUniqueOrThrow({
      where: { id: again.body.id },
    });
    assert.ok(retired.deletedAt && !retired.identityBox && !retired.retireAt);
    const auditText = JSON.stringify(await admin.auditEvent.findMany());
    assert.ok(
      !auditText.includes(e164) && !auditText.includes(privateBody.name),
    );
  } finally {
    simulated.mock.restore();
  }
  await assert.rejects(
    db.$executeRaw`UPDATE post_versions SET version_no=2 WHERE false`,
  );
  await assert.rejects(
    db.$executeRaw`UPDATE approvals SET version_hash='bad' WHERE false`,
  );
  await assert.rejects(
    db.$executeRaw`DELETE FROM publish_attempts WHERE false`,
  );
  await api
    .post("/api/v1/audit/revoke-others")
    .set("Cookie", first)
    .expect(403);
  const another = await login();
  const before = await crm("audit?limit=2", "get").expect(200);
  assert.ok(before.body.otherSessions >= 1);
  assert.equal(before.body.cloud, false);
  assert.equal(before.body.events.length, 2);
  assert.deepEqual(Object.keys(before.body.events[0]).sort(), [
    "action",
    "id",
    "occurredAt",
  ]);
  await crm("audit/revoke-others").expect(204);
  await api.get(settings).set("Cookie", another).expect(401);
  const after = await crm("audit", "get").expect(200);
  assert.equal(after.body.otherSessions, 0);
  assert.equal(after.body.events[0].action, "REVOKE_OTHERS");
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
