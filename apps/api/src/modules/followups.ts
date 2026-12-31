import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  Req,
  Query,
  ParseUUIDPipe,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import {
  ApiProperty,
  ApiPropertyOptional,
  ApiCookieAuth,
} from "@nestjs/swagger";
import { IsEnum, IsISO8601, IsOptional, IsUUID } from "class-validator";
import { ContactChannel, TaskStatus } from "../generated/prisma/client.js";
import { Database } from "../db.js";
import type { Context } from "./security.js";
import {
  bump,
  check,
  instant,
  Page,
  page,
  transact,
  Version,
  requireTrue,
} from "./crm/core.js";
import { actionable, closed } from "./crm/leads.js";
import { publicContact, usable } from "./crm/contacts.js";
class NewTask {
  @ApiProperty() @IsUUID() leadId!: string;
  @ApiProperty() @IsISO8601({ strict: true }) dueAt!: string;
  @ApiProperty({ enum: ContactChannel })
  @IsEnum(ContactChannel)
  channel!: ContactChannel;
}
class ChangeTask extends Version {
  @ApiProperty({ enum: TaskStatus }) @IsEnum(TaskStatus) status!: TaskStatus;
  @ApiPropertyOptional()
  @IsOptional()
  @IsISO8601({ strict: true })
  dueAt?: string;
}
class Tasks extends Page {
  @ApiPropertyOptional({ enum: TaskStatus })
  @IsOptional()
  @IsEnum(TaskStatus)
  status?: TaskStatus;
}
export const visibleTasks = {
  deletedAt: null,
  lead: {
    deletedAt: null,
    stage: { notIn: closed },
    contact: { doNotContact: false, deletedAt: null },
  },
};
@ApiCookieAuth()
@Controller("follow-ups")
export class TasksController {
  constructor(private db: Database) {}
  @Get()
  list(@Req() r: Context, @Query() q: Tasks) {
    return this.db.client.followUp.findMany({
      ...page(q),
      where: {
        ownerId: r.actor.id,
        ...visibleTasks,
        status: q.status ?? "OPEN",
      },
      include: {
        lead: {
          select: { serviceInterest: true, contact: { select: publicContact } },
        },
      },
      orderBy: [{ dueAt: "asc" }, { id: "asc" }],
    });
  }
  @Post()
  add(@Req() r: Context, @Body() dto: NewTask) {
    return transact(this.db, r, "FOLLOW_UP_ADD", async (tx, ownerId) => {
      const lead = await actionable(tx, ownerId, dto.leadId);
      if (
        (await usable(tx, ownerId, lead.contactId)).contactMethod !==
        dto.channel
      )
        throw new ForbiddenException();
      const dueAt = instant(dto.dueAt);
      return tx.followUp.create({ data: { ...dto, ownerId, dueAt } });
    });
  }
  @Patch(":id")
  change(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ChangeTask,
  ) {
    return transact(
      this.db,
      r,
      "FOLLOW_UP_" + dto.status,
      async (tx, ownerId) => {
        const row = check(
          await tx.followUp.findFirst({
            where: { ownerId, id, deletedAt: null },
          }),
          dto,
        );
        if (row.status !== "OPEN") throw new ConflictException();
        await actionable(tx, ownerId, row.leadId);
        const dueAt = dto.dueAt ? instant(dto.dueAt) : undefined;
        requireTrue(
          dto.status === "OPEN" ? !!dueAt && dueAt > row.dueAt : !dueAt,
        );
        return tx.followUp.update({
          where: { id, ownerId },
          data: {
            status: dto.status,
            dueAt,
            completedAt: dto.status === "DONE" ? new Date() : null,
            version: bump,
          },
        });
      },
    );
  }
}
