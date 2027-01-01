import { Controller, Get, HttpCode, Post, Req, Query } from "@nestjs/common";
import { ApiCookieAuth, ApiOkResponse, ApiProperty } from "@nestjs/swagger";
import { Database } from "../db.js";
import { runtime } from "../config.js";
import { type Context } from "./security.js";
import { Page, transact } from "./crm/core.js";
import type { Prisma } from "../generated/prisma/client.js";

const actions = [
  "LOGIN",
  "LOGOUT",
  "REVOKE_ALL",
  "REVOKE_OTHERS",
  "SETTINGS",
  "DISABLE_PUBLISHING",
  "CONSENT_GRANTED",
  "CONSENT_WITHDRAWN",
  "CONTACT_GRANTED",
  "CONTACT_EXPORT",
  "REPORT_EXPORT",
  "SUBMISSION_ACCEPT",
  "SUBMISSION_LINK",
  "SUBMISSION_REJECT",
  "COMMISSION_CONFIRMED",
  "COMMISSION_PAID",
  "COMMISSION_VOID",
  "CONTACT_ERASE",
  "CONTACT_EXPIRE",
  "PUBLICATION_APPROVE",
  "PUBLICATION_REVOKE",
  "PUBLICATION_CONFIRM",
];
class AuditRow {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: actions }) action!: string;
  @ApiProperty() occurredAt!: Date;
}
class Activity {
  @ApiProperty({ type: [AuditRow] }) events!: AuditRow[];
  @ApiProperty() otherSessions!: number;
  @ApiProperty() cloud!: boolean;
}
@Controller("audit")
@ApiCookieAuth()
export class AuditController {
  constructor(private readonly db: Database) {}
  @Get()
  @ApiOkResponse({ type: Activity })
  async recent(@Req() req: Context, @Query() page: Page): Promise<Activity> {
    const actor = req.actor;
    const [events, otherSessions] = await this.db.client.$transaction([
      this.db.client.auditEvent.findMany({
        where: { actorId: actor.id, action: { in: actions }, outcome: "OK" },
        orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
        ...(page.cursor ? { cursor: { id: page.cursor }, skip: 1 } : {}),
        take: page.limit,
        select: { id: true, action: true, occurredAt: true },
      }),
      this.db.client.session.count({
        where: {
          userId: actor.id,
          id: { not: actor.sessionId },
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
      }),
    ]);
    return { events, otherSessions, cloud: "RENDER" in runtime() };
  }
  @Post("revoke-others")
  @HttpCode(204)
  async revokeOthers(@Req() req: Context) {
    await transact(this.db, req, "REVOKE_OTHERS", async (tx, userId) => {
      const now = new Date();
      await tx.session.updateMany({
        where: {
          userId,
          id: { not: req.actor.sessionId },
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { revokedAt: now },
      });
    });
  }
}
export function audit(
  tx: Prisma.TransactionClient,
  action:
    | "LOGIN"
    | "LOGOUT"
    | "REVOKE_ALL"
    | "BOOTSTRAP"
    | "SETTINGS"
    | "DISABLE_PUBLISHING",
  requestId: string,
  actorId?: string,
) {
  return tx.auditEvent.create({
    data: { actorId, action, requestId, outcome: actorId ? "OK" : "DENIED" },
  });
}
