import {
  Body,
  ConflictException,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import {
  ApiCookieAuth,
  ApiProperty as P,
  ApiPropertyOptional as O,
} from "@nestjs/swagger";
import {
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateIf,
} from "class-validator";
import { TargetMetric, type SalesResult } from "../generated/prisma/client.js";
import { Database } from "../db.js";
import {
  bump,
  check,
  found,
  requireTrue,
  transact,
  type Tx,
  Version,
} from "./crm/core.js";
import type { Context } from "./security.js";

class Month {
  @P() @Matches(/^20\d\d-(0[1-9]|1[0-2])$/) month!: string;
}
class Target extends Month {
  @P({ enum: TargetMetric }) @IsEnum(TargetMetric) metric!: TargetMetric;
  @P() @IsInt() @Min(0) @Max(1000000000) targetValue!: number;
  @P() @IsInt() @Min(0) baseVersion!: number;
}
class Rule {
  @P() @IsUUID() productId!: string;
  @P()
  @Matches(/^20\d\d-\d\d-\d\d$/)
  @IsISO8601({ strict: true })
  effectiveFrom!: string;
  @P()
  @Matches(/^20\d\d-\d\d-\d\d$/)
  @IsISO8601({ strict: true })
  effectiveTo!: string;
  @P() @IsInt() @Min(0) @Max(2000000000) fixedAmountVnd!: number;
  @P({ enum: ["REGISTERED", "INSTALLED"] })
  @IsIn(["REGISTERED", "INSTALLED"])
  qualifyingStatus!: "REGISTERED" | "INSTALLED";
}
class Change extends Version {
  @P({ enum: ["CONFIRMED", "PAID", "VOID"] })
  @IsIn(["CONFIRMED", "PAID", "VOID"])
  status!: "CONFIRMED" | "PAID" | "VOID";
  @O()
  @ValidateIf((_, v) => v !== undefined)
  @IsInt()
  @Min(-2000000000)
  @Max(2000000000)
  adjustmentVnd?: number;
  @O()
  @ValidateIf((_, v) => v !== undefined)
  @Matches(/^[\p{L}\p{M}0-9 .,()-]{3,120}$/u)
  reason?: string;
}
const asDate = (s: string) => new Date(s + "T00:00:00Z");
const vnDay = (d: Date) =>
  asDate(new Date(d.getTime() + 7 * 3600000).toISOString().slice(0, 10));

// Called under the same per-owner transaction lock as the stage change.
export async function estimate(tx: Tx, sale: SalesResult) {
  const { ownerId, productId, status } = sale;
  if (status === "CANCELLED") return;
  const earnedAt =
    status === "INSTALLED" ? sale.installedAt! : sale.registeredAt;
  const day = vnDay(earnedAt);
  const rule = await tx.commissionRule.findFirst({
    where: {
      ownerId,
      productId,
      qualifyingStatus: status,
      effectiveFrom: { lte: day },
      effectiveTo: { gte: day },
    },
    include: { product: { select: { name: true } } },
  });
  if (!rule) return;
  const existing = await tx.commissionEntry.findUnique({
    where: {
      salesResultId_ruleId: { salesResultId: sale.id, ruleId: rule.id },
    },
  });
  if (existing) {
    if (existing.status === "VOID")
      await tx.commissionEntry.update({
        where: { ownerId, id: existing.id },
        data: {
          status: "ESTIMATED",
          earnedAt,
          version: bump,
          reason: null,
          adjustmentVnd: 0,
          confirmedAt: null,
        },
      });
    return;
  }
  await tx.commissionEntry.create({
    data: {
      ownerId,
      salesResultId: sale.id,
      ruleId: rule.id,
      earnedAt,
      amountVnd: rule.fixedAmountVnd,
      ruleSnapshot: {
        productId,
        product: rule.product.name,
        qualifyingStatus: status,
        from: rule.effectiveFrom.toISOString().slice(0, 10),
        to: rule.effectiveTo.toISOString().slice(0, 10),
        amount: rule.fixedAmountVnd,
      },
    },
  });
}
export async function cancelEstimate(
  tx: Tx,
  ownerId: string,
  salesResultId: string,
) {
  const where = { ownerId, salesResultId };
  if (
    await tx.commissionEntry.findFirst({ where: { ...where, status: "PAID" } })
  )
    throw new ConflictException();
  await tx.commissionEntry.updateMany({
    where: { ...where, status: { in: ["ESTIMATED", "CONFIRMED"] } },
    data: {
      status: "VOID",
      reason: "Điều chỉnh kết quả bán hàng",
      version: bump,
    },
  });
}
@ApiCookieAuth()
@Controller()
export class RewardsController {
  constructor(private db: Database) {}
  @Get("kpi-targets") targets(@Req() r: Context, @Query() q: Month) {
    return this.db.client.kpiTarget.findMany({
      where: { ownerId: r.actor.id, monthStart: asDate(q.month + "-01") },
    });
  }
  @Post("kpi-targets") target(@Req() r: Context, @Body() d: Target) {
    return transact(this.db, r, "KPI_TARGET", async (tx, ownerId) => {
      const key = {
        ownerId,
        monthStart: asDate(d.month + "-01"),
        metric: d.metric,
      };
      const prior = await tx.kpiTarget.findFirst({ where: key });
      if ((prior?.version ?? 0) !== d.baseVersion)
        throw new ConflictException();
      return tx.kpiTarget.upsert({
        where: { ownerId_monthStart_metric: key },
        create: { ...key, targetValue: d.targetValue },
        update: { targetValue: d.targetValue, version: bump },
      });
    });
  }
  @Get("commission-rules") rules(@Req() r: Context) {
    return this.db.client.commissionRule.findMany({
      where: { ownerId: r.actor.id },
      include: { product: { select: { name: true } } },
      orderBy: { effectiveFrom: "desc" },
    });
  }
  @Post("commission-rules") rule(@Req() r: Context, @Body() d: Rule) {
    return transact(this.db, r, "COMMISSION_RULE", async (tx, ownerId) => {
      const effectiveFrom = asDate(d.effectiveFrom),
        effectiveTo = asDate(d.effectiveTo);
      requireTrue(effectiveFrom <= effectiveTo);
      found(
        await tx.product.findFirst({
          where: { ownerId, id: d.productId, deletedAt: null, active: true },
        }),
      );
      if (
        await tx.commissionRule.findFirst({
          where: {
            ownerId,
            productId: d.productId,
            qualifyingStatus: d.qualifyingStatus,
            effectiveFrom: { lte: effectiveTo },
            effectiveTo: { gte: effectiveFrom },
          },
        })
      )
        throw new ConflictException();
      return tx.commissionRule.create({
        data: { ownerId, ...d, effectiveFrom, effectiveTo },
      });
    });
  }
  @Get("commissions") entries(@Req() r: Context, @Query() q: Month) {
    const first = new Date(q.month + "-01T00:00:00+07:00"),
      end = asDate(q.month + "-01");
    end.setUTCMonth(end.getUTCMonth() + 1);
    end.setUTCHours(-7);
    return this.db.client.commissionEntry.findMany({
      where: { ownerId: r.actor.id, earnedAt: { gte: first, lt: end } },
      orderBy: { earnedAt: "desc" },
    });
  }
  @Patch("commissions/:id") reconcile(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Change,
  ) {
    return transact(
      this.db,
      r,
      "COMMISSION_" + d.status,
      async (tx, ownerId) => {
        const prior = check(
          await tx.commissionEntry.findFirst({ where: { id, ownerId } }),
          d,
        );
        const reason = d.reason?.trim(),
          adjustment = d.adjustmentVnd ?? 0;
        if (
          prior.status === "VOID" ||
          prior.status === "PAID" ||
          (d.status === "PAID" && prior.status !== "CONFIRMED") ||
          (d.status === "CONFIRMED" && prior.status !== "ESTIMATED")
        )
          throw new ConflictException();
        requireTrue(
          (d.status === "CONFIRMED" || d.adjustmentVnd === undefined) &&
            (!(adjustment || d.status === "VOID") ||
              (reason?.length ?? 0) >= 3) &&
            prior.amountVnd + adjustment >= 0 &&
            prior.amountVnd + adjustment <= 2147483647,
        );
        return tx.commissionEntry.update({
          where: { ownerId, id },
          data: {
            status: d.status,
            version: bump,
            ...(d.status === "CONFIRMED"
              ? { confirmedAt: new Date(), reason, adjustmentVnd: adjustment }
              : d.status === "PAID"
                ? { paidAt: new Date() }
                : { reason }),
          },
        });
      },
    );
  }
}
