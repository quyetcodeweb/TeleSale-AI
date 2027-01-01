import {
  Body,
  Controller,
  Req,
  Post,
  Patch,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import {
  ApiCookieAuth,
  ApiProperty as P,
  ApiPropertyOptional as O,
  IntersectionType,
} from "@nestjs/swagger";
import {
  IsISO8601,
  IsUUID,
  IsOptional,
  IsBoolean,
  IsString,
  Matches,
  Length,
  Equals,
} from "class-validator";
import { createHash } from "node:crypto";
import { Database } from "../../db.js";
import {
  Prisma,
  type PublicationState,
  type SocialPlatform,
} from "../../generated/prisma/client.js";
import {
  bump,
  found,
  check,
  requireTrue,
  instant,
  transact,
  Version,
  Page,
  page,
  type Tx,
} from "../crm/core.js";
import type { Context } from "../security.js";
import { validLink, target } from "./profiles.js";
import { Sources, resources, safeCopy } from "./content.js";
import { period } from "../reports.js";

class Destination {
  @P() @IsUUID() accountId!: string;
  @O() @IsOptional() @IsUUID() groupId?: string;
  @O() @IsOptional() @IsISO8601({ strict: true }) plannedAt?: string;
}
class Draft extends Sources {
  @P() @IsString() @Length(8, 800) caption!: string;
}
class FirstDraft extends IntersectionType(Draft, Destination) {
  @O() @IsOptional() @IsUUID() campaignId?: string;
}
class Revise extends IntersectionType(Version, Draft) {}
class MovePublication extends IntersectionType(Destination, Version) {}
class Publish extends Destination {
  @P() @IsUUID() postVersionId!: string;
}
class Review extends Version {
  @P() @Matches(/^[a-f0-9]{64}$/) expectedVersionHash!: string;
  @P() @Matches(/^[a-f0-9]{64}$/) expectedApprovalDigest!: string;
  @P() @IsISO8601({ strict: true }) expiresAt!: string;
}
class Handoff extends Version {
  @P() @IsUUID() operationId!: string;
}
class Confirm extends Handoff {
  @P() @Equals(true) confirmed!: boolean;
  @O() @IsOptional() @IsString() @Length(1, 360) externalUrl?: string;
}
class Control {
  @P() @IsBoolean() enabled!: boolean;
}
function ensure(ok: unknown): asserts ok {
  if (!ok) throw new ConflictException();
}
function hash(value: unknown) {
  return createHash("sha256")
    .update(
      JSON.stringify(value, (_, v) =>
        v && typeof v === "object" && !Array.isArray(v)
          ? Object.fromEntries(
              Object.entries(v).sort(([a], [b]) =>
                a < b ? -1 : a > b ? 1 : 0,
              ),
            )
          : v,
      ),
    )
    .digest("hex");
}
const included = {
  account: true,
  group: true,
  postVersion: { include: { post: { include: { campaign: true } } } },
  approvals: { where: { revokedAt: null }, take: 1 },
} as const;
type Row = Prisma.PublicationGetPayload<{ include: typeof included }>;
function digest(row: Row) {
  const v = row.postVersion;
  return hash({
    id: row.id,
    versionId: v.id,
    contentHash: v.contentHash,
    media: v.mediaManifest,
    facts: v.factSnapshot,
    channel: row.account,
    group: row.group,
    plannedAt: row.plannedAt,
    mode: row.mode,
    campaign: v.post.campaign,
  });
}
function present(row: Row) {
  const a = row.approvals[0];
  const approvalDigest = digest(row);
  const stale =
    !!a && (a.approvalDigest !== approvalDigest || a.expiresAt <= new Date());
  return { ...row, approvalDigest, stale };
}
async function load(tx: Tx, ownerId: string, id: string) {
  // A transaction has one pg connection. Read sibling relations sequentially.
  const row = found(
    await tx.publication.findFirst({
      where: { ownerId, id, deletedAt: null },
      include: { postVersion: included.postVersion },
    }),
  );
  const account = found(
    await tx.socialAccount.findFirst({ where: { ownerId, id: row.accountId } }),
  );
  const group = row.groupId
    ? found(
        await tx.socialGroup.findFirst({ where: { ownerId, id: row.groupId } }),
      )
    : null;
  const approvals = await tx.approval.findMany({
    where: { ownerId, publicationId: id, revokedAt: null },
    take: 1,
  });
  return { ...row, account, group, approvals };
}
async function release(tx: Tx, ownerId: string, id: string, reason: string) {
  await tx.approval.updateMany({
    where: { ownerId, publicationId: id, revokedAt: null },
    data: { revokedAt: new Date(), revocationReason: reason },
  });
}
export async function disableManual(tx: Tx, ownerId: string) {
  await tx.manualControl.updateMany({
    where: { ownerId },
    data: { enabled: false, version: bump },
  });
  await tx.approval.updateMany({
    where: {
      ownerId,
      revokedAt: null,
      publication: { state: { not: "PUBLISHED" } },
    },
    data: { revokedAt: new Date(), revocationReason: "DISABLED" },
  });
  await tx.publication.updateMany({
    where: {
      ownerId,
      state: {
        in: [
          "APPROVED",
          "SCHEDULED",
          "NEEDS_MANUAL_ACTION",
          "PENDING_APPROVAL",
        ],
      },
    },
    data: { state: "DRAFT", version: bump },
  });
}
async function revision(
  tx: Tx,
  ownerId: string,
  postId: string,
  versionNo: number,
  platform: SocialPlatform,
  d: Draft,
) {
  const normalizedContent = d.caption.normalize("NFC").trim();
  requireTrue(normalizedContent.length >= 8 && safeCopy(normalizedContent));
  const { facts, media } = await resources(tx, ownerId, d);
  const contentHash = hash({
    postId,
    versionNo,
    platform,
    normalizedContent,
    facts,
    media,
  });
  const v = await tx.postVersion.create({
    data: {
      ownerId,
      postId,
      versionNo,
      platform,
      normalizedContent,
      factSnapshot: facts,
      mediaManifest: media,
      contentHash,
      createdByKind: "OWNER",
    },
  });
  if (d.mediaId)
    await tx.postMedia.create({
      data: {
        ownerId,
        postVersionId: v.id,
        mediaAssetId: d.mediaId,
        sortOrder: 0,
      },
    });
  return v;
}
function destination(d: Destination) {
  return {
    accountId: d.accountId,
    groupId: d.groupId ?? null,
    plannedAt: d.plannedAt ? instant(d.plannedAt) : null,
  };
}
async function validate(tx: Tx, ownerId: string, row: Row, now: Date) {
  const v = row.postVersion;
  validLink(row.account.platform, row.account.profileUrl);
  if (row.group) validLink(row.account.platform, row.group.groupUrl, "group");
  ensure(
    v.post.version === v.versionNo &&
      row.mode === "MANUAL" &&
      row.account.platform === v.platform &&
      !row.account.deletedAt &&
      !row.group?.deletedAt &&
      (!row.group || row.group.accountId === row.accountId),
  );
  const { facts, media } = await resources(tx, ownerId, {
    offerId: (v.factSnapshot as { id?: string }).id,
    mediaId: (v.mediaManifest as { id?: string }).id,
  });
  ensure(
    hash(v.factSnapshot) === hash(facts) &&
      hash(v.mediaManifest) === hash(media),
  );
  const when = row.plannedAt && row.plannedAt > now ? row.plannedAt : now;
  if (facts.validTo) ensure(new Date(facts.validTo) > when);
  const plan = v.post.campaign;
  if (plan)
    ensure(
      plan.active &&
        !plan.deletedAt &&
        plan.startAt <= when &&
        when < plan.endAt,
    );
  const day = period({}, when);
  if (row.group?.rules === "WEEKDAYS")
    ensure(
      ![0, 6].includes(new Date(day.start.getTime() + 7 * 3600000).getUTCDay()),
    );
  if (row.group?.rules === "NO_LINKS")
    ensure(!/www|[:/]/i.test(v.normalizedContent));
  const reserved = {
    ownerId,
    id: { not: row.id },
    accountId: row.accountId,
    OR: [
      {
        state: "PUBLISHED" as const,
        confirmedAt: { gte: day.start, lt: day.end },
      },
      {
        state: "NEEDS_MANUAL_ACTION" as const,
        approvals: { some: { revokedAt: null, expiresAt: { gt: now } } },
      },
    ],
  };
  ensure(
    (await tx.publication.count({ where: reserved })) <
      row.account.postingLimit,
  );
  if (row.group)
    ensure(
      (await tx.publication.count({
        where: { ...reserved, groupId: row.groupId },
      })) < row.group.postingLimit,
    );
}
@ApiCookieAuth()
@Controller()
export class Publishing {
  constructor(private db: Database) {}
  @Get("settings/manual") async status(@Req() r: Context) {
    const record = await this.db.client.manualControl.findUnique({
      where: { ownerId: r.actor.id },
    });
    return { enabled: record?.enabled ?? false };
  }
  @Post("settings/manual") toggle(@Req() r: Context, @Body() d: Control) {
    return transact(this.db, r, "MANUAL_CONTROL", async (tx, ownerId) => {
      if (d.enabled)
        await tx.manualControl.upsert({
          where: { ownerId },
          create: { ownerId, enabled: true },
          update: { enabled: true, version: bump },
        });
      else await disableManual(tx, ownerId);
      return { enabled: d.enabled };
    });
  }
  @Get("posts") posts(@Req() r: Context, @Query() q: Page) {
    return this.db.client.post.findMany({
      ...page(q),
      where: { ownerId: r.actor.id, deletedAt: null },
    });
  }
  @Get("posts/:id") async post(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return found(
      await this.db.client.post.findFirst({
        where: { id, ownerId: r.actor.id, deletedAt: null },
        include: { postVersions: { orderBy: { versionNo: "desc" } } },
      }),
    );
  }
  @Post("posts") create(@Req() r: Context, @Body() d: FirstDraft) {
    return transact(this.db, r, "DRAFT_CREATE", async (tx, ownerId) => {
      const { channel } = await target(tx, ownerId, d.accountId, d.groupId);
      if (d.campaignId)
        found(
          await tx.campaign.findFirst({
            where: { ownerId, id: d.campaignId, active: true, deletedAt: null },
          }),
        );
      const post = await tx.post.create({
        data: {
          ownerId,
          campaignId: d.campaignId,
          title: "Bài viết",
          genre: "SOCIAL",
        },
      });
      const v = await revision(tx, ownerId, post.id, 1, channel.platform, d);
      const saved = await tx.publication.create({
        data: { ownerId, ...destination(d), postVersionId: v.id },
      });
      return present(await load(tx, ownerId, saved.id));
    });
  }
  @Post("posts/:id/versions") update(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Revise,
  ) {
    return transact(this.db, r, "DRAFT_REVISE", async (tx, ownerId) => {
      const post = check(
        await tx.post.findFirst({ where: { id, ownerId, deletedAt: null } }),
        d,
      );
      const v = found(
        await tx.postVersion.findFirst({
          where: { ownerId, postId: id, versionNo: post.version },
        }),
      );
      const where = {
        ownerId,
        postVersionId: v.id,
        state: {
          notIn: ["PUBLISHED", "CANCELLED", "UNKNOWN"] as PublicationState[],
        },
      };
      ensure(await tx.publication.count({ where }));
      const next = await revision(
        tx,
        ownerId,
        id,
        post.version + 1,
        v.platform,
        d,
      );
      await tx.post.update({ where: { id, ownerId }, data: { version: bump } });
      await tx.approval.updateMany({
        where: { ownerId, revokedAt: null, publication: where },
        data: { revokedAt: new Date(), revocationReason: "EDIT" },
      });
      await tx.publication.updateMany({
        where,
        data: { state: "DRAFT", version: bump, postVersionId: next.id },
      });
      return next;
    });
  }
  @Get("publications") async list(@Req() r: Context, @Query() q: Page) {
    const list = await this.db.client.publication.findMany({
      ...page(q),
      where: { ownerId: r.actor.id, deletedAt: null },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      include: included,
    });
    return list.map(present);
  }
  @Post("publications") add(@Req() r: Context, @Body() d: Publish) {
    return transact(this.db, r, "TARGET_ADD", async (tx, ownerId) => {
      const { channel } = await target(tx, ownerId, d.accountId, d.groupId);
      const v = found(
        await tx.postVersion.findFirst({
          where: { ownerId, id: d.postVersionId },
          include: { post: true },
        }),
      );
      ensure(v.post.version === v.versionNo && v.platform === channel.platform);
      const saved = await tx.publication.create({
        data: { ownerId, ...destination(d), postVersionId: v.id },
      });
      return present(await load(tx, ownerId, saved.id));
    });
  }
  @Patch("publications/:id") move(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: MovePublication,
  ) {
    return transact(this.db, r, "TARGET_EDIT", async (tx, ownerId) => {
      const row = check(await load(tx, ownerId, id), d);
      ensure(!["CANCELLED", "PUBLISHED", "UNKNOWN"].includes(row.state));
      const { channel } = await target(tx, ownerId, d.accountId, d.groupId);
      ensure(channel.platform === row.postVersion.platform);
      await release(tx, ownerId, id, "RESCHEDULE");
      await tx.publication.update({
        where: { id, ownerId },
        data: { ...destination(d), version: bump, state: "DRAFT" },
      });
      return present(await load(tx, ownerId, id));
    });
  }
  @Get("publications/:id/attempts") attempts(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() q: Page,
  ) {
    return this.db.client.publishAttempt.findMany({
      ...page(q),
      where: { ownerId: r.actor.id, publicationId: id },
    });
  }
  @Post("publications/:id/request-approval") request(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Version,
  ) {
    return this.step(r, id, d, "request");
  }
  @Post("publications/:id/approve") approve(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Review,
  ) {
    return this.step(r, id, d, "approve");
  }
  @Post("publications/:id/revoke") revoke(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Version,
  ) {
    return this.step(r, id, d, "revoke");
  }
  @Post("publications/:id/check-handoff") verify(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Version,
  ) {
    return transact(this.db, r, "HANDOFF_CHECK", async (tx, ownerId) => {
      const row = check(await load(tx, ownerId, id), d);
      const now = new Date(),
        approval = row.approvals[0];
      ensure(
        row.state === "NEEDS_MANUAL_ACTION" &&
          approval &&
          approval.expiresAt > now &&
          approval.approvalDigest === digest(row),
      );
      if (!(await tx.manualControl.findUnique({ where: { ownerId } }))?.enabled)
        throw new ForbiddenException();
      await validate(tx, ownerId, row, now);
      return { valid: true };
    });
  }
  @Post("publications/:id/manual-handoff") handoff(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Handoff,
  ) {
    return this.step(r, id, d, "handoff");
  }
  @Post("publications/:id/confirm-manual") confirm(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Confirm,
  ) {
    return this.step(r, id, d, "confirm");
  }
  @Post("publications/:id/cancel") cancel(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Version,
  ) {
    return this.step(r, id, d, "cancel");
  }
  private step(
    r: Context,
    id: string,
    d: Version,
    action: "request" | "approve" | "revoke" | "handoff" | "confirm" | "cancel",
  ) {
    return transact(
      this.db,
      r,
      "PUBLICATION_" + action.toUpperCase(),
      async (tx, ownerId) => {
        const row = await load(tx, ownerId, id);
        const now = new Date();
        const save = async (
          state: PublicationState,
          extra: Prisma.PublicationUncheckedUpdateInput = {},
        ) => {
          const changed = await tx.publication.update({
            where: { id, ownerId },
            data: { ...extra, version: bump, state },
          });
          const approvals = await tx.approval.findMany({
            where: { ownerId, publicationId: id, revokedAt: null },
            take: 1,
          });
          return present({ ...row, ...changed, approvals });
        };
        if (d instanceof Handoff) {
          const prev = await tx.publishAttempt.findFirst({
            where: { ownerId, publicationId: id, operationId: d.operationId },
          });
          if (prev) {
            ensure(
              prev.state === action &&
                ((action === "confirm" && row.state === "PUBLISHED") ||
                  (action === "handoff" &&
                    row.state === "NEEDS_MANUAL_ACTION" &&
                    row.version === d.baseVersion + 1)),
            );
            if (action === "confirm") {
              ensure(
                d instanceof Confirm &&
                  (d.externalUrl ?? null) === row.externalUrl &&
                  row.version === d.baseVersion + 1,
              );
              return present(row);
            }
          }
          if (!prev) check(row, d);
        } else check(row, d);
        ensure(!["PUBLISHED", "CANCELLED", "UNKNOWN"].includes(row.state));
        if (action === "cancel" || action === "revoke") {
          await release(tx, ownerId, id, action);
          return save(action === "cancel" ? "CANCELLED" : "DRAFT");
        }
        if (action === "request") {
          ensure(row.state === "DRAFT");
          await validate(tx, ownerId, row, now);
          return save("PENDING_APPROVAL");
        }
        if (
          !(await tx.manualControl.findUnique({ where: { ownerId } }))?.enabled
        )
          throw new ForbiddenException();
        await validate(tx, ownerId, row, now);
        const approvalDigest = digest(row),
          versionHash = row.postVersion.contentHash;
        if (d instanceof Review) {
          ensure(
            row.state === "PENDING_APPROVAL" &&
              d.expectedVersionHash === versionHash &&
              d.expectedApprovalDigest === approvalDigest,
          );
          const expiresAt = instant(d.expiresAt);
          ensure(
            expiresAt >
              (row.plannedAt && row.plannedAt > now ? row.plannedAt : now),
          );
          await tx.approval.create({
            data: {
              ownerId,
              reviewerId: ownerId,
              publicationId: id,
              approvedAt: now,
              expiresAt,
              approvalDigest,
              versionHash,
            },
          });
          return save(
            row.plannedAt && row.plannedAt > now ? "SCHEDULED" : "APPROVED",
          );
        }
        const a = row.approvals[0];
        ensure(
          d instanceof Handoff &&
            a &&
            a.versionHash === versionHash &&
            a.approvalDigest === approvalDigest &&
            a.expiresAt > now &&
            (!row.plannedAt || row.plannedAt <= now),
        );
        if (d instanceof Confirm) {
          ensure(row.state === "NEEDS_MANUAL_ACTION");
          if (d.externalUrl)
            validLink(row.account.platform, d.externalUrl, "post");
        } else {
          if (
            row.state === "NEEDS_MANUAL_ACTION" &&
            d.baseVersion + 1 === row.version
          )
            return present(row);
          ensure(["APPROVED", "SCHEDULED"].includes(row.state));
        }
        const attemptNo =
          1 +
          (await tx.publishAttempt.count({
            where: { ownerId, publicationId: id },
          }));
        await tx.publishAttempt.create({
          data: {
            ownerId,
            publicationId: id,
            attemptNo,
            operationId: d.operationId,
            state: action,
          },
        });
        return d instanceof Confirm
          ? save("PUBLISHED", {
              confirmationSource: "OWNER",
              confirmedAt: now,
              externalUrl: d.externalUrl || null,
            })
          : save("NEEDS_MANUAL_ACTION");
      },
    );
  }
}
