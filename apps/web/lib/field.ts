import Dexie, { type Table } from "dexie";
import { ApiFailure, call, current, write } from "./api";
export const outcomes = {
  NOT_REACHED: "Chưa tiếp cận",
  NO_ANSWER: "Vắng nhà",
  NO_INTEREST: "Chưa có nhu cầu",
  INTERESTED: "Quan tâm",
  FOLLOW_UP: "Hẹn lại",
  EXISTING_CUSTOMER: "Đang sử dụng",
};
export const notes = [
  "",
  "Hẹn gọi lại",
  "Muốn tư vấn",
  "Chưa gặp",
  "Cần khảo sát thêm",
  "Không có nhu cầu",
];
export const providers = {
  UNKNOWN: "Chưa rõ",
  A: "Nhà mạng A",
  B: "Nhà mạng B",
  OTHER: "Khác",
};
export type Area = { name: string };
export type Position = {
  lat: number;
  lng: number;
  positionSource: "GPS" | "MANUAL";
  accuracyM?: number;
};
export type Home = Position & { territoryId: string; label: string };
export type Visit = {
  householdId: string;
  visitedAt: string;
  outcome: keyof typeof outcomes;
  providerSelfReported: string;
  interests: string[];
  fixtureNote: string;
  appointmentAt?: string;
};
type Patches = { TERRITORY: Area; HOUSEHOLD: Home; VISIT: Visit };
type Kind = keyof Patches;
export type Entry<K extends Kind> = {
  id: string;
  kind: K;
  version: number;
  data: Patches[K];
};
type Row = Entry<"TERRITORY"> | Entry<"HOUSEHOLD"> | Entry<"VISIT">;
type Op = {
  seq?: number;
  operationId: string;
  entityId: string;
  entityType: Kind;
  action: "CREATE" | "UPDATE" | "DELETE";
  baseVersion: number;
  patch: object;
  dependsOn: string[];
  problem?: string;
};
type Change = {
  seq: string;
  id: string;
  entityType: Kind;
  version: number;
  action: string;
  record?: Record<string, unknown>;
};
type LocalMeta = { id: string; value: string };
class FieldDb extends Dexie {
  items!: Table<Row, string>;
  outbox!: Table<Op, number>;
  meta!: Table<LocalMeta, string>;
  constructor() {
    super("tsai-pilot-field-v1");
    this.version(1).stores({
      items: "id,kind",
      outbox: "++seq,&operationId,entityId",
      meta: "id",
    });
  }
}
export const db = new FieldDb();
const uuid = () => crypto.randomUUID();
export async function openField() {
  await db.transaction("rw", db.meta, async () => {
    if (!(await db.meta.get("device")))
      await db.meta.put({ id: "device", value: uuid() });
    await db.meta.put({
      id: "enabled",
      value: String(Date.now() + 12 * 3600000),
    });
  });
}
export async function lockField() {
  await db.transaction("rw", db.meta, db.outbox, db.items, async () => {
    await db.meta.delete("enabled");
    if ((await db.outbox.count()) === 0) {
      await db.items.clear();
      await db.meta.delete("cursor");
    }
  });
}
export async function allowed() {
  return Number((await db.meta.get("enabled"))?.value) > Date.now();
}

export async function snapshot() {
  const [items, queue] = await db.transaction(
    "r",
    db.items,
    db.outbox,
    async () => Promise.all([db.items.toArray(), db.outbox.toArray()]),
  );
  const merged = new Map(items.map((row) => [row.id, row]));
  for (const op of queue) {
    if (op.problem) continue;
    if (op.action === "DELETE") merged.delete(op.entityId);
    else
      merged.set(op.entityId, {
        id: op.entityId,
        version: op.baseVersion + 1,
        kind: op.entityType,
        data: op.patch,
      } as Row);
  }
  const rows = Array.from(merged.values());
  return {
    areas: rows.filter((x): x is Entry<"TERRITORY"> => x.kind === "TERRITORY"),
    homes: rows.filter((x): x is Entry<"HOUSEHOLD"> => x.kind === "HOUSEHOLD"),
    visits: rows
      .filter((x): x is Entry<"VISIT"> => x.kind === "VISIT")
      .sort((a, b) => b.data.visitedAt.localeCompare(a.data.visitedAt)),
    queue,
    items,
  };
}
export type Snapshot = Awaited<ReturnType<typeof snapshot>>;
function make<K extends Kind>(
  entityType: K,
  patch: Patches[K],
  row?: Entry<K>,
  dependsOn: string[] = [],
): Op {
  return {
    entityType,
    patch,
    operationId: uuid(),
    entityId: row?.id ?? uuid(),
    action: row ? "UPDATE" : "CREATE",
    baseVersion: row?.version ?? 0,
    dependsOn,
  };
}
export async function capture(
  area: Entry<"TERRITORY"> | undefined,
  areaName: string,
  home: Entry<"HOUSEHOLD"> | undefined,
  point: Position,
  label: string,
  data: Omit<Visit, "householdId">,
  visit?: Entry<"VISIT">,
) {
  return db.transaction("rw", db.outbox, db.meta, async () => {
    if (!(await allowed())) throw Error("locked");
    const ops: Op[] = [];
    const parent = area ? undefined : make("TERRITORY", { name: areaName });
    if (parent) ops.push(parent);
    const territoryId = area?.id ?? parent!.entityId;
    const pending = await db.outbox.toArray();
    const dependency = (id: string) =>
      [...pending, ...ops]
        .filter((o) => o.entityId === id)
        .slice(-1)
        .map((o) => o.operationId);
    const location = home
      ? undefined
      : make(
          "HOUSEHOLD",
          { ...point, label, territoryId },
          undefined,
          dependency(territoryId),
        );
    if (location) ops.push(location);
    const householdId = home?.id ?? location!.entityId;
    ops.push(
      make("VISIT", { ...data, householdId }, visit, [
        ...dependency(householdId),
        ...(visit ? dependency(visit.id) : []),
      ]),
    );
    await db.outbox.bulkAdd(ops);
    return territoryId;
  });
}
export async function discard(op: Op, keepLocal = false) {
  await db.transaction("rw", db.items, db.outbox, async () => {
    const row = await db.items.get(op.entityId);
    if (!op.seq || !(await db.outbox.get(op.seq))) return;
    if (keepLocal && row && op.problem === "VERSION") {
      const replacement = uuid();
      await db.outbox.put({
        ...op,
        operationId: replacement,
        baseVersion: row.version,
        problem: undefined,
      });
      await db.outbox
        .filter((x) => x.dependsOn.includes(op.operationId))
        .modify((x) => {
          x.dependsOn = x.dependsOn.map((k) =>
            k === op.operationId ? replacement : k,
          );
          if (x.problem === "DEPENDENCY") delete x.problem;
        });
    } else {
      const drop = new Set([op.operationId]);
      for (const x of await db.outbox.toArray()) {
        if (x.dependsOn.some((id) => drop.has(id))) drop.add(x.operationId);
        if (drop.has(x.operationId)) await db.outbox.delete(x.seq!);
      }
    }
  });
}
function project(c: Change) {
  const data = c.record!;
  const keys = {
    TERRITORY: ["name"],
    HOUSEHOLD: [
      "label",
      "territoryId",
      "lat",
      "lng",
      "positionSource",
      "accuracyM",
    ],
    VISIT: [
      "householdId",
      "outcome",
      "interests",
      "visitedAt",
      "fixtureNote",
      "appointmentAt",
      "providerSelfReported",
    ],
  }[c.entityType];
  return {
    id: c.id,
    kind: c.entityType,
    version: c.version,
    data: Object.fromEntries(
      keys.filter((k) => data[k] != null).map((k) => [k, data[k]]),
    ),
  } as Row;
}
async function pull() {
  for (;;) {
    const cursor = (await db.meta.get("cursor"))?.value ?? "0";
    const data: { changes: Change[]; nextCursor: string; hasMore: boolean } =
      await call("/sync/pull?limit=100&cursor=" + cursor);
    await db.transaction("rw", db.items, db.outbox, db.meta, async () => {
      if (!(await allowed())) throw new ApiFailure(401, "Cần đăng nhập lại.");
      if (((await db.meta.get("cursor"))?.value ?? "0") !== cursor) return;
      // The server returns the current snapshot for each journal entry.
      // Apply the latest row per ID in one IndexedDB batch on WebKit.
      const latest = new Map(data.changes.map((c) => [c.id, c]));
      const removed: string[] = [],
        rows: Row[] = [];
      for (const c of latest.values()) {
        if (c.action === "DELETE") removed.push(c.id);
        else if (c.record) rows.push(project(c));
      }
      if (removed.length) {
        await db.items.bulkDelete(removed);
        await db.outbox
          .where("entityId")
          .anyOf(removed)
          .modify({ problem: "REMOVED" });
      }
      if (rows.length) await db.items.bulkPut(rows);
      await db.meta.put({ id: "cursor", value: data.nextCursor });
    });
    if (!data.hasMore) return;
  }
}
let running: Promise<void> | undefined;
export function sync() {
  return (running ??= drain().finally(() => {
    running = undefined;
  }));
}
async function drain() {
  if (!(await allowed()) || !(await current()))
    throw new ApiFailure(401, "Cần đăng nhập lại.");
  const deviceId = (await db.meta.get("device"))?.value;
  if (!deviceId) throw Error("device");
  await pull();
  for (;;) {
    const pending = await db.outbox
      .filter((o) => !o.problem)
      .limit(12)
      .toArray();
    if (!pending.length) break;
    const operations = pending.map((o) => ({
      operationId: o.operationId,
      entityId: o.entityId,
      entityType: o.entityType,
      action: o.action,
      baseVersion: o.baseVersion,
      dependsOn: o.dependsOn,
      patch: o.patch,
    }));
    let results: { operationId: string; status: string; errorCode?: string }[];
    try {
      results = await write("/sync/push", { deviceId, operations });
    } catch (e) {
      if (!(e instanceof ApiFailure) || ![400, 409].includes(e.status)) throw e;
      await db.transaction("rw", db.outbox, async () => {
        for (const o of pending)
          await db.outbox.update(o.seq!, {
            problem: e.status === 409 ? "KEY" : "INVALID",
          });
      });
      continue;
    }
    if (results.length !== pending.length) throw Error("incomplete");
    // Persist server changes before retiring outbox rows. An interrupted replay is idempotent.
    await pull();
    await db.transaction("rw", db.outbox, async () => {
      for (const op of pending) {
        const ack = results.find((r) => r.operationId === op.operationId);
        if (!ack || !op.seq) throw Error("incomplete");
        if ((await db.outbox.get(op.seq))?.operationId !== op.operationId)
          continue;
        if (["DUPLICATE", "APPLIED"].includes(ack.status))
          await db.outbox.delete(op.seq);
        else
          await db.outbox.update(op.seq, {
            problem: ack.errorCode ?? "INVALID",
          });
      }
    });
  }
}
