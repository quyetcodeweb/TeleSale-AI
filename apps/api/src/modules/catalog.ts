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
} from "@nestjs/common";
import { ApiCookieAuth, ApiProperty } from "@nestjs/swagger";
import {
  IsEnum,
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsIn,
  IsBoolean,
  Matches,
  IsString,
  Length,
  IsISO8601,
  IsInt,
  Min,
  Max,
} from "class-validator";
import { KnowledgeClass, ServiceKind } from "../generated/prisma/client.js";
import { Database } from "../db.js";
import type { Context } from "./security.js";
import {
  bump,
  check,
  found,
  instant,
  Page,
  page,
  transact,
  requireTrue,
} from "./crm/core.js";
class ProductInput {
  @ApiProperty()
  @Matches(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,+&()/\-]{0,79}$/u)
  name!: string;
  @ApiProperty({ enum: ServiceKind })
  @IsEnum(ServiceKind)
  serviceType!: ServiceKind;
  @ApiProperty() @IsBoolean() active!: boolean;
}
class EditProduct extends ProductInput {
  @ApiProperty() @IsInt() @Min(1) baseVersion!: number;
}
class Verification {
  @ApiProperty() @IsBoolean() verified!: boolean;
  @ApiProperty()
  @Length(12, 360)
  @Matches(/^https:\/\/(?:www\.)?fpt\.vn\/[\p{L}\p{M}\p{N}_./%-]+$/u)
  sourceUrl!: string;
}
class OfferInput extends Verification {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  publicSafe?: boolean;
  @ApiProperty() @IsInt() @Min(0) @Max(2000000000) priceVnd!: number;
  @ApiProperty() @IsInt() @Min(0) @Max(2000000000) setupFeeVnd!: number;
  @ApiProperty() @IsISO8601({ strict: true }) validFrom!: string;
  @ApiProperty() @IsISO8601({ strict: true }) validTo!: string;
  @ApiProperty()
  @Matches(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,-]{0,79}$/u)
  regionScope!: string;
  @ApiProperty() @IsIn(["MONTHLY", "PREPAID"]) terms!: string;
}
class EditOffer extends OfferInput {
  @ApiProperty() @IsInt() @Min(1) baseVersion!: number;
}
class ImportNotes {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Length(3, 800, { each: true })
  notes!: string[];
  @ApiProperty() @IsIn(["INSTALLATION", "EQUIPMENT", "SUPPORT"]) title!: string;
}
class KnowledgeInput {
  @ApiProperty() @IsBoolean() verified!: boolean;
  @ApiProperty()
  @IsString()
  @Matches(/^(?:https:\/\/(?:www\.)?fpt\.vn\/[\p{L}\p{M}\p{N}_./%-]+)?$/u)
  @Length(0, 360)
  sourceUrl!: string;
  @ApiProperty() @IsString() @Length(3, 800) approvedExcerpt!: string;
  @ApiProperty() @IsIn(["INSTALLATION", "EQUIPMENT", "SUPPORT"]) title!: string;
  @ApiProperty({ enum: KnowledgeClass })
  @IsEnum(KnowledgeClass)
  classification!: KnowledgeClass;
  @ApiProperty() @IsISO8601({ strict: true }) validUntil!: string;
}
class EditKnowledge extends KnowledgeInput {
  @ApiProperty() @IsInt() @Min(1) baseVersion!: number;
}

function terms(d: OfferInput) {
  const validFrom = instant(d.validFrom),
    validTo = instant(d.validTo);
  requireTrue(validFrom < validTo);
  return {
    validFrom,
    validTo,
    publicSafe: d.verified && d.publicSafe === true,
    priceVnd: d.priceVnd,
    setupFeeVnd: d.setupFeeVnd,
    regionScope: d.regionScope,
    terms: d.terms,
    sourceUrl: d.sourceUrl,
    verifiedAt: d.verified ? new Date() : null,
  };
}
function article(d: KnowledgeInput) {
  const validUntil = instant(d.validUntil);
  requireTrue(
    d.approvedExcerpt.trim().length >= 3 &&
      !/[<>@]|\d{8,}/.test(d.approvedExcerpt),
  );
  if (!d.sourceUrl) requireTrue(d.classification === "INTERNAL" && !d.verified);
  if (d.classification === "PUBLIC_APPROVED")
    requireTrue(d.verified && validUntil > new Date());
  return {
    validUntil,
    title: d.title,
    approvedExcerpt: d.approvedExcerpt.trim(),
    classification: d.classification,
    sourceUrl: d.sourceUrl,
    verifiedAt: d.verified ? new Date() : null,
  };
}
@ApiCookieAuth()
@Controller()
export class CatalogController {
  constructor(private db: Database) {}
  @Get("products")
  list(@Req() r: Context, @Query() q: Page) {
    return this.db.client.product.findMany({
      ...page(q),
      where: { ownerId: r.actor.id, deletedAt: null },
      include: {
        offers: { where: { deletedAt: null }, orderBy: { createdAt: "desc" } },
      },
    });
  }
  @Post("products")
  add(@Req() r: Context, @Body() dto: ProductInput) {
    return transact(this.db, r, "PRODUCT_ADD", (tx, ownerId) =>
      tx.product.create({
        data: { ...dto, ownerId, description: "" },
      }),
    );
  }
  @Patch("products/:id")
  edit(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: EditProduct,
  ) {
    return transact(this.db, r, "PRODUCT_EDIT", async (tx, ownerId) => {
      const p = check(
        await tx.product.findFirst({ where: { ownerId, id, deletedAt: null } }),
        dto,
      );
      requireTrue(p.serviceType === dto.serviceType);
      if (p.name !== dto.name)
        await tx.offer.updateMany({
          where: { ownerId, productId: id, deletedAt: null },
          data: { verifiedAt: null, publicSafe: false, version: bump },
        });
      return tx.product.update({
        where: { id, ownerId },
        data: { name: dto.name, active: dto.active, version: bump },
      });
    });
  }
  @Get("products/:id/offers")
  async offers(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) productId: string,
    @Query() q: Page,
  ) {
    const ownerId = r.actor.id;
    found(
      await this.db.client.product.findFirst({
        where: { id: productId, ownerId, deletedAt: null },
      }),
    );
    return this.db.client.offer.findMany({
      ...page(q),
      where: { ownerId, productId, deletedAt: null },
    });
  }
  @Post("products/:id/offers")
  addOffer(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) productId: string,
    @Body() dto: OfferInput,
  ) {
    return transact(this.db, r, "OFFER_ADD", async (tx, ownerId) => {
      found(
        await tx.product.findFirst({
          where: { id: productId, ownerId, deletedAt: null },
        }),
      );
      return tx.offer.create({ data: { ownerId, productId, ...terms(dto) } });
    });
  }
  @Patch("offers/:id")
  changeOffer(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: EditOffer,
  ) {
    return transact(this.db, r, "OFFER_EDIT", async (tx, ownerId) => {
      check(
        await tx.offer.findFirst({ where: { ownerId, id, deletedAt: null } }),
        dto,
      );
      return tx.offer.update({
        where: { id, ownerId },
        data: { ...terms(dto), version: bump },
      });
    });
  }
  @Get("knowledge")
  articles(@Req() r: Context, @Query() q: Page) {
    return this.db.client.knowledgeItem.findMany({
      ...page(q),
      where: { ownerId: r.actor.id, deletedAt: null },
    });
  }
  @Post("knowledge/import")
  importNotes(@Req() r: Context, @Body() dto: ImportNotes) {
    const notes = Array.from(new Set(dto.notes.map((t) => t.trim())));
    const until = new Date(Date.now() + 30 * 86400000).toISOString();
    const items = notes.map((approvedExcerpt) =>
      article({
        approvedExcerpt,
        title: dto.title,
        classification: "INTERNAL",
        sourceUrl: "",
        verified: false,
        validUntil: until,
      }),
    );
    return transact(this.db, r, "KNOWLEDGE_IMPORT", async (tx, ownerId) => {
      const existing = await tx.knowledgeItem.findMany({
        where: {
          ownerId,
          deletedAt: null,
          title: dto.title,
          classification: "INTERNAL",
          approvedExcerpt: { in: notes },
        },
        select: { approvedExcerpt: true },
      });
      const seen = new Set(existing.map((item) => item.approvedExcerpt));
      const data = items
        .filter((item) => !seen.has(item.approvedExcerpt))
        .map((item) => ({ ...item, ownerId }));
      if (data.length) await tx.knowledgeItem.createMany({ data });
      return { added: data.length, skipped: dto.notes.length - data.length };
    });
  }
  @Post("knowledge")
  addArticle(@Req() r: Context, @Body() dto: KnowledgeInput) {
    return transact(this.db, r, "KNOWLEDGE_ADD", (tx, ownerId) =>
      tx.knowledgeItem.create({ data: { ownerId, ...article(dto) } }),
    );
  }
  @Patch("knowledge/:id")
  editArticle(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: EditKnowledge,
  ) {
    return transact(this.db, r, "KNOWLEDGE_EDIT", async (tx, ownerId) => {
      check(
        await tx.knowledgeItem.findFirst({
          where: { ownerId, id, deletedAt: null },
        }),
        dto,
      );
      return tx.knowledgeItem.update({
        where: { id, ownerId },
        data: { ...article(dto), version: bump },
      });
    });
  }
}
