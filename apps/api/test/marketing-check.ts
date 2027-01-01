import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Test } from "supertest";
import sharp from "sharp";

export async function checkMarketing(
  api: (path: string, method?: "get" | "post" | "patch" | "delete") => Test,
) {
  const create = async (path: string, body: object, code = 201) =>
    (await api(path).send(body).expect(code)).body;
  const get = async (path: string) => (await api(path, "get").expect(200)).body;
  const now = Date.now(),
    later = new Date(now + 86400000).toISOString();
  const channel = {
    platform: "FACEBOOK",
    nickname: "Kênh DEMO",
    audience: "HOME",
    tone: "FRIENDLY",
    postingLimit: 2,
    profileUrl: "https://www.facebook.com/",
  };
  await create("social-accounts", { ...channel, token: "unauthorized" }, 400);
  await create(
    "social-accounts",
    { ...channel, profileUrl: "https://outside.invalid/" },
    400,
  );
  for (const profileUrl of [
    "https://facebook.com.evil.invalid/test",
    "https://www.facebook.com/redirect?next=https://outside.invalid",
    "https://www.instagram.com/wrong",
  ])
    await create("social-accounts", { ...channel, profileUrl }, 400);
  const a = await create("social-accounts", channel);
  assert.equal(
    (await get("social-accounts/" + a.id + "/capabilities")).PUBLISH,
    "MANUAL",
  );
  const campaign = await create("campaigns", {
    name: "Chiến dịch A",
    objective: "INTRO",
    startAt: new Date(now - 60000).toISOString(),
    endAt: later,
    active: true,
  });
  const img = await sharp({
    create: { width: 30, height: 20, channels: 3, background: "red" },
  })
    .jpeg()
    .withExif({ IFD0: { Copyright: "sample" } })
    .toBuffer();
  const send = (
    data: Buffer,
    type = "image/jpeg",
    classification = "AI_PUBLIC_OK",
  ) =>
    api("media")
      .field("usageRights", "true")
      .field("classification", classification)
      .field("tag", "TV")
      .attach("image", data, { filename: "upload.jpg", contentType: type });
  await send(img, "image/png").expect(400);
  await send(Buffer.alloc(1048577)).expect(413);
  const privatePhoto = (await send(img, "image/jpeg", "PRIVATE").expect(201))
    .body;
  const asset = (await send(img).expect(201)).body;
  const ticket = await get("media/" + asset.id + "/download-url");
  const file = await get(ticket.url.slice("/api/v1/".length));
  assert.equal((await sharp(file).metadata()).exif, undefined);
  const brief = { accountId: a.id, goal: "TV", publicOnly: true };
  await create("ai/content", { ...brief, phone: "0000000000" }, 400);
  await create("ai/content", { ...brief, mediaId: privatePhoto.id }, 409);
  const template = await create("ai/content", { ...brief, mediaId: asset.id });
  assert.equal(template.provider, "TEMPLATE");
  const input = {
    accountId: a.id,
    caption: template.drafts[0].caption,
    campaignId: campaign.id,
    mediaId: asset.id,
  };
  await create("posts", { ...input, caption: "Nhắn 0000000000" }, 400);
  const draft = await create("posts", input),
    path = "publications/" + draft.id + "/";
  const pending = await create(path + "request-approval", { baseVersion: 1 });
  const approve = (row: typeof draft) => ({
    baseVersion: row.version,
    expiresAt: later,
    expectedVersionHash: row.postVersion.contentHash,
    expectedApprovalDigest: row.approvalDigest,
  });
  await create("settings/manual", { enabled: false });
  await create(path + "approve", approve(pending), 409);
  const next = await create(path + "request-approval", { baseVersion: 3 });
  await create(path + "approve", approve(next), 403);
  await create("settings/manual", { enabled: true });
  await create(
    path + "approve",
    { ...approve(next), expectedApprovalDigest: "a".repeat(64) },
    409,
  );
  await create(
    path + "approve",
    { ...approve(next), expiresAt: new Date(now - 1000).toISOString() },
    409,
  );
  const approved = await create(path + "approve", approve(next));
  const pass = { baseVersion: approved.version, operationId: randomUUID() };
  await create("posts/" + draft.postVersion.postId + "/versions", {
    caption: "Nội dung mẫu đã thay đổi.",
    baseVersion: 1,
    mediaId: asset.id,
  });
  await create(path + "manual-handoff", pass, 409);
  const fresh = await create(path + "request-approval", {
    baseVersion: approved.version + 1,
  });
  const newApproval = await create(path + "approve", approve(fresh));
  await api("social-accounts/" + a.id, "patch")
    .send({ ...channel, baseVersion: 1, tone: "BRIEF" })
    .expect(200);
  await create(
    path + "manual-handoff",
    { ...pass, baseVersion: newApproval.version },
    409,
  );
  const reset = await create(path + "revoke", {
    baseVersion: newApproval.version,
  });
  const verified = await create(path + "request-approval", {
    baseVersion: reset.version,
  });
  const green = await create(path + "approve", approve(verified));
  const op = { baseVersion: green.version, operationId: randomUUID() };
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await create(path + "manual-handoff", op)).state,
      "NEEDS_MANUAL_ACTION",
    );
  const confirm = {
    baseVersion: green.version + 1,
    operationId: randomUUID(),
    confirmed: true,
  };
  await create(path + "confirm-manual", { ...confirm, confirmed: false }, 400);
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await create(path + "confirm-manual", confirm)).state,
      "PUBLISHED",
    );
  assert.equal((await get(path + "attempts")).length, 2);
  await create(
    path + "confirm-manual",
    { ...confirm, externalUrl: "https://example.invalid/post/A" },
    409,
  );
  const { id: productId } = await create("products", {
    name: "Truyền hình QA",
    serviceType: "TV",
    active: true,
  });
  const promo = {
    verified: true,
    terms: "MONTHLY",
    priceVnd: 12000,
    setupFeeVnd: 0,
    sourceUrl: "https://fpt.vn/qa-only",
    validFrom: new Date(now - 60000).toISOString(),
    validTo: later,
    regionScope: "ALL",
  };
  const { id: offerId } = await create(
    "products/" + productId + "/offers",
    promo,
  );
  await create("ai/content", { ...brief, offerId }, 409);
  await api("offers/" + offerId, "patch")
    .send({ ...promo, publicSafe: true, baseVersion: 1 })
    .expect(200);
  const withOffer = await create("posts", {
    ...input,
    offerId,
    plannedAt: new Date(now + 3600000).toISOString(),
  });
  const route = "publications/" + withOffer.id + "/";
  const queue = await create(route + "request-approval", { baseVersion: 1 });
  const scheduled = await create(route + "approve", approve(queue));
  assert.equal(scheduled.state, "SCHEDULED");
  await create(
    route + "manual-handoff",
    { baseVersion: scheduled.version, operationId: randomUUID() },
    409,
  );
  const moved = (
    await api("publications/" + withOffer.id, "patch")
      .send({ accountId: a.id, baseVersion: scheduled.version })
      .expect(200)
  ).body;
  assert.equal(moved.state, "DRAFT");
  assert.equal(moved.approvals.length, 0);
  const queued = await create(route + "request-approval", {
    baseVersion: moved.version,
  });
  const final = await create(route + "approve", approve(queued));
  await api("offers/" + offerId, "patch")
    .send({ ...promo, publicSafe: true, baseVersion: 2, priceVnd: 12500 })
    .expect(200);
  await create(
    route + "manual-handoff",
    { baseVersion: final.version, operationId: randomUUID() },
    409,
  );
  const groupChannel = await create("social-accounts", {
    ...channel,
    platform: "FACEBOOK_GROUP",
  });
  await create("posts", { ...input, accountId: groupChannel.id }, 400);
  const group = await create("social-groups", {
    accountId: groupChannel.id,
    groupName: "Nhóm A",
    groupUrl: "https://www.facebook.com/groups/" + randomUUID().slice(0, 8),
    rules: "REVIEW",
    postingLimit: 1,
  });
  await create("posts", { ...input, accountId: a.id, groupId: group.id }, 400);
  await create("posts", {
    ...input,
    accountId: groupChannel.id,
    groupId: group.id,
  });
  const second = await create("posts", input);
  const p2 = "publications/" + second.id + "/";
  const wait = await create(p2 + "request-approval", { baseVersion: 1 });
  const ok = await create(p2 + "approve", approve(wait));
  await create("settings/publishing/disable", {}, 200);
  await create(
    p2 + "manual-handoff",
    { baseVersion: ok.version, operationId: randomUUID() },
    409,
  );
  await api("media/" + asset.id, "delete")
    .send({ baseVersion: 1 })
    .expect(200);
  await api(ticket.url.slice(8), "get").expect(404);
  const user = await create("contacts", {
    fixtureName: "Khách mẫu 32",
    phone: "0000" + String(Math.floor(Math.random() * 899999) + 100000),
    tag: "HOME",
    contactMethod: "CHAT",
    consent: true,
  });
  const lead = await create("leads", {
    contactId: user.id,
    serviceInterest: "TV",
    sourceType: "SOCIAL",
    urgent: false,
    requested: true,
  });
  const reply = await create("inbox/tasks", {
    accountId: a.id,
    leadId: lead.id,
    dueAt: later,
    note: "ADVICE",
  });
  await create("contacts/" + user.id + "/consents", {
    baseVersion: 1,
    action: "WITHDRAWN",
  });
  assert.ok(
    !(await get("inbox/tasks")).some((x: { id: string }) => x.id === reply.id),
  );
}
