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
  ConflictException,
  ForbiddenException,
  BadRequestException,
} from "@nestjs/common";
import {
  ApiCookieAuth,
  ApiProperty,
  ApiPropertyOptional,
  ApiOkResponse,
  ApiCreatedResponse,
} from "@nestjs/swagger";
import {
  IsInt,
  Min,
  IsEnum,
  IsIn,
  IsString,
  Matches,
  IsOptional,
  MaxLength,
  Equals,
} from "class-validator";
import {
  ContactChannel,
  ConsentAction,
} from "../../generated/prisma/client.js";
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
} from "./core.js";

export function fixtureNumber(raw: string) {
  const n = raw.replace(/[ .()-]/g, "").replace(/^\+84/, "0");
  if (!/^0000[0-9]{6}$/.test(n)) throw new BadRequestException();
  return n;
}
class Lookup {
  @ApiProperty({ example: "0000000001" })
  @IsString()
  @MaxLength(24)
  phone!: string;
}
class ContactFields extends Lookup {
  @ApiProperty() @Matches(/^Khách mẫu [0-9]{1,6}$/u) fixtureName!: string;
  @ApiProperty({ enum: ContactChannel })
  @IsEnum(ContactChannel)
  contactMethod!: ContactChannel;
  @ApiProperty({ enum: ["HOME", "SHOP", "OFFICE"] })
  @IsIn(["HOME", "SHOP", "OFFICE"])
  tag!: string;
}
class NewContact extends ContactFields {
  @ApiProperty() @Equals(true) consent!: boolean;
}
class EditContact extends ContactFields {
  @ApiProperty() @IsInt() @Min(1) baseVersion!: number;
}
class Consent extends Version {
  @ApiProperty({ enum: ConsentAction })
  @IsEnum(ConsentAction)
  action!: ConsentAction;
}
class Search extends Page {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(32) q?: string;
}
export class ContactView {
  @ApiProperty() id!: string;
  @ApiProperty() version!: number;
  @ApiProperty() fixtureName!: string;
  @ApiProperty() phoneLookup!: string;
  @ApiProperty({ enum: ContactChannel }) contactMethod!: ContactChannel;
  @ApiProperty() tag!: string;
  @ApiProperty() doNotContact!: boolean;
}
export const publicContact = {
  id: true,
  version: true,
  fixtureName: true,
  phoneLookup: true,
  contactMethod: true,
  tag: true,
  doNotContact: true,
} as const;
export async function usable(tx: Tx, ownerId: string, id: string) {
  const contact = found(
    await tx.contact.findFirst({
      where: { ownerId, id, deletedAt: null },
      include: { consents: { orderBy: { occurredAt: "desc" }, take: 1 } },
    }),
  );
  if (contact.doNotContact || contact.consents[0]?.action !== "GRANTED")
    throw new ForbiddenException();
  return contact;
}
async function cancelFor(tx: Tx, ownerId: string, contactId: string) {
  await tx.inboxTask.updateMany({
    where: { ownerId, status: "OPEN", lead: { contactId } },
    data: { status: "CANCELLED", version: bump },
  });
  await tx.followUp.updateMany({
    where: { ownerId, status: "OPEN", lead: { contactId } },
    data: { status: "CANCELLED", version: bump },
  });
}
@ApiCookieAuth()
@Controller("contacts")
export class ContactsController {
  constructor(private db: Database) {}
  @Get()
  @ApiOkResponse({ type: [ContactView] })
  list(@Req() r: Context, @Query() q: Search) {
    const filter = q.q?.trim();
    return this.db.client.contact.findMany({
      ...page(q),
      where: {
        ownerId: r.actor.id,
        deletedAt: null,
        ...(filter
          ? {
              OR: [
                { fixtureName: { contains: filter, mode: "insensitive" } },
                { phoneLookup: { contains: filter } },
              ],
            }
          : {}),
      },
      select: publicContact,
    });
  }
  @Get(":id")
  @ApiOkResponse({ type: ContactView })
  async get(@Req() r: Context, @Param("id", ParseUUIDPipe) id: string) {
    return found(
      await this.db.client.contact.findFirst({
        where: { id, ownerId: r.actor.id, deletedAt: null },
        select: publicContact,
      }),
    );
  }
  @Post("duplicate-check")
  @ApiCreatedResponse({ type: [ContactView] })
  duplicate(@Req() r: Context, @Body() dto: Lookup) {
    return this.db.client.contact.findMany({
      where: {
        ownerId: r.actor.id,
        deletedAt: null,
        phoneLookup: fixtureNumber(dto.phone),
      },
      select: publicContact,
    });
  }
  @Post()
  @ApiCreatedResponse({ type: ContactView })
  create(@Req() r: Context, @Body() dto: NewContact) {
    return transact(this.db, r, "CONTACT_GRANTED", async (tx, ownerId) => {
      const phoneLookup = fixtureNumber(dto.phone);
      if (await tx.contact.findFirst({ where: { ownerId, phoneLookup } }))
        throw new ConflictException();
      const row = await tx.contact.create({
        data: {
          ownerId,
          fixtureName: dto.fixtureName,
          phoneLookup,
          contactMethod: dto.contactMethod,
          tag: dto.tag,
        },
        select: publicContact,
      });
      await tx.consentEvent.create({
        data: {
          ownerId,
          contactId: row.id,
          channel: row.contactMethod,
          action: "GRANTED",
        },
      });
      return row;
    });
  }
  @Patch(":id")
  @ApiOkResponse({ type: ContactView })
  edit(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: EditContact,
  ) {
    return transact(this.db, r, "CONTACT_EDIT", async (tx, ownerId) => {
      const row = check(await usable(tx, ownerId, id), dto);
      const phoneLookup = fixtureNumber(dto.phone);
      if (
        phoneLookup !== row.phoneLookup ||
        dto.contactMethod !== row.contactMethod
      )
        throw new ConflictException();
      return tx.contact.update({
        where: { id, ownerId },
        data: { fixtureName: dto.fixtureName, tag: dto.tag, version: bump },
        select: publicContact,
      });
    });
  }
  @Get(":id/consents")
  async events(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) contactId: string,
    @Query() q: Page,
  ) {
    await this.get(r, contactId);
    return this.db.client.consentEvent.findMany({
      ...page(q),
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      where: { ownerId: r.actor.id, contactId },
      select: {
        action: true,
        purpose: true,
        channel: true,
        noticeVersion: true,
        occurredAt: true,
        id: true,
      },
    });
  }
  @Post(":id/consents")
  @ApiCreatedResponse({ type: ContactView })
  consent(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: Consent,
  ) {
    return transact(
      this.db,
      r,
      "CONSENT_" + dto.action,
      async (tx, ownerId) => {
        const row = check(
          await tx.contact.findFirst({
            where: { id, ownerId, deletedAt: null },
          }),
          dto,
        );
        const block = dto.action === "WITHDRAWN";
        if (block === row.doNotContact) throw new ConflictException();
        await tx.consentEvent.create({
          data: {
            ownerId,
            contactId: id,
            channel: row.contactMethod,
            action: dto.action,
          },
        });
        if (block) await cancelFor(tx, ownerId, id);
        return tx.contact.update({
          where: { id, ownerId },
          data: { doNotContact: block, version: bump },
          select: publicContact,
        });
      },
    );
  }
  @Delete(":id")
  remove(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: Version,
  ) {
    return transact(this.db, r, "CONTACT_ERASE", async (tx, ownerId) => {
      const row = check(
        await tx.contact.findFirst({ where: { id, ownerId, deletedAt: null } }),
        dto,
      );
      await cancelFor(tx, ownerId, id);
      if (!row.doNotContact)
        await tx.consentEvent.create({
          data: {
            ownerId,
            contactId: id,
            channel: row.contactMethod,
            action: "WITHDRAWN",
          },
        });
      const deletedAt = new Date();
      await tx.lead.updateMany({
        where: { ownerId, contactId: id, deletedAt: null },
        data: { deletedAt, version: bump },
      });
      await tx.contact.update({
        where: { id, ownerId },
        data: {
          deletedAt,
          doNotContact: true,
          fixtureName: "Đã xóa",
          phoneLookup: null,
          version: bump,
        },
      });
      return { id };
    });
  }
}
