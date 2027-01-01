import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  StreamableFile,
} from "@nestjs/common";
import {
  ApiCookieAuth,
  ApiProperty as P,
  ApiPropertyOptional as Optional,
  ApiOkResponse,
} from "@nestjs/swagger";
import {
  Equals,
  IsBoolean,
  IsEnum,
  IsIn,
  IsUUID,
  Matches,
  ValidateIf,
} from "class-validator";
import { randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { ServiceKind, TrackingChannel } from "../generated/prisma/client.js";
import { Database } from "../db.js";
import { runtime } from "../config.js";
import { Public, type Context } from "./security.js";
import { check, found, transact, Version, bump, type Tx } from "./crm/core.js";
import { usable } from "./crm/contacts.js";

const notice = "LOCAL-SELF-v1";
function local() {
  const cfg = runtime();
  if (
    "RENDER" in cfg ||
    cfg.WIFI_PREVIEW === "true" ||
    !(
      process.env.LOCAL_CAPTURE_TRIAL === "true" ||
      new URL(cfg.DATABASE_URL).pathname === "/ts_test"
    )
  )
    throw new NotFoundException();
  return cfg.APP_ORIGIN;
}
const target = (code: string) => local() + "/tu-van?src=" + code;
const regions = ["NORTH", "CENTRAL", "SOUTH"];
class Source {
  @P() @Matches(/^[A-Za-z0-9_-]{24}$/) src!: string;
}
class Submit extends Source {
  @P() @IsUUID("4") requestKey!: string;
  @P() @Matches(/^Khách mẫu [0-9]{1,6}$/u) name!: string;
  @P() @Matches(/^0000[0-9]{6}$/) phone!: string;
  @P({ enum: ServiceKind }) @IsEnum(ServiceKind) service!: ServiceKind;
  @P({ enum: regions }) @IsIn(regions) region!: string;
  @P() @Equals(true) consent!: boolean;
  @P() @Equals(notice) noticeVersion!: string;
  @P() @Equals("") website!: string;
}
class CampaignInput {
  @Optional()
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  campaignId?: string;
}
class LinkInput extends CampaignInput {
  @P({ enum: ["LANDING", "FIELD", "SOCIAL"] })
  @IsIn(["LANDING", "FIELD", "SOCIAL"])
  channel!: "LANDING" | "FIELD" | "SOCIAL";
}
class ReferralInput extends CampaignInput {
  @P() @Matches(/^GT-[A-Z0-9]{1,12}$/) label!: string;
}
class Toggle extends Version {
  @P() @IsBoolean() active!: boolean;
}
class Review extends Version {
  @P({ enum: ["ACCEPT", "REJECT", "LINK"] })
  @IsIn(["ACCEPT", "REJECT", "LINK"])
  decision!: "ACCEPT" | "REJECT" | "LINK";
  @Optional()
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  contactId?: string;
}
async function resolveLink(tx: Tx, code: string) {
  const now = new Date();
  return found(
    await tx.trackingLink.findFirst({
      where: {
        publicCode: code,
        active: true,
        owner: { status: "ACTIVE" },
        OR: [
          { campaignId: null },
          {
            campaign: {
              deletedAt: null,
              active: true,
              startAt: { lte: now },
              endAt: { gt: now },
            },
          },
        ],
      },
      select: { ownerId: true, id: true },
    }),
  );
}

@Controller("public")
export class LandingController {
  constructor(private db: Database) {}
  @Get("landing")
  @Public()
  async landing(@Query() q: Source) {
    local();
    const { ownerId } = await resolveLink(this.db.client, q.src);
    const now = new Date();
    const products = await this.db.client.product.findMany({
      where: {
        ownerId,
        active: true,
        deletedAt: null,
        offers: {
          some: {
            deletedAt: null,
            publicSafe: true,
            verifiedAt: { not: null, lte: now },
            validFrom: { lte: now },
            validTo: { gt: now },
          },
        },
      },
      select: { serviceType: true },
      distinct: ["serviceType"],
    });
    return {
      noticeVersion: notice,
      services: products.map((p) => p.serviceType),
      trial: true,
    };
  }
  @Post("leads")
  @Public()
  async submit(@Body() dto: Submit) {
    local();
    return this.db.client.$transaction(async (tx) => {
      const owner = await resolveLink(tx, dto.src);
      const ownerId = owner.ownerId;
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${ownerId}))`;
      const link = await resolveLink(tx, dto.src);
      const existing = await tx.publicSubmission.findUnique({
        where: { requestKey: dto.requestKey },
      });
      if (existing) {
        if (existing.trackingLinkId !== link.id) throw new ConflictException();
        return { received: true };
      }
      const now = new Date();
      if (
        !(await tx.product.findFirst({
          where: {
            ownerId,
            serviceType: dto.service,
            active: true,
            deletedAt: null,
            offers: {
              some: {
                deletedAt: null,
                publicSafe: true,
                verifiedAt: { not: null, lte: now },
                validFrom: { lte: now },
                validTo: { gt: now },
              },
            },
          },
        }))
      )
        throw new ConflictException();
      await tx.publicSubmission.create({
        data: {
          ownerId,
          trackingLinkId: link.id,
          requestKey: dto.requestKey,
          fixturePhone: dto.phone,
          fixtureName: dto.name,
          region: dto.region,
          service: dto.service,
          noticeVersion: notice,
        },
      });
      return { received: true };
    });
  }
}

@Controller()
@ApiCookieAuth()
export class CaptureController {
  constructor(private db: Database) {}
  private create(
    r: Context,
    channel: TrackingChannel,
    campaignId?: string,
    label?: string,
  ) {
    local();
    return transact(this.db, r, "LINK_CREATE", async (tx, ownerId) => {
      if (campaignId)
        found(
          await tx.campaign.findFirst({
            where: { id: campaignId, ownerId, deletedAt: null, active: true },
          }),
        );
      const link = await tx.trackingLink.create({
        data: {
          ownerId,
          channel,
          campaignId,
          publicCode: randomBytes(18).toString("base64url"),
        },
      });
      const referral = label
        ? await tx.referralLink.create({
            data: { ownerId, label, trackingLinkId: link.id },
          })
        : undefined;
      return {
        id: link.id,
        url: target(link.publicCode),
        referralId: referral?.id,
      };
    });
  }
  @Post("tracking-links") add(@Req() r: Context, @Body() d: LinkInput) {
    return this.create(r, d.channel, d.campaignId);
  }
  @Post("referral-links") refer(@Req() r: Context, @Body() d: ReferralInput) {
    return this.create(r, "REFERRAL", d.campaignId, d.label);
  }
  @Get("referral-links") async referrals(@Req() r: Context) {
    local();
    return this.db.client.referralLink.findMany({
      where: { ownerId: r.actor.id },
      orderBy: { createdAt: "desc" },
    });
  }
  @Get("referral-links/:id") async referral(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    local();
    const row = found(
      await this.db.client.referralLink.findFirst({
        where: { ownerId: r.actor.id, id },
        include: { trackingLink: true },
      }),
    );
    return {
      id,
      label: row.label,
      url: target(row.trackingLink.publicCode),
      active: row.trackingLink.active,
    };
  }
  @Get("tracking-links") async links(@Req() r: Context) {
    local();
    const rows = await this.db.client.trackingLink.findMany({
      where: { ownerId: r.actor.id },
      orderBy: { createdAt: "desc" },
      include: {
        campaign: {
          select: {
            name: true,
            startAt: true,
            endAt: true,
            active: true,
            deletedAt: true,
          },
        },
        referral: { select: { label: true } },
        _count: { select: { submissions: true, leads: true } },
      },
    });
    return rows.map(({ publicCode, ownerId: _ownerId, ...row }) => ({
      ...row,
      url: target(publicCode),
    }));
  }
  @Patch("tracking-links/:id") toggle(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Toggle,
  ) {
    local();
    return transact(this.db, r, "LINK_TOGGLE", async (tx, ownerId) => {
      check(await tx.trackingLink.findFirst({ where: { ownerId, id } }), d);
      return tx.trackingLink.update({
        where: { ownerId, id },
        data: { active: d.active, version: bump },
        select: { active: true, version: true },
      });
    });
  }
  @Get("tracking-links/:id/qr")
  @ApiOkResponse({
    content: { "image/png": { schema: { type: "string", format: "binary" } } },
  })
  async qr(@Req() r: Context, @Param("id", ParseUUIDPipe) id: string) {
    local();
    const link = found(
      await this.db.client.trackingLink.findFirst({
        where: { ownerId: r.actor.id, id, active: true },
      }),
    );
    const bytes = await QRCode.toBuffer(target(link.publicCode), {
      width: 384,
      margin: 4,
      errorCorrectionLevel: "M",
    });
    return new StreamableFile(bytes, { type: "image/png" });
  }
  @Get("submissions") async pending(@Req() r: Context) {
    local();
    const ownerId = r.actor.id;
    const rows = await this.db.client.publicSubmission.findMany({
      where: { ownerId, status: "PENDING" },
      orderBy: { createdAt: "asc" },
      include: {
        trackingLink: {
          select: {
            channel: true,
            campaign: { select: { name: true } },
            referral: { select: { label: true } },
          },
        },
      },
    });
    const contacts = await this.db.client.contact.findMany({
      where: {
        ownerId,
        deletedAt: null,
        phoneLookup: {
          in: rows.flatMap((p) => (p.fixturePhone ? [p.fixturePhone] : [])),
        },
      },
      select: {
        id: true,
        phoneLookup: true,
        doNotContact: true,
        contactMethod: true,
        fixtureName: true,
      },
    });
    const index = new Map(contacts.map((p) => [p.phoneLookup, p]));
    return rows.map((p) => ({
      id: p.id,
      version: p.version,
      name: p.fixtureName,
      phone: p.fixturePhone,
      service: p.service,
      region: p.region,
      link: p.trackingLink,
      duplicate: index.get(p.fixturePhone),
      createdAt: p.createdAt,
    }));
  }
  @Patch("submissions/:id") async review(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Review,
  ) {
    local();
    return transact(
      this.db,
      r,
      "SUBMISSION_" + d.decision,
      async (tx, ownerId) => {
        const row = check(
          await tx.publicSubmission.findFirst({
            where: { ownerId, id, status: "PENDING" },
            include: { trackingLink: true },
          }),
          d,
        );
        const finish = (contactId?: string, leadId?: string) =>
          tx.publicSubmission.update({
            where: { ownerId, id },
            data: {
              status: leadId ? "ACCEPTED" : "REJECTED",
              contactId,
              leadId,
              fixturePhone: null,
              fixtureName: null,
              version: bump,
            },
            select: { status: true, leadId: true },
          });
        if (d.decision === "REJECT") return finish();
        if (!row.fixturePhone || !row.fixtureName)
          throw new ConflictException();
        const prior = await tx.contact.findFirst({
          where: { ownerId, deletedAt: null, phoneLookup: row.fixturePhone },
        });
        let contactId: string;
        if (prior) {
          if (d.decision !== "LINK" || d.contactId !== prior.id)
            throw new ConflictException();
          const existing = await usable(tx, ownerId, prior.id);
          if (existing.contactMethod !== "CALL") throw new ForbiddenException();
          contactId = prior.id;
        } else {
          if (d.decision !== "ACCEPT" || d.contactId)
            throw new ConflictException();
          const person = await tx.contact.create({
            data: {
              ownerId,
              phoneLookup: row.fixturePhone,
              fixtureName: row.fixtureName,
              contactMethod: "CALL",
              tag: "HOME",
            },
          });
          contactId = person.id;
          await tx.consentEvent.create({
            data: {
              ownerId,
              contactId,
              action: "GRANTED",
              channel: "CALL",
              noticeVersion: row.noticeVersion,
              occurredAt: row.createdAt,
            },
          });
        }
        const lead = await tx.lead.create({
          data: {
            ownerId,
            contactId,
            trackingLinkId: row.trackingLinkId,
            sourceType: row.trackingLink.channel,
            serviceInterest: row.service,
            requested: true,
            urgent: false,
          },
        });
        await tx.leadStageEvent.create({
          data: {
            ownerId,
            leadId: lead.id,
            toStage: "NEW",
            reasonCode: "CREATED",
          },
        });
        return finish(contactId, lead.id);
      },
    );
  }
}
