import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Test } from "supertest";
export async function checkField(
  request: (path: string, method?: "get" | "post" | "patch" | "delete") => Test,
) {
  const deviceId = randomUUID();
  const mutation = (
    entityType: string,
    patch: object,
    dependsOn: string[] = [],
  ) => ({
    operationId: randomUUID(),
    entityId: randomUUID(),
    entityType,
    action: "CREATE",
    baseVersion: 0,
    patch,
    dependsOn,
  });
  const used = new Set<string>();
  let after = "";
  for (;;) {
    const { body } = await request(
      "territories?limit=100" + (after ? "&cursor=" + after : ""),
      "get",
    ).expect(200);
    for (const x of body) used.add(x.name);
    if (body.length < 100) break;
    after = body.at(-1).id;
  }
  const unique = Array.from(
    { length: 2600 },
    (_, i) =>
      "Khu " + String.fromCharCode(65 + Math.floor(i / 100)) + (i % 100),
  ).find((name) => !used.has(name));
  assert.ok(unique);
  const area = mutation("TERRITORY", { name: unique });
  const home = mutation(
    "HOUSEHOLD",
    {
      territoryId: area.entityId,
      label: "Điểm 90",
      lat: 10.77,
      lng: 106.7,
      positionSource: "MANUAL",
    },
    [area.operationId],
  );
  const visit = {
    householdId: home.entityId,
    outcome: "INTERESTED",
    providerSelfReported: "UNKNOWN",
    interests: ["INTERNET"],
    fixtureNote: "",
    visitedAt: new Date().toISOString(),
  };
  const visits = Array.from({ length: 20 }, () =>
    mutation("VISIT", visit, [home.operationId]),
  );
  const push = (operations: object[]) =>
    request("sync/push").send({ deviceId, operations });
  await push([home])
    .expect(201)
    .expect((r) => assert.equal(r.body[0].errorCode, "DEPENDENCY"));
  const batch = [area, home, ...visits];
  for (const status of ["APPLIED", "DUPLICATE"]) {
    const result = await push(batch).expect(201);
    assert.equal(result.body.length, 22);
    for (const ack of result.body) assert.equal(ack.status, status);
  }
  await push([{ ...area, patch: { name: "Khu X1", bad: true } }]).expect(409);
  const areaReport = () =>
    request("reports/summary?territoryId=" + area.entityId, "get").expect(200);
  const summary = (await areaReport()).body;
  assert.equal(summary.visits, 20);
  assert.equal(summary.reached, 1);
  assert.equal(summary.days[0].visits, 20);
  assert.equal(
    summary.areas.find((a: { id: string }) => a.id === area.entityId).visits,
    20,
  );
  await push(Array(51).fill({})).expect(400);
  await request("field-visits?limit=100&householdId=" + home.entityId, "get")
    .expect(200)
    .expect((r) => assert.equal(r.body.length, 20));
  await request(
    "households?bbox=106.68,10.76,106.72,10.80&status=INTERESTED&territoryId=" +
      area.entityId,
    "get",
  )
    .expect(200)
    .expect((r) => assert.equal(r.body[0].visits[0].outcome, "INTERESTED"));
  await request("households?bbox=0,0,100,100", "get").expect(400);
  await push([
    mutation("HOUSEHOLD", { ...home.patch, lng: 183 }),
    mutation("VISIT", { ...visit, fixtureNote: "outside-allowlist" }),
  ])
    .expect(201)
    .expect((r) =>
      assert.deepEqual(
        r.body.map((x: { status: string }) => x.status),
        ["REJECTED", "REJECTED"],
      ),
    );
  const op = {
    ...visits[0]!,
    operationId: randomUUID(),
    baseVersion: 1,
    action: "UPDATE",
    patch: { ...visit, outcome: "FOLLOW_UP" },
  };
  await push([op])
    .expect(201)
    .expect((r) => assert.equal(r.body[0].version, 2));
  await push([{ ...op, operationId: randomUUID() }])
    .expect(201)
    .expect((r) => assert.equal(r.body[0].status, "CONFLICT"));
  await request("field-visits/" + op.entityId, "patch")
    .send({
      baseVersion: 1,
      patch: op.patch,
      deviceId,
      operationId: randomUUID(),
    })
    .expect(409);
  const erase = (x: typeof home) => ({
    ...x,
    operationId: randomUUID(),
    action: "DELETE",
    patch: {},
    baseVersion: 1,
  });
  await push([erase(home), erase(area)])
    .expect(201)
    .expect((r) => assert.equal(r.body[1].status, "APPLIED"));
  await push([{ ...op, operationId: randomUUID(), baseVersion: 2 }])
    .expect(201)
    .expect((r) => assert.equal(r.body[0].errorCode, "REMOVED"));
  await request("households/" + home.entityId, "get").expect(404);
  assert.equal((await areaReport()).body.visits, 0);
  let cursor = "0",
    found = false;
  for (;;) {
    const { body } = await request(
      "sync/pull?limit=100&cursor=" + cursor,
      "get",
    ).expect(200);
    for (const e of body.changes)
      if (e.id === home.entityId) {
        assert.equal(e.action, "DELETE");
        assert.equal(e.record, undefined);
        found = true;
      }
    if (!body.hasMore) break;
    assert.notEqual(cursor, body.nextCursor);
    cursor = body.nextCursor;
  }
  assert.equal(found, true);
}
