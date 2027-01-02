import {
  Body,
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  ParseUUIDPipe,
  Req,
  Query,
} from "@nestjs/common";
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiProperty as P,
  IntersectionType,
} from "@nestjs/swagger";
import {
  IsBoolean,
  IsEnum,
  IsISO8601,
  IsIn,
  IsInt,
  IsUUID,
  Matches,
  Min,
  Max,
} from "class-validator";
import { SocialPlatform } from "../../generated/prisma/client.js";
import {
  channelStatus,
  ChannelStatus,
  manualRights as capabilities,
} from "./channel-policy.js";
import { Database } from "../../db.js";
import {
  Version,
  Page,
  check,
  found,
  page,
  transact,
  bump,
  requireTrue,
  instant,
  type Tx,
} from "../crm/core.js";
import type { Context } from "../security.js";
const roots: Record<SocialPlatform, string> = {
  FACEBOOK: "www.facebook.com",
  FACEBOOK_GROUP: "www.facebook.com",
  FACEBOOK_PAGE: "www.facebook.com",
  INSTAGRAM: "www.instagram.com",
  TIKTOK: "www.tiktok.com",
  ZALO: "zalo.me",
  ZALO_OA: "oa.zalo.me",
};
// Stored for an owner-initiated navigation only. Never fetch channel URLs.
export function validLink(
  platform: SocialPlatform,
  link: string,
  kind: "profile" | "group" | "post" = "profile",
) {
  requireTrue(/^https:\/\/[a-z.]+\/[A-Za-z0-9_@./-]*$/.test(link));
  requireTrue(URL.canParse(link));
  const url = new URL(link);
  const host = roots[platform];
  requireTrue(
    (url.hostname === host || url.hostname === host.replace(/^www\./, "")) &&
      url.href === link,
  );
  const path = url.pathname;
  if (kind === "group")
    requireTrue(
      platform === "FACEBOOK_GROUP" && /^\/groups\/[\w.-]+\/?$/.test(path),
    );
  else if (kind === "post") requireTrue(path !== "/" && !path.includes("//"));
  else requireTrue(/^\/(?:@?[\w.-]+\/?)?$/.test(path));
}
const publicName = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} ._&'()+,-]{0,79}$/u;

class Frequency {
  @P() @IsInt() @Min(1) @Max(2) postingLimit!: number;
}
class Account extends Frequency {
  @P({ enum: SocialPlatform })
  @IsEnum(SocialPlatform)
  platform!: SocialPlatform;
  @P() @Matches(publicName) nickname!: string;
  @P() @Matches(/^https:\/\/[^\s]{1,240}$/) profileUrl!: string;
  @P() @IsIn(["HOME", "SHOP", "OFFICE"]) audience!: string;
  @P() @IsIn(["FRIENDLY", "FORMAL", "BRIEF"]) tone!: string;
}
class Group extends Frequency {
  @P() @IsUUID() accountId!: string;
  @P() @Matches(publicName) groupName!: string;
  @P()
  @Matches(/^https:\/\/[^\s]{1,240}$/)
  groupUrl!: string;
  @P() @IsIn(["REVIEW", "NO_LINKS", "WEEKDAYS"]) rules!: string;
}
class Plan {
  @P() @Matches(publicName) name!: string;
  @P() @IsIn(["AWARENESS", "CONSULT", "INTRO"]) objective!: string;
  @P() @IsISO8601({ strict: true }) startAt!: string;
  @P() @IsISO8601({ strict: true }) endAt!: string;
  @P() @IsBoolean() active!: boolean;
}
class EditAccount extends IntersectionType(Account, Version) {}
class EditGroup extends IntersectionType(Group, Version) {}
class EditPlan extends IntersectionType(Plan, Version) {}
export async function account(tx: Tx, ownerId: string, id: string) {
  return found(
    await tx.socialAccount.findFirst({
      where: { ownerId, id, deletedAt: null },
    }),
  );
}
function plan(d: Plan) {
  const startAt = instant(d.startAt),
    endAt = instant(d.endAt);
  requireTrue(startAt < endAt);
  return { ...d, startAt, endAt };
}
export async function target(
  tx: Tx,
  ownerId: string,
  id: string,
  groupId?: string | null,
) {
  const channel = await account(tx, ownerId, id);
  requireTrue((channel.platform === "FACEBOOK_GROUP") === !!groupId);
  const group = groupId
    ? found(
        await tx.socialGroup.findFirst({
          where: { ownerId, id: groupId, accountId: id, deletedAt: null },
        }),
      )
    : null;
  return { channel, group };
}
@Controller()
@ApiCookieAuth()
export class Profiles {
  constructor(private db: Database) {}
  @Get("social-accounts/readiness")
  @ApiOkResponse({ type: [ChannelStatus] })
  readiness() {
    return Object.values(SocialPlatform).map(channelStatus);
  }
  @Get("social-accounts") async accounts(@Req() r: Context, @Query() q: Page) {
    const profiles = await this.db.client.socialAccount.findMany({
      ...page(q),
      where: { ownerId: r.actor.id, deletedAt: null },
    });
    return profiles.map((row) => ({ ...row, capabilities }));
  }
  @Get("social-accounts/:id/capabilities") async rights(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    await account(this.db.client, r.actor.id, id);
    return capabilities;
  }
  @Post("social-accounts") add(@Req() r: Context, @Body() d: Account) {
    validLink(d.platform, d.profileUrl);
    return transact(this.db, r, "ACCOUNT_ADD", (tx, ownerId) =>
      tx.socialAccount.create({ data: { ...d, ownerId, capabilities } }),
    );
  }
  @Patch("social-accounts/:id") edit(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: EditAccount,
  ) {
    validLink(d.platform, d.profileUrl);
    return transact(this.db, r, "ACCOUNT_EDIT", async (tx, ownerId) => {
      const current = check(await account(tx, ownerId, id), d);
      requireTrue(current.platform === d.platform);
      const { baseVersion, ...data } = d;
      return tx.socialAccount.update({
        where: { id, ownerId, version: baseVersion },
        data: { ...data, version: bump },
      });
    });
  }
  @Delete("social-accounts/:id") remove(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Version,
  ) {
    return transact(this.db, r, "ACCOUNT_REMOVE", async (tx, ownerId) => {
      check(await account(tx, ownerId, id), d);
      await tx.socialGroup.updateMany({
        where: { ownerId, accountId: id, deletedAt: null },
        data: { deletedAt: new Date(), version: bump },
      });
      return tx.socialAccount.update({
        where: { id, ownerId },
        data: { deletedAt: new Date(), version: bump },
      });
    });
  }
  @Get("social-groups") groups(@Req() r: Context, @Query() q: Page) {
    return this.db.client.socialGroup.findMany({
      ...page(q),
      where: { ownerId: r.actor.id, deletedAt: null },
    });
  }
  @Post("social-groups") group(@Req() r: Context, @Body() d: Group) {
    return this.saveGroup(r, d);
  }
  @Patch("social-groups/:id") editGroup(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: EditGroup,
  ) {
    const { baseVersion, ...data } = d;
    return this.saveGroup(r, data, id, baseVersion);
  }
  private saveGroup(r: Context, d: Group, id?: string, baseVersion = 0) {
    validLink("FACEBOOK_GROUP", d.groupUrl, "group");
    return transact(this.db, r, "GROUP_SAVE", async (tx, ownerId) => {
      requireTrue(
        (await account(tx, ownerId, d.accountId)).platform === "FACEBOOK_GROUP",
      );
      requireTrue(
        !(await tx.socialGroup.findFirst({
          where: {
            ownerId,
            groupUrl: d.groupUrl,
            deletedAt: null,
            ...(id ? { id: { not: id } } : {}),
          },
        })),
      );
      if (!id) return tx.socialGroup.create({ data: { ...d, ownerId } });
      check(
        await tx.socialGroup.findFirst({
          where: { ownerId, id, deletedAt: null },
        }),
        { baseVersion },
      );
      return tx.socialGroup.update({
        where: { ownerId, id },
        data: { ...d, version: bump },
      });
    });
  }
  @Delete("social-groups/:id") drop(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Version,
  ) {
    return transact(this.db, r, "GROUP_REMOVE", async (tx, ownerId) => {
      check(
        await tx.socialGroup.findFirst({
          where: { ownerId, id, deletedAt: null },
        }),
        d,
      );
      return tx.socialGroup.update({
        where: { ownerId, id },
        data: { deletedAt: new Date(), version: bump },
      });
    });
  }
  @Get("campaigns") campaigns(@Req() r: Context, @Query() q: Page) {
    return this.db.client.campaign.findMany({
      ...page(q),
      where: { ownerId: r.actor.id, deletedAt: null },
    });
  }
  @Post("campaigns") campaign(@Req() r: Context, @Body() d: Plan) {
    return transact(this.db, r, "CAMPAIGN_ADD", (tx, ownerId) =>
      tx.campaign.create({ data: { ...plan(d), ownerId } }),
    );
  }
  @Patch("campaigns/:id") change(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: EditPlan,
  ) {
    const { baseVersion, ...data } = d;
    return transact(this.db, r, "CAMPAIGN_EDIT", async (tx, ownerId) => {
      check(
        await tx.campaign.findFirst({
          where: { ownerId, id, deletedAt: null },
        }),
        { baseVersion },
      );
      return tx.campaign.update({
        where: { id, ownerId },
        data: { ...plan(data), version: bump },
      });
    });
  }
}
