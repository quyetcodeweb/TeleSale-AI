import { Controller, Get, Req, Query } from "@nestjs/common";
import { ApiCookieAuth, ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, Matches, IsISO8601 } from "class-validator";
import { LeadSource } from "../generated/prisma/client.js";
import type { Context } from "./security.js";
import { Database } from "../db.js";
import { requireTrue } from "./crm/core.js";
export class Period {
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^\d{4}-\d\d-\d\d$/)
  @IsISO8601({ strict: true })
  from?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^\d{4}-\d\d-\d\d$/)
  @IsISO8601({ strict: true })
  to?: string;
}
export function period(q: Period, now = new Date()) {
  const day = new Date(now.getTime() + 7 * 3600000).toISOString().slice(0, 10);
  const from = q.from ?? day,
    to = q.to ?? day;
  const start = new Date(from + "T00:00:00+07:00"),
    end = new Date(to + "T00:00:00+07:00");
  end.setUTCDate(end.getUTCDate() + 1);
  requireTrue(end > start && end.getTime() - start.getTime() <= 366 * 86400000);
  return {
    from,
    to,
    start,
    end,
    cutoff: new Date(Math.min(end.getTime() - 1, now.getTime())),
  };
}
@Controller("reports")
@ApiCookieAuth()
export class ReportsController {
  constructor(private db: Database) {}
  @Get("summary")
  async summary(@Req() r: Context, @Query() q: Period) {
    const { from, to, start, end, cutoff } = period(q);
    const ownerId = r.actor.id,
      span = { gte: start, lt: end };
    const [visits, reached, cohort, installed, done, published] =
      await this.db.client.$transaction(
        [
          this.db.client.fieldVisit.count({
            where: { ownerId, deletedAt: null, visitedAt: span },
          }),
          this.db.client.fieldVisit.findMany({
            where: {
              ownerId,
              deletedAt: null,
              visitedAt: span,
              outcome: { notIn: ["NOT_REACHED", "NO_ANSWER"] },
            },
            distinct: ["householdId"],
            select: { householdId: true },
          }),
          this.db.client.lead.findMany({
            where: { ownerId, deletedAt: null, createdAt: span },
            select: {
              sourceType: true,
              events: {
                where: {
                  occurredAt: { lte: cutoff },
                  toStage: { in: ["REGISTERED", "INSTALLED"] },
                },
                take: 1,
                select: { id: true },
              },
            },
          }),
          this.db.client.salesResult.count({
            where: {
              ownerId,
              status: "INSTALLED",
              installedAt: span,
              lead: { deletedAt: null },
            },
          }),
          this.db.client.followUp.count({
            where: {
              ownerId,
              status: "DONE",
              completedAt: span,
              lead: { deletedAt: null },
            },
          }),
          this.db.client.publication.count({
            where: {
              ownerId,
              state: "PUBLISHED",
              confirmedAt: span,
              confirmationSource: "OWNER",
            },
          }),
        ],
        { isolationLevel: "RepeatableRead" },
      );
    const converted = cohort.filter((l) => l.events.length).length;
    return {
      from,
      to,
      cutoff,
      leads: cohort.length,
      visits,
      reached: reached.length,
      converted,
      conversion: cohort.length ? converted / cohort.length : null,
      installed,
      done,
      published,
      sources: Object.values(LeadSource).map((source) => ({
        source,
        total: cohort.filter((l) => l.sourceType === source).length,
        converted: cohort.filter(
          (l) => l.sourceType === source && l.events.length,
        ).length,
      })),
    };
  }
}
