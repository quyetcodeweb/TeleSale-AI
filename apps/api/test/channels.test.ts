import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHash, createHmac } from "node:crypto";
import {
  AuthorizationFlow,
  ChannelSession,
  ChannelVault,
  scopeKey,
  type Binding,
} from "../src/modules/marketing/authorization.js";
import {
  dispatch,
  fingerprint,
  type Intent,
  receiveEvent,
} from "../src/modules/marketing/delivery.js";

const callback = "https://sandbox.invalid/callback";
for (const provider of ["FACEBOOK_PAGE", "INSTAGRAM", "ZALO_OA"] as const) {
  test(
    provider + " · callback, scope, token expiry and disconnect",
    async () => {
      const b: Binding = { account: "test", owner: "owner", provider };
      const flow = new AuthorizationFlow(callback);
      const grant = flow.start(b, "session");
      const consume = () => flow.consume(b, "session", grant.state, callback);
      assert.throws(() =>
        flow.consume(b, "session", grant.state, callback + "/other"),
      );
      assert.throws(() => flow.consume(b, "other", grant.state, callback));
      assert.throws(() =>
        flow.consume(
          { ...b, account: "other" },
          "session",
          grant.state,
          callback,
        ),
      );
      assert.equal(
        createHash("sha256").update(consume()).digest("base64url"),
        grant.code_challenge,
      );
      assert.throws(consume);
      const vault = new ChannelVault(randomBytes(32), "fixture-v1");
      const input = {
        access: randomBytes(32).toString("hex"),
        refresh: randomBytes(32).toString("hex"),
        scopes: ["inbox"],
        expires: Date.now() + 60000,
      };
      const blob = vault.seal(b, input);
      assert.ok(
        !blob.ciphertext.includes(input.access) &&
          !blob.ciphertext.includes(input.refresh),
      );
      assert.notEqual(blob.ciphertext, vault.seal(b, input).ciphertext);
      assert.equal(vault.read({ ...b, owner: "other" }, blob, "inbox"), null);
      assert.equal(vault.read(b, { ...blob, keyId: "other" }, "inbox"), null);
      assert.equal(
        vault.read(
          b,
          vault.seal(b, { ...input, expires: Date.now() - 1 }),
          "inbox",
        ),
        null,
      );
      const rows = new Map([[scopeKey(b), blob]]);
      const session = new ChannelSession(flow, vault, {
        read: async (k) => rows.get(k),
        remove: async (k) => {
          rows.delete(k);
        },
      });
      assert.equal(await session.token(b, "inbox"), input.access);
      assert.equal(await session.token(b, "publish"), null);
      const pending = flow.start(b, "session");
      await session.disconnect(b);
      assert.throws(() => flow.consume(b, "session", pending.state, callback));
      assert.equal(await session.token(b, "inbox"), null);
      assert.equal(rows.size, 0);
    },
  );
}
test("invalid, duplicate and stale mock webhook, no acknowledgement before storage", async () => {
  const binding: Binding = {
    account: "test",
    owner: "owner",
    provider: "FACEBOOK_PAGE",
  };
  const key = randomBytes(32),
    seen = new Set<string>();
  const raw = Buffer.from(
    JSON.stringify({ account: "test", eventId: "event", at: Date.now() }),
  );
  const signature =
    "sha256=" + createHmac("sha256", key).update(raw).digest("hex");
  const receive = (body: Buffer, tag: string) =>
    receiveEvent(
      binding,
      body,
      tag,
      key,
      (b) => JSON.parse(b.toString()),
      async (scope, id) => {
        const k = scope + id;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      },
    );
  assert.equal(await receive(Buffer.from("changed"), signature), "REJECTED");
  assert.equal(await receive(raw, ""), "REJECTED");
  assert.equal(
    await receiveEvent(
      binding,
      raw,
      signature,
      key,
      () => ({ eventId: "x", at: 1, account: "test" }),
      async () => true,
    ),
    "REJECTED",
  );
  await assert.rejects(
    receiveEvent(
      binding,
      raw,
      signature,
      key,
      (b) => JSON.parse(b.toString()),
      async () => {
        throw Error("not persisted");
      },
    ),
  );
  assert.equal(await receive(raw, signature), "ACCEPTED");
  assert.equal(await receive(raw, signature), "DUPLICATE");
  assert.equal(seen.size, 1);
});
test("kill switch or revoked approval after reservation prevents delivery", async () => {
  const intent: Intent = {
    owner: "fixture",
    account: "page",
    provider: "FACEBOOK_PAGE",
    kind: "POST",
    target: "page",
    mode: "API",
    version: "v1",
    contentHash: "a",
    mediaHash: "b",
    factHash: "c",
    scheduledAt: 0,
  };
  for (const action of ["kill", "revoke"]) {
    const approval = {
      id: "test",
      digest: fingerprint(intent),
      expires: Date.now() + 10000,
      revoked: false,
      confirmed: true,
    };
    let enabled = true,
      attempts = 0;
    const statuses: string[] = [];
    const result = await dispatch(
      intent,
      approval,
      () => ({
        enabled,
        connected: true,
        scope: true,
        allowedNow: true,
        g2: true,
        g3: true,
      }),
      {
        reserve: async () => {
          if (action === "kill") enabled = false;
          else approval.revoked = true;
          return true;
        },
        settle: async (_scope, _id, _digest, state) => {
          statuses.push(state);
          return true;
        },
      },
      async () => {
        attempts++;
        return "CONFIRMED";
      },
    );
    assert.equal(result, "BLOCKED");
    assert.equal(attempts, 0);
    assert.deepEqual(statuses, ["NOT_SENT"]);
  }
});
