import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Req,
  Query,
  ParseUUIDPipe,
  ForbiddenException,
  ConflictException,
} from "@nestjs/common";
import {
  ApiCookieAuth,
  ApiProperty,
  ApiPropertyOptional,
} from "@nestjs/swagger";
import {
  IsEnum,
  IsIn,
  IsBoolean,
  IsUUID,
  IsOptional,
  IsInt,
  Min,
} from "class-validator";
import {
  ContactChannel,
  LeadStage,
  LeadSource,
  ServiceKind,
} from "../../generated/prisma/client.js";
import { estimate, cancelEstimate } from "../rewards.js";
import { Database } from "../../db.js";
import type { Context } from "../security.js";
import {
  bump,
  check,
  found,
  Page,
  page,
  transact,
  Version,
  type Tx,
  requireTrue,
} from "./core.js";
import { usable, publicContact } from "./contacts.js";
class Interest {
  @ApiProperty({ enum: ServiceKind })
  @IsEnum(ServiceKind)
  serviceInterest!: ServiceKind;
  @ApiProperty() @IsBoolean() urgent!: boolean;
  @ApiProperty() @IsBoolean() requested!: boolean;
}
class CreateLead extends Interest {
  @ApiPropertyOptional() @IsOptional() @IsUUID() fieldVisitId?: string;
  @ApiProperty() @IsUUID() contactId!: string;
  @ApiProperty({ enum: LeadSource })
  @IsEnum(LeadSource)
  sourceType!: LeadSource;
}
class EditLead extends Interest {
  @ApiProperty() @IsInt() @Min(1) baseVersion!: number;
}
class Move extends Version {
  @ApiProperty({ enum: LeadStage }) @IsEnum(LeadStage) stage!: LeadStage;
  @ApiPropertyOptional() @IsOptional() @IsUUID() offerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) offerVersion?: number;
  @ApiProperty({ enum: ["PROGRESS", "CORRECTION"] })
  @IsIn(["PROGRESS", "CORRECTION"])
  reasonCode!: string;
}
class LogInteraction extends Version {
  @ApiProperty({ enum: ContactChannel })
  @IsEnum(ContactChannel)
  kind!: ContactChannel;
  @ApiProperty({ enum: ["ANSWERED", "BUSY", "REQUESTED", "NO_ANSWER"] })
  @IsIn(["ANSWERED", "BUSY", "REQUESTED", "NO_ANSWER"])
  outcome!: string;
}
class Filter extends Page {
  @ApiPropertyOptional() @IsOptional() @IsUUID() contactId?: string;
  @ApiPropertyOptional({ enum: LeadStage })
  @IsOptional()
  @IsEnum(LeadStage)
  stage?: LeadStage;
  @ApiPropertyOptional({ enum: LeadSource })
  @IsOptional()
  @IsEnum(LeadSource)
  sourceType?: LeadSource;
}
export const closed: LeadStage[] = ["LOST", "CANCELLED"];
export function priority(
  lead: {
    urgent: boolean;
    requested: boolean;
    stage: LeadStage;
    contact: { doNotContact: boolean };
    followUps: { dueAt: Date }[];
  },
  now = Date.now(),
) {
  const next = lead.followUps[0]?.dueAt;
  const reasons: string[] = [];
  let score = 0;
  if (!closed.includes(lead.stage) && !lead.contact.doNotContact) {
    if (lead.urgent) {
      score += 40;
      reasons.push("Cần ngay +40");
    }
    if (next && next.getTime() >= now && next.getTime() - now <= 259200000) {
      score += 30;
      reasons.push("Hẹn trong 3 ngày +30");
    }
    if (lead.requested) {
      score += 20;
      reasons.push("Đề nghị tư vấn +20");
    }
    if (next && next.getTime() < now) {
      score += 10;
      reasons.push("Quá hạn +10");
    }
  }
  return { score: Math.min(score, 100), reasons };
}
const leadInclude = {
  contact: { select: publicContact },
  followUps: {
    where: { status: "OPEN", deletedAt: null },
    orderBy: { dueAt: "asc" },
  },
  sales: true,
} as const;
export async function actionable(tx: Tx, ownerId: string, id: string) {
  const row = found(
    await tx.lead.findFirst({ where: { ownerId, id, deletedAt: null } }),
  );
  if (closed.includes(row.stage)) throw new ForbiddenException();
  await usable(tx, ownerId, row.contactId);
  return row;
}
async function closeTasks(tx: Tx, ownerId: string, leadId: string) {
  await tx.inboxTask.updateMany({
    where: { ownerId, status: "OPEN", leadId },
    data: { status: "CANCELLED", version: bump },
  });
  await tx.followUp.updateMany({
    where: { ownerId, leadId, status: "OPEN" },
    data: { status: "CANCELLED", version: bump },
  });
}
@ApiCookieAuth()
@Controller("leads")
export class LeadsController {
  constructor(private db: Database) {}
  @Get()
  async list(@Req() r: Context, @Query() q: Filter) {
    const rows = await this.db.client.lead.findMany({
      ...page(q),
      where: {
        ownerId: r.actor.id,
        deletedAt: null,
        contactId: q.contactId ?? undefined,
        stage: q.stage ?? undefined,
        sourceType: q.sourceType ?? undefined,
      },
      include: leadInclude,
    });
    return rows.map((row) => ({ ...row, ...priority(row) }));
  }
  @Get(":id")
  async detail(@Req() r: Context, @Param("id", ParseUUIDPipe) id: string) {
    const row = found(
      await this.db.client.lead.findFirst({
        where: { id, ownerId: r.actor.id, deletedAt: null },
        include: {
          ...leadInclude,
          events: { orderBy: { occurredAt: "desc" } },
          interactions: { orderBy: { happenedAt: "desc" } },
          followUps: { orderBy: { dueAt: "asc" } },
        },
      }),
    );
    return {
      ...row,
      ...priority({
        ...row,
        followUps: row.followUps.filter((x) => x.status === "OPEN"),
      }),
    };
  }
  @Post()
  create(@Req() r: Context, @Body() dto: CreateLead) {
    return transact(this.db, r, "LEAD_NEW", async (tx, ownerId) => {
      const person = await usable(tx, ownerId, dto.contactId);
      requireTrue(
        !!person.identityBox === !!r.crm && !(r.crm && dto.fieldVisitId),
      );
      if (dto.fieldVisitId) {
        requireTrue(dto.sourceType === "FIELD");
        found(
          await tx.fieldVisit.findFirst({
            where: {
              ownerId,
              id: dto.fieldVisitId,
              deletedAt: null,
              outcome: { in: ["INTERESTED", "FOLLOW_UP", "EXISTING_CUSTOMER"] },
            },
          }),
        );
      }
      const lead = await tx.lead.create({ data: { ownerId, ...dto } });
      await tx.leadStageEvent.create({
        data: {
          ownerId,
          leadId: lead.id,
          toStage: "NEW",
          reasonCode: "CREATED",
        },
      });
      return lead;
    });
  }
  @Patch(":id")
  edit(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: EditLead,
  ) {
    return transact(this.db, r, "LEAD_EDIT", async (tx, ownerId) => {
      const lead = check(await actionable(tx, ownerId, id), dto);
      if (
        lead.serviceInterest !== dto.serviceInterest &&
        (await tx.salesResult.findFirst({
          where: { ownerId, leadId: id, status: { not: "CANCELLED" } },
        }))
      )
        throw new ConflictException();
      return tx.lead.update({
        where: { ownerId, id },
        data: {
          urgent: dto.urgent,
          requested: dto.requested,
          serviceInterest: dto.serviceInterest,
          version: bump,
        },
      });
    });
  }
  @Delete(":id")
  remove(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: Version,
  ) {
    return transact(this.db, r, "LEAD_DELETE", async (tx, ownerId) => {
      check(
        await tx.lead.findFirst({ where: { id, ownerId, deletedAt: null } }),
        dto,
      );
      await closeTasks(tx, ownerId, id);
      return tx.lead.update({
        where: { ownerId, id },
        data: { deletedAt: new Date(), version: bump },
        select: { id: true },
      });
    });
  }
  @Post(":id/stage")
  stage(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: Move,
  ) {
    return transact(
      this.db,
      r,
      "LEAD_STAGE_" + dto.stage,
      async (tx, ownerId) => {
        const lead = check(
          await tx.lead.findFirst({ where: { id, ownerId, deletedAt: null } }),
          dto,
        );
        const stage = dto.stage;
        if (lead.stage === stage) throw new ConflictException();
        if (!closed.includes(stage)) await usable(tx, ownerId, lead.contactId);
        const order = Object.values(LeadStage);
        if (
          order.indexOf(stage) < order.indexOf(lead.stage) &&
          dto.reasonCode !== "CORRECTION"
        )
          throw new ConflictException();
        const sale = await tx.salesResult.findFirst({
          where: { ownerId, leadId: id },
        });
        const now = new Date();
        if (stage === "REGISTERED") {
          requireTrue(!!dto.offerId && !!dto.offerVersion);
          const offer = await tx.offer.findFirst({
            where: {
              ownerId,
              id: dto.offerId,
              version: dto.offerVersion,
              deletedAt: null,
              verifiedAt: { lte: now },
              validFrom: { lte: now },
              validTo: { gt: now },
              product: {
                serviceType: lead.serviceInterest,
                active: true,
                deletedAt: null,
              },
            },
          });
          if (!offer) throw new ConflictException();
          const snapshot = {
            offerId: offer.id,
            productId: offer.productId,
            priceVnd: offer.priceVnd,
            offerVersion: offer.version,
            status: "REGISTERED" as const,
            registeredAt: now,
            installedAt: null,
          };
          if (sale && sale.status !== "CANCELLED")
            await cancelEstimate(tx, ownerId, sale.id);
          const registered = await tx.salesResult.upsert({
            where: { ownerId_leadId: { ownerId, leadId: id } },
            create: { ...snapshot, ownerId, leadId: id },
            update: { ...snapshot, version: bump },
          });
          await estimate(tx, registered);
        } else if (stage === "INSTALLED") {
          if (!sale || sale.status !== "REGISTERED")
            throw new ConflictException();
          const installed = await tx.salesResult.update({
            where: { id: sale.id, ownerId },
            data: { status: "INSTALLED", installedAt: now, version: bump },
          });
          await estimate(tx, installed);
        } else if (stage === "AFTER_SALES") {
          if (sale?.status !== "INSTALLED") throw new ConflictException();
        } else if (sale && sale.status !== "CANCELLED") {
          await cancelEstimate(tx, ownerId, sale.id);
          await tx.salesResult.update({
            where: { id: sale.id, ownerId },
            data: { status: "CANCELLED", version: bump },
          });
        }
        if (closed.includes(stage)) await closeTasks(tx, ownerId, id);
        await tx.leadStageEvent.create({
          data: {
            ownerId,
            leadId: id,
            fromStage: lead.stage,
            toStage: stage,
            reasonCode: dto.reasonCode,
          },
        });
        return tx.lead.update({
          where: { ownerId, id },
          data: { stage, version: bump },
        });
      },
    );
  }
  @Get(":id/interactions")
  async timeline(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) leadId: string,
    @Query() q: Page,
  ) {
    const ownerId = r.actor.id;
    found(
      await this.db.client.lead.findFirst({
        where: { ownerId, id: leadId, deletedAt: null },
      }),
    );
    return this.db.client.interaction.findMany({
      ...page(q),
      where: { leadId, ownerId },
      orderBy: [{ happenedAt: "desc" }, { id: "desc" }],
    });
  }
  @Post(":id/interactions")
  log(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) leadId: string,
    @Body() dto: LogInteraction,
  ) {
    return transact(this.db, r, "INTERACTION", async (tx, ownerId) => {
      const row = check(await actionable(tx, ownerId, leadId), dto);
      if ((await usable(tx, ownerId, row.contactId)).contactMethod !== dto.kind)
        throw new ForbiddenException();
      await tx.lead.update({
        where: { ownerId, id: leadId },
        data: { version: bump },
      });
      return tx.interaction.create({
        data: { leadId, ownerId, kind: dto.kind, outcome: dto.outcome },
      });
    });
  }
}
