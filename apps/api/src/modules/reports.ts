import { Controller, Get, Req, Query } from "@nestjs/common";
import { ApiCookieAuth, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsOptional,
  Matches,
  IsISO8601,
  IsEnum,
  IsUUID,
} from "class-validator";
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
class ReportFilters extends Period {
  @ApiPropertyOptional({
    enum: LeadSource,
    description: "Nguồn đầu tiên của cơ hội, áp dụng cho CRM",
  })
  @IsOptional()
  @IsEnum(LeadSource)
  source?: LeadSource;
  @ApiPropertyOptional({ format: "uuid", description: "Khu vực khảo sát" })
  @IsOptional()
  @IsUUID()
  territoryId?: string;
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
  async summary(@Req() r: Context, @Query() q: ReportFilters) {
    const { from, to, start, cutoff } = period(q);
    const ownerId = r.actor.id,
      span = { gte: start, lte: cutoff },
      crm = {
        ownerId,
        deletedAt: null,
        ...(q.source ? { sourceType: q.source } : {}),
      };
    const [field, areas, cohort, installed, done, published, meetings] =
      await this.db.client.$transaction(
        [
          this.db.client.fieldVisit.findMany({
            where: {
              ownerId,
              deletedAt: null,
              visitedAt: span,
              ...(r.crm ? { id: { in: [] } } : {}),
              household: {
                deletedAt: null,
                territory: { deletedAt: null },
                ...(q.territoryId ? { territoryId: q.territoryId } : {}),
              },
            },
            select: {
              householdId: true,
              visitedAt: true,
              outcome: true,
              household: { select: { territoryId: true } },
            },
          }),
          this.db.client.territory.findMany({
            where: {
              ownerId,
              deletedAt: null,
              ...(r.crm ? { id: { in: [] } } : {}),
            },
            select: { id: true, name: true },
            orderBy: [{ name: "asc" }, { id: "asc" }],
          }),
          this.db.client.lead.findMany({
            where: { ...crm, createdAt: span },
            select: {
              createdAt: true,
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
              lead: crm,
            },
          }),
          this.db.client.followUp.count({
            where: {
              ownerId,
              status: "DONE",
              completedAt: span,
              lead: crm,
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
          this.db.client.interaction.findMany({
            where: {
              ownerId,
              kind: "MEETING",
              happenedAt: span,
              lead: crm,
              ...(!r.crm ? { id: { in: [] } } : {}),
            },
            select: {
              happenedAt: true,
              outcome: true,
              lead: { select: { contactId: true } },
            },
          }),
        ],
        { isolationLevel: "RepeatableRead" },
      );
    const converted = cohort.filter((l) => l.events.length).length;
    const reached = new Set<string>();
    const counts = new Map<string, number>();
    const days = new Map<
      string,
      { date: string; visits: number; leads: number }
    >();
    function day(at: Date) {
      const date = new Date(at.getTime() + 7 * 3600000)
        .toISOString()
        .slice(0, 10);
      const row = days.get(date) ?? { date, visits: 0, leads: 0 };
      days.set(date, row);
      return row;
    }
    for (const m of meetings) {
      day(m.happenedAt).visits++;
      if (m.outcome === "ANSWERED" || m.outcome === "REQUESTED")
        reached.add(m.lead.contactId);
    }
    for (const visit of field) {
      day(visit.visitedAt).visits++;
      const id = visit.household.territoryId;
      counts.set(id, (counts.get(id) ?? 0) + 1);
      if (visit.outcome !== "NOT_REACHED" && visit.outcome !== "NO_ANSWER")
        reached.add(visit.householdId);
    }
    for (const lead of cohort) day(lead.createdAt).leads++;
    return {
      from,
      to,
      cutoff,
      leads: cohort.length,
      visits: field.length + meetings.length,
      reached: reached.size,
      days: [...days.values()].sort((a, b) => b.date.localeCompare(a.date)),
      areas: areas.map((area) => ({
        ...area,
        visits: counts.get(area.id) ?? 0,
      })),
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
