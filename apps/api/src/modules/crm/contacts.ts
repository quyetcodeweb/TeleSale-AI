import {
  Controller,
  StreamableFile,
  HttpCode,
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
  IsBoolean,
  IsObject,
  Min,
  IsEnum,
  IsIn,
  IsString,
  ValidateIf,
  IsOptional,
  MaxLength,
  Equals,
} from "class-validator";
import {
  ContactChannel,
  Prisma,
  ConsentAction,
} from "../../generated/prisma/client.js";
import { randomUUID } from "node:crypto";
import { mobileVN, contactName, erase, cancelFor } from "./privacy.js";
import { Database } from "../../db.js";
import {
  locationSchema,
  surveySchema,
  type Survey,
  type CustomerLocation,
} from "./contact-vault.js";
import { buildWorkbook, workbookType } from "./workbook.js";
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
class ConfirmExport {
  @ApiProperty() @Equals(true) confirmed!: boolean;
}
class ContactFields extends Lookup {
  @ApiPropertyOptional({
    description: "Private record keeping. Does not grant contact permission.",
  })
  @ValidateIf((_, v) => v !== undefined)
  @IsBoolean()
  personalRecord?: boolean;
  @ApiPropertyOptional({
    type: Object,
    nullable: true,
    description:
      "Current provider, services, potential, result and planned visit date (YYYY-MM-DD, Vietnam). Null clears the survey.",
  })
  @IsOptional()
  @IsObject()
  survey?: Survey | null;
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @IsBoolean()
  surveyConsent?: boolean;
  @ApiPropertyOptional({
    type: Object,
    nullable: true,
    description:
      "Address and/or point with lat and lng. Null removes the saved location.",
  })
  @IsOptional()
  @IsObject()
  location?: CustomerLocation | null;
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @IsBoolean()
  locationConsent?: boolean;
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @IsBoolean()
  exportAllowed?: boolean;
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @IsString()
  @MaxLength(128)
  name?: string;
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @IsString()
  @MaxLength(24)
  fixtureName?: string;
  @ApiProperty({ enum: ContactChannel })
  @IsEnum(ContactChannel)
  contactMethod!: ContactChannel;
  @ApiProperty({ enum: ["HOME", "SHOP", "OFFICE"] })
  @IsIn(["HOME", "SHOP", "OFFICE"])
  tag!: string;
}
class NewContact extends ContactFields {
  @ApiProperty() @IsBoolean() consent!: boolean;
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
class Pin {
  @ApiPropertyOptional() visitOn?: string;
  @ApiPropertyOptional() potential?: string;
  @ApiPropertyOptional() result?: string;
  @ApiProperty() id!: string;
  @ApiProperty() label!: string;
  @ApiProperty() lat!: number;
  @ApiProperty() lng!: number;
}
export class ContactView {
  @ApiPropertyOptional() personalOnly?: boolean;
  @ApiPropertyOptional({ type: Object }) survey?: Survey;
  @ApiPropertyOptional({ type: Object }) location?: CustomerLocation;
  @ApiPropertyOptional() exportAllowed?: boolean;
  @ApiProperty() id!: string;
  @ApiProperty() version!: number;
  @ApiProperty() fixtureName!: string;
  @ApiProperty({ type: String, nullable: true }) phoneLookup!: string | null;
  @ApiPropertyOptional() name?: string;
  @ApiPropertyOptional() phone?: string;
  @ApiPropertyOptional() retireAt?: string;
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
  if (
    (contact.retireAt && contact.retireAt <= new Date()) ||
    contact.doNotContact ||
    contact.consents[0]?.action !== "GRANTED"
  )
    throw new ForbiddenException();
  return contact;
}
const privateSelect = {
  _count: { select: { consents: true } },
  ...publicContact,
  identityBox: true,
  retireAt: true,
} as const;
function view(r: Context, row: ContactViewBase, detail = false): ContactView {
  const { identityBox, retireAt, _count, ...base } = row;
  const personalOnly = row.doNotContact && _count.consents === 0;
  if (!retireAt && !identityBox && !r.crm) return base;
  if (!r.crm || !identityBox || (retireAt && retireAt <= new Date()))
    throw new ForbiddenException();
  const { name, phone, location, exportAllowed, survey } = r.crm.vault.decrypt(
    { ownerId: r.actor.id, contactId: row.id },
    identityBox,
  );
  return {
    ...base,
    personalOnly,
    ...((!row.doNotContact || personalOnly) && detail
      ? { location, survey, exportAllowed: exportAllowed === true }
      : {}),
    name,
    phone:
      detail && (!row.doNotContact || personalOnly)
        ? phone
        : "•••• " + phone.slice(-4),
    ...(retireAt ? { retireAt: retireAt.toISOString() } : {}),
  };
}
type ContactViewBase = Omit<ContactView, "retireAt"> & {
  _count: { consents: number };
  identityBox: unknown;
  retireAt: Date | null;
};
function mode(r: Context) {
  return r.crm
    ? {
        identityBox: { not: Prisma.DbNull },
        OR: [{ retireAt: null }, { retireAt: { gt: new Date() } }],
      }
    : { identityBox: { equals: Prisma.DbNull } };
}
function numberFilter(r: Context, phone: string) {
  return r.crm
    ? {
        identityBox: {
          path: ["lookup"],
          equals: r.crm.vault.lookup(r.actor.id, mobileVN(phone)),
        },
      }
    : { phoneLookup: fixtureNumber(phone) };
}
function prepare(
  r: Context,
  dto: ContactFields,
  id: string,
  existing?: unknown,
) {
  if (r.crm) {
    if (!dto.name || dto.fixtureName !== undefined)
      throw new BadRequestException();
    const scope = { ownerId: r.actor.id, contactId: id };
    const prev = existing ? r.crm.vault.decrypt(scope, existing) : undefined;
    const parsed = surveySchema.safeParse(dto.survey);
    if (
      dto.survey != null &&
      (!parsed.success || (!dto.surveyConsent && !dto.personalRecord))
    )
      throw new BadRequestException();
    const survey = dto.survey === undefined ? prev?.survey : parsed.data;
    const result = locationSchema.safeParse(dto.location);
    if (
      dto.location != null &&
      (!result.success || (!dto.locationConsent && !dto.personalRecord))
    )
      throw new BadRequestException();
    const location = dto.location === undefined ? prev?.location : result.data;
    const locationConsentAt = location
      ? dto.location === undefined
        ? prev?.locationConsentAt
        : dto.locationConsent
          ? new Date().toISOString()
          : undefined
      : undefined;
    return {
      fixtureName: "CRM-" + id.slice(0, 8),
      phoneLookup: null,
      identityBox: r.crm.vault.encrypt(
        { ownerId: r.actor.id, contactId: id },
        {
          name: contactName(dto.name),
          phone: mobileVN(dto.phone),
          location,
          locationConsentAt,
          survey,
          surveyConsentAt: survey
            ? dto.survey === undefined
              ? prev?.surveyConsentAt
              : dto.surveyConsent
                ? new Date().toISOString()
                : undefined
            : undefined,
          exportAllowed: dto.exportAllowed ?? prev?.exportAllowed ?? false,
        },
      ),
    };
  }
  if (
    dto.personalRecord !== undefined ||
    dto.survey !== undefined ||
    dto.surveyConsent !== undefined ||
    dto.location !== undefined ||
    dto.exportAllowed !== undefined ||
    dto.locationConsent !== undefined ||
    dto.name !== undefined ||
    !dto.fixtureName ||
    !/^Khách mẫu [0-9]{1,6}$/u.test(dto.fixtureName)
  )
    throw new BadRequestException();
  return {
    fixtureName: dto.fixtureName,
    phoneLookup: fixtureNumber(dto.phone),
  };
}
@ApiCookieAuth()
@Controller("contacts")
export class ContactsController {
  constructor(private db: Database) {}
  @Get()
  @ApiOkResponse({ type: [ContactView] })
  async list(@Req() r: Context, @Query() q: Search) {
    if (r.crm && q.q !== undefined) throw new BadRequestException();
    const filter = q.q?.trim();
    const rows = await this.db.client.contact.findMany({
      ...page(q),
      where: {
        ownerId: r.actor.id,
        deletedAt: null,
        ...mode(r),
        ...(filter
          ? {
              OR: [
                { fixtureName: { contains: filter, mode: "insensitive" } },
                { phoneLookup: { contains: filter } },
              ],
            }
          : {}),
      },
      select: privateSelect,
    });
    return rows.map((row) => view(r, row));
  }
  @Get("pins")
  @ApiOkResponse({ type: [Pin] })
  async pins(@Req() r: Context) {
    const access = r.crm;
    if (!access) throw new ForbiddenException();
    const ownerId = r.actor.id;
    const rows = await this.db.client.contact.findMany({
      where: {
        ownerId,
        deletedAt: null,
        ...mode(r),
        AND: { OR: [{ doNotContact: false }, { consents: { none: {} } }] },
      },
      select: { id: true, identityBox: true },
    });
    return rows.flatMap((row) => {
      const { name, location, survey } = access.vault.decrypt(
        { ownerId, contactId: row.id },
        row.identityBox,
      );
      const point = location?.point;
      return point
        ? [
            {
              id: row.id,
              label: name,
              ...point,
              visitOn: survey?.visitOn,
              potential: survey?.potential,
              result: survey?.result,
            },
          ]
        : [];
    });
  }
  @Post("export")
  @HttpCode(200)
  @ApiOkResponse({
    content: {
      [workbookType]: { schema: { type: "string", format: "binary" } },
    },
  })
  async export(@Req() r: Context, @Body() _confirmation: ConfirmExport) {
    const access = r.crm;
    if (!access || !_confirmation.confirmed) throw new ForbiddenException();
    const buffer = await transact(
      this.db,
      r,
      "CONTACT_EXPORT",
      async (tx, ownerId) => {
        const rows = await tx.contact.findMany({
          where: { ownerId, deletedAt: null, doNotContact: false, ...mode(r) },
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            fixtureName: true,
            identityBox: true,
            tag: true,
            contactMethod: true,
            leads: {
              where: { deletedAt: null, ownerId },
              orderBy: { createdAt: "desc" },
              select: {
                serviceInterest: true,
                stage: true,
                sourceType: true,
                followUps: {
                  where: { ownerId, deletedAt: null, status: "OPEN" },
                  orderBy: { dueAt: "asc" },
                  select: { dueAt: true },
                },
              },
            },
          },
        });
        const records = rows.flatMap(({ identityBox, ...row }) => {
          const person = access.vault.decrypt(
            { ownerId, contactId: row.id },
            identityBox,
          );
          return person.exportAllowed ? [{ ...row, ...person }] : [];
        });
        if (!records.length) throw new ConflictException();
        return buildWorkbook(records);
      },
    );
    return new StreamableFile(buffer, {
      type: workbookType,
      disposition: 'attachment; filename="khach-hang.xlsx"',
    });
  }
  @Get(":id")
  @ApiOkResponse({ type: ContactView })
  async get(@Req() r: Context, @Param("id", ParseUUIDPipe) id: string) {
    return view(
      r,
      found(
        await this.db.client.contact.findFirst({
          where: { id, ownerId: r.actor.id, deletedAt: null, ...mode(r) },
          select: privateSelect,
        }),
      ),
      true,
    );
  }
  @Post("duplicate-check")
  @ApiCreatedResponse({ type: [ContactView] })
  async duplicate(@Req() r: Context, @Body() dto: Lookup) {
    const rows = await this.db.client.contact.findMany({
      where: {
        ownerId: r.actor.id,
        deletedAt: null,
        ...mode(r),
        ...numberFilter(r, dto.phone),
      },
      select: privateSelect,
    });
    return rows.map((row) => view(r, row));
  }
  @Post()
  @ApiCreatedResponse({ type: ContactView })
  create(@Req() r: Context, @Body() dto: NewContact) {
    if (!dto.consent && (!r.crm || !dto.personalRecord || dto.exportAllowed))
      throw new BadRequestException();
    return transact(
      this.db,
      r,
      dto.consent ? "CONTACT_GRANTED" : "CONTACT_SAVED",
      async (tx, ownerId) => {
        const id = randomUUID();
        const fields = prepare(r, dto, id);
        if (
          await tx.contact.findFirst({
            where: { ownerId, deletedAt: null, ...numberFilter(r, dto.phone) },
          })
        )
          throw new ConflictException();
        const row = await tx.contact.create({
          data: {
            ownerId,
            id,
            ...fields,
            doNotContact: !dto.consent,
            ...(r.crm?.days
              ? { retireAt: new Date(Date.now() + r.crm.days * 86400000) }
              : {}),
            contactMethod: dto.contactMethod,
            tag: dto.tag,
          },
          select: privateSelect,
        });
        if (dto.consent)
          await tx.consentEvent.create({
            data: {
              ownerId,
              contactId: row.id,
              channel: row.contactMethod,
              action: "GRANTED",
              ...(r.crm ? { noticeVersion: "CRM-v1" } : {}),
            },
          });
        return view(r, row);
      },
    );
  }
  @Patch(":id")
  @ApiOkResponse({ type: ContactView })
  edit(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: EditContact,
  ) {
    return transact(this.db, r, "CONTACT_EDIT", async (tx, ownerId) => {
      const row = check(
        await tx.contact.findFirst({
          where: { ownerId, id, deletedAt: null, ...mode(r) },
          select: privateSelect,
        }),
        dto,
      );
      if (row.doNotContact) {
        if (
          !r.crm ||
          !dto.personalRecord ||
          row._count.consents !== 0 ||
          dto.exportAllowed
        )
          throw new ForbiddenException();
      } else await usable(tx, ownerId, id);
      const fields = prepare(r, dto, id, row.identityBox);
      if (
        dto.contactMethod !== row.contactMethod ||
        !!r.crm !== !!row.identityBox
      )
        throw new ConflictException();
      if (r.crm) {
        if (view(r, row, true).phone !== mobileVN(dto.phone))
          throw new ConflictException();
      } else if (fields.phoneLookup !== row.phoneLookup)
        throw new ConflictException();
      return view(
        r,
        await tx.contact.update({
          where: { id, ownerId },
          data: { ...fields, tag: dto.tag, version: bump },
          select: privateSelect,
        }),
      );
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
            where: { id, ownerId, deletedAt: null, ...mode(r) },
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
            ...(r.crm ? { noticeVersion: "CRM-v1" } : {}),
          },
        });
        if (block) await cancelFor(tx, ownerId, id);
        let identityBox;
        if (block && r.crm) {
          const scope = { ownerId, contactId: id };
          const { name, phone } = r.crm.vault.decrypt(scope, row.identityBox);
          identityBox = r.crm.vault.encrypt(scope, { name, phone });
        }
        return view(
          r,
          await tx.contact.update({
            where: { id, ownerId },
            data: { doNotContact: block, version: bump, identityBox },
            select: privateSelect,
          }),
        );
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
        await tx.contact.findFirst({
          where: { id, ownerId, deletedAt: null, ...mode(r) },
        }),
        dto,
      );
      await erase(tx, ownerId, row);
      return { id };
    });
  }
}
