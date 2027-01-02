import assert from "node:assert/strict";
import type { Tx } from "../src/modules/crm/core.js";
import {
  dispatch,
  reconcile,
  fingerprint,
  type Intent,
  type AttemptLog,
} from "../src/modules/marketing/delivery.js";

// Dedicated Postgres fixture. Never migrate the worker schema into the pilot.
export async function checkDelivery(tx: Tx) {
  await tx.$executeRaw`CREATE TEMP TABLE delivery_test(scope text NOT NULL, approval text NOT NULL, digest text NOT NULL, outcome text NOT NULL, PRIMARY KEY(scope,approval)) ON COMMIT DROP`;
  await tx.$executeRaw`CREATE TEMP TABLE delivery_audit(approval text NOT NULL, state text NOT NULL) ON COMMIT DROP`;
  const ledger = (): AttemptLog => ({
    async reserve(scope, id, digest) {
      return (
        (await tx.$executeRaw`WITH claimed AS (
 INSERT INTO delivery_test VALUES(${scope},${id},${digest},'UNKNOWN') ON CONFLICT DO NOTHING RETURNING approval,outcome)
 INSERT INTO delivery_audit SELECT approval,outcome FROM claimed`) === 1
      );
    },
    async settle(scope, id, digest, status) {
      return (
        (await tx.$executeRaw`WITH changed AS (
 UPDATE delivery_test SET outcome=${status} WHERE scope=${scope} AND approval=${id} AND digest=${digest} AND outcome='UNKNOWN' RETURNING approval,outcome)
 INSERT INTO delivery_audit SELECT approval,outcome FROM changed`) === 1
      );
    },
  });
  for (const provider of ["FACEBOOK_PAGE", "INSTAGRAM", "ZALO_OA"] as const) {
    const intent: Intent = {
      owner: "fixture",
      provider,
      account: "A",
      target: "channel",
      kind: "POST",
      version: "v1",
      contentHash: "draft",
      mediaHash: "media",
      factHash: "fact",
      mode: "API",
      scheduledAt: Date.now() - 100,
    };
    const approval = {
      id: "approval",
      confirmed: true,
      expires: Date.now() + 60000,
      digest: fingerprint(intent),
      revoked: false,
    };
    const access = {
      enabled: true,
      connected: true,
      scope: true,
      allowedNow: true,
      g2: true,
      g3: true,
    };
    let count = 0;
    const timeout = async () => {
      count++;
      throw Error("timeout");
    };
    for (const key of Object.keys(access))
      assert.equal(
        await dispatch(
          intent,
          approval,
          () => ({ ...access, [key]: false }),
          ledger(),
          timeout,
        ),
        "BLOCKED",
      );
    for (const change of [
      { version: "v2" },
      { owner: "other" },
      { account: "B" },
      { target: "other" },
      { contentHash: "edited" },
      { mediaHash: "edited" },
      { factHash: "edited" },
      { scheduledAt: 0 },
    ]) {
      assert.equal(
        await dispatch(
          { ...intent, ...change },
          approval,
          () => access,
          ledger(),
          timeout,
        ),
        "BLOCKED",
      );
    }
    for (const change of [
      { revoked: true },
      { expires: 0 },
      { confirmed: false },
    ])
      assert.equal(
        await dispatch(
          intent,
          { ...approval, ...change },
          () => access,
          ledger(),
          timeout,
        ),
        "BLOCKED",
      );
    assert.equal(count, 0);
    const run = () =>
      dispatch(intent, approval, () => access, ledger(), timeout);
    assert.equal(await run(), "UNKNOWN");
    assert.equal(await run(), "DUPLICATE");
    assert.equal(count, 1);
    const confirm = (digest: string) =>
      reconcile(intent, approval.id, ledger(), async () => ({
        digest,
        status: "CONFIRMED",
      }));
    assert.equal(await confirm("other"), false);
    assert.equal(await confirm(approval.digest), true);
    assert.equal(await confirm(approval.digest), false);
    assert.equal(await run(), "DUPLICATE");
    const message: Intent = { ...intent, kind: "MESSAGE", target: "thread" };
    const grant = { ...approval, id: "message", digest: fingerprint(message) };
    assert.equal(
      await dispatch(
        message,
        { ...grant, confirmed: false },
        () => access,
        ledger(),
        timeout,
      ),
      "BLOCKED",
    );
    assert.equal(
      await dispatch(
        message,
        grant,
        () => access,
        ledger(),
        async () => "CONFIRMED",
      ),
      "CONFIRMED",
    );
    assert.equal(
      await dispatch(message, grant, () => access, ledger(), timeout),
      "DUPLICATE",
    );
    assert.equal(count, 1);
  }
  const rows = await tx.$queryRaw<
    { n: number }[]
  >`select count(*)::integer as n from delivery_audit`;
  assert.equal(rows[0]!.n, 12);
}
