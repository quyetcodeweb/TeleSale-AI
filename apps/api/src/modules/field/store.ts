import {
  ForbiddenException,
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { validateSync } from "class-validator";
import { plainToInstance } from "class-transformer";
import { createHash } from "node:crypto";
import { Database } from "../../db.js";
import { Prisma, type FieldEntity } from "../../generated/prisma/client.js";
import { bump, instant, requireTrue, transact, type Tx } from "../crm/core.js";
import type { Context } from "../security.js";
import { Ack, Area, Mutation, Point, Visit } from "./dto.js";

function decode<T extends object>(cls: new () => T, input: object) {
  const data = plainToInstance(cls, input);
  if (
    validateSync(data, {
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
    }).length
  )
    throw new BadRequestException();
  return data;
}
function payload(op: Mutation) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        op.entityType,
        op.entityId,
        op.action,
        op.baseVersion,
        op.dependsOn,
        Object.entries(op.patch).sort(([a], [b]) => a.localeCompare(b)),
      ]),
    )
    .digest("hex");
}
export async function record(
  tx: Tx,
  ownerId: string,
  type: FieldEntity,
  id: string,
) {
  const where = { id, ownerId };
  if (type === "TERRITORY") return tx.territory.findFirst({ where });
  if (type === "HOUSEHOLD") return tx.household.findFirst({ where });
  return tx.fieldVisit.findFirst({ where });
}
class Blocked extends Error {
  constructor(
    readonly version: number,
    readonly code: string,
  ) {
    super(code);
  }
}
async function update(tx: Tx, ownerId: string, op: Mutation) {
  const { entityId: id, entityType: type, action, baseVersion, patch } = op;
  const create = action === "CREATE",
    erase = action === "DELETE",
    where = { id, ownerId };
  const current = await record(tx, ownerId, type, id);
  if (current?.deletedAt || (!create && !current))
    throw new Blocked(current?.version ?? 0, "REMOVED");
  if ((current?.version ?? 0) !== baseVersion || create === !!current)
    throw new Blocked(current?.version ?? 0, "VERSION");
  if (erase) requireTrue(!Object.keys(patch).length);
  const tombstone = { deletedAt: new Date(), version: bump };
  if (type === "TERRITORY") {
    if (erase) {
      if (
        await tx.household.findFirst({
          where: { ownerId, territoryId: id, deletedAt: null },
        })
      )
        throw new Blocked(baseVersion, "HAS_POINTS");
      return tx.territory.update({ where, data: tombstone });
    }
    const data = decode(Area, patch);
    if (
      await tx.territory.findFirst({
        where: { ownerId, name: data.name, id: { not: id }, deletedAt: null },
      })
    )
      throw new Blocked(baseVersion, "NAME_TAKEN");
    return create
      ? tx.territory.create({ data: { ...where, ...data } })
      : tx.territory.update({ where, data: { ...data, version: bump } });
  }
  if (type === "HOUSEHOLD") {
    if (erase) {
      const visits = await tx.fieldVisit.findMany({
        where: { householdId: id, ownerId, deletedAt: null },
        select: { id: true, version: true },
      });
      await tx.fieldVisit.updateMany({
        where: { householdId: id, ownerId, deletedAt: null },
        data: tombstone,
      });
      if (visits.length)
        await tx.changeJournal.createMany({
          data: visits.map((x) => ({
            ownerId,
            entityId: x.id,
            entityType: "VISIT",
            version: x.version + 1,
            action: "DELETE",
          })),
        });
      return tx.household.update({ where, data: tombstone });
    }
    const data = decode(Point, patch);
    requireTrue((data.positionSource === "GPS") === (data.accuracyM != null));
    if (
      !(await tx.territory.findFirst({
        where: { id: data.territoryId, ownerId, deletedAt: null },
      }))
    )
      throw new Blocked(baseVersion, "PARENT_REMOVED");
    return create
      ? tx.household.create({ data: { ...where, ...data } })
      : tx.household.update({
          where,
          data: { ...data, accuracyM: data.accuracyM ?? null, version: bump },
        });
  }
  if (erase) return tx.fieldVisit.update({ where, data: tombstone });
  const input = decode(Visit, patch);
  if (current && "householdId" in current)
    requireTrue(input.householdId === current.householdId);
  if (
    !(await tx.household.findFirst({
      where: { ownerId, id: input.householdId, deletedAt: null },
    }))
  )
    throw new Blocked(baseVersion, "PARENT_REMOVED");
  const data = {
    ...input,
    visitedAt: instant(input.visitedAt),
    appointmentAt: input.appointmentAt ? instant(input.appointmentAt) : null,
  };
  requireTrue(
    data.visitedAt.getTime() <= Date.now() + 300000 &&
      (!data.appointmentAt || data.appointmentAt >= data.visitedAt),
  );
  return create
    ? tx.fieldVisit.create({ data: { ...where, ...data } })
    : tx.fieldVisit.update({ where, data: { ...data, version: bump } });
}
@Injectable()
export class FieldStore {
  constructor(private db: Database) {}
  async apply(req: Context, deviceId: string, op: Mutation): Promise<Ack> {
    // Never import operations from the previous, synthetic offline workspace.
    if (req.crm) throw new ForbiddenException();
    const { operationId, entityId, entityType, action } = op;
    const payloadHash = payload(op);
    try {
      return await transact(
        this.db,
        req,
        "FIELD_" + entityType + "_" + action,
        async (tx, ownerId) => {
          const key = { ownerId, deviceId, operationId };
          const previous = await tx.syncOperation.findUnique({
            where: { ownerId_deviceId_operationId: key },
          });
          if (previous) {
            if (previous.payloadHash !== payloadHash)
              throw new ConflictException();
            return {
              operationId,
              entityId,
              status: "DUPLICATE",
              version: previous.version,
            };
          }
          if (
            op.dependsOn.length &&
            (await tx.syncOperation.count({
              where: { ownerId, deviceId, operationId: { in: op.dependsOn } },
            })) !== op.dependsOn.length
          )
            throw new Blocked(0, "DEPENDENCY");
          const { version } = await update(tx, ownerId, op);
          await tx.changeJournal.create({
            data: { ownerId, entityId, entityType, action, version },
          });
          await tx.syncOperation.create({
            data: {
              ...key,
              entityId,
              payloadHash,
              version,
              outcome: "APPLIED",
            },
          });
          return { operationId, entityId, version, status: "APPLIED" };
        },
      );
    } catch (e) {
      if (e instanceof Blocked)
        return {
          operationId,
          entityId,
          version: e.version,
          status: e.code === "VERSION" ? "CONFLICT" : "REJECTED",
          errorCode: e.code,
        };
      if (
        e instanceof BadRequestException ||
        (e instanceof Prisma.PrismaClientKnownRequestError &&
          e.code === "P2002")
      )
        return {
          operationId,
          entityId,
          status: "REJECTED",
          version: 0,
          errorCode: "INVALID",
        };
      throw e;
    }
  }
}
