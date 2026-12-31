import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsInt, IsUUID, IsOptional, Min, Max } from "class-validator";
import { Type } from "class-transformer";
import type { Prisma } from "../../generated/prisma/client.js";
import type { Database } from "../../db.js";
import type { Context } from "../security.js";

export type Tx = Prisma.TransactionClient;
export class Version {
  @ApiProperty() @IsInt() @Min(1) baseVersion!: number;
}
export class Page {
  @ApiPropertyOptional() @IsOptional() @IsUUID() cursor?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}
export function page(q: Page) {
  return {
    take: q.limit,
    orderBy: { id: "asc" as const },
    ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
  };
}
export function found<T>(row: T | null | undefined): T {
  if (row == null) throw new NotFoundException();
  return row;
}
export function check<T extends { version: number }>(
  row: T | null,
  input: Version,
) {
  const current = found(row);
  if (current.version !== input.baseVersion) throw new ConflictException();
  return current;
}
export const bump = { increment: 1 };
export function requireTrue(valid: boolean) {
  if (!valid) throw new BadRequestException();
}
export function transact<T>(
  db: Database,
  req: Context,
  action: string,
  work: (tx: Tx, ownerId: string) => Promise<T>,
) {
  const ownerId = req.actor.id;
  return db.client.$transaction(async (tx) => {
    // Serialize changes per owner so consent checks and scheduling cannot race.
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${ownerId}))`;
    const result = await work(tx, ownerId);
    await tx.auditEvent.create({
      data: {
        actorId: ownerId,
        requestId: req.requestId,
        action,
        outcome: "OK",
      },
    });
    return result;
  });
}
export function instant(value: string) {
  const date = new Date(value);
  requireTrue(
    Number.isFinite(date.valueOf()) && /(?:Z|[+-]\d\d:\d\d)$/.test(value),
  );
  return date;
}
