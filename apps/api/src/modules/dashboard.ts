import { Controller, Get, Module, Req, Query } from "@nestjs/common";
import { ApiCookieAuth, ApiOkResponse, ApiProperty } from "@nestjs/swagger";
import { Database } from "../db.js";
import type { Context } from "./security.js";
import { Period, period } from "./reports.js";
import { visibleTasks } from "./followups.js";
class Appointment {
  @ApiProperty() id!: string;
  @ApiProperty() leadId!: string;
  @ApiProperty() version!: number;
  @ApiProperty() dueAt!: string;
  @ApiProperty() time!: string;
  @ApiProperty() title!: string;
  @ApiProperty() detail!: string;
  @ApiProperty() done!: boolean;
}
class Demo {
  @ApiProperty() privateCrm!: boolean;
  @ApiProperty({ type: Number, nullable: true }) crmRetentionDays!:
    number | null;
  @ApiProperty() leads!: number;
  @ApiProperty() visits!: number;
  @ApiProperty() pending!: number;
  @ApiProperty({ type: [Appointment] }) appointments!: Appointment[];
}
@Controller("dashboard")
@ApiCookieAuth()
class DashboardController {
  constructor(private db: Database) {}
  @Get()
  @ApiOkResponse({ type: Demo })
  async summary(@Req() r: Context, @Query() q: Period): Promise<Demo> {
    const ownerId = r.actor.id,
      { start, end } = period(q);
    const [visits, leads, tasks, pending] = await this.db.client.$transaction([
      r.crm
        ? this.db.client.interaction.count({
            where: {
              ownerId,
              kind: "MEETING",
              happenedAt: { gte: start, lt: end },
              lead: { deletedAt: null },
            },
          })
        : this.db.client.fieldVisit.count({
            where: {
              ownerId,
              deletedAt: null,
              visitedAt: { gte: start, lt: end },
            },
          }),
      this.db.client.lead.count({
        where: { ownerId, createdAt: { gte: start, lt: end }, deletedAt: null },
      }),
      this.db.client.followUp.findMany({
        where: {
          ownerId,
          ...visibleTasks,
          OR: [
            {
              status: "OPEN",
              dueAt: q.from ? { gte: start, lt: end } : { lt: end },
            },
            { status: "DONE", completedAt: { gte: start, lt: end } },
          ],
        },
        include: {
          lead: { select: { contact: { select: { fixtureName: true } } } },
        },
        orderBy: [{ dueAt: "asc" }, { id: "asc" }],
      }),
      this.db.client.publication.count({
        where: { ownerId, state: "PENDING_APPROVAL" },
      }),
    ]);
    const fmt = new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    return {
      crmRetentionDays: r.crm?.days ?? null,
      privateCrm: !!r.crm,
      leads,
      visits,
      pending,
      appointments: tasks.map((t) => ({
        id: t.id,
        leadId: t.leadId,
        version: t.version,
        dueAt: t.dueAt.toISOString(),
        time: fmt.format(t.dueAt),
        title:
          { CALL: "Gọi", CHAT: "Nhắn tin", MEETING: "Gặp" }[t.channel] +
          " · " +
          t.lead.contact.fixtureName,
        detail:
          (t.status === "OPEN" && t.dueAt < new Date() ? "Quá hạn · " : "") +
          t.dueAt.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }),
        done: t.status === "DONE",
      })),
    };
  }
}
@Module({ controllers: [DashboardController] })
export class DashboardModule {}
