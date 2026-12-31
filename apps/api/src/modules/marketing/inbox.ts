import {
  Body,
  Controller,
  Req,
  Get,
  Patch,
  Post,
  Query,
  Param,
  ParseUUIDPipe,
  ForbiddenException,
} from "@nestjs/common";
import { ApiCookieAuth, ApiProperty as P } from "@nestjs/swagger";
import { IsIn, IsUUID, IsISO8601 } from "class-validator";
import type { Context } from "../security.js";
import { Database } from "../../db.js";
import { account } from "./profiles.js";
import { actionable } from "../crm/leads.js";
import { usable } from "../crm/contacts.js";
import { visibleTasks } from "../followups.js";
import {
  instant,
  transact,
  Page,
  page,
  bump,
  Version,
  check,
  requireTrue,
} from "../crm/core.js";
class Reply {
  @P() @IsUUID() accountId!: string;
  @P() @IsUUID() leadId!: string;
  @P() @IsISO8601({ strict: true }) dueAt!: string;
  @P() @IsIn(["ADVICE", "AVAILABILITY", "OFFER"]) note!: string;
}
class Resolve extends Version {
  @P() @IsIn(["DONE", "CANCELLED"]) status!: "DONE" | "CANCELLED";
}
@ApiCookieAuth()
@Controller("inbox/tasks")
export class Inbox {
  constructor(private db: Database) {}
  @Get() list(@Req() r: Context, @Query() q: Page) {
    return this.db.client.inboxTask.findMany({
      ...page(q),
      where: {
        ...visibleTasks,
        ownerId: r.actor.id,
        status: "OPEN",
        account: { deletedAt: null },
      },
      orderBy: [{ dueAt: "asc" }, { id: "asc" }],
      include: {
        account: true,
        lead: { select: { contact: { select: { fixtureName: true } } } },
      },
    });
  }
  @Post() add(@Req() r: Context, @Body() d: Reply) {
    return transact(this.db, r, "INBOX_ADD", async (tx, ownerId) => {
      const lead = await actionable(tx, ownerId, d.leadId);
      if ((await usable(tx, ownerId, lead.contactId)).contactMethod !== "CHAT")
        throw new ForbiddenException();
      await account(tx, ownerId, d.accountId);
      return tx.inboxTask.create({
        data: { ...d, ownerId, dueAt: instant(d.dueAt) },
      });
    });
  }
  @Patch(":id") resolve(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Resolve,
  ) {
    return transact(this.db, r, "INBOX_RESOLVE", async (tx, ownerId) => {
      const item = check(
        await tx.inboxTask.findFirst({
          where: { ...visibleTasks, ownerId, id },
        }),
        d,
      );
      requireTrue(item.status === "OPEN");
      return tx.inboxTask.update({
        where: { id, ownerId },
        data: { status: d.status, version: bump },
      });
    });
  }
}
