import {
  Controller,
  Body,
  Param,
  ParseUUIDPipe,
  Req,
  Query,
  Get,
  Post,
  Delete,
  UseInterceptors,
  UploadedFile,
  ServiceUnavailableException,
  BadRequestException,
  StreamableFile,
  Injectable,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  ApiCookieAuth,
  ApiProperty as P,
  ApiConsumes,
  ApiBody,
} from "@nestjs/swagger";
import { IsIn, IsInt, Min, Matches } from "class-validator";
import { Type } from "class-transformer";
import sharp from "sharp";
import { randomBytes, createHash, createHmac, randomUUID } from "node:crypto";
import { Database } from "../../db.js";
import type { Context } from "../security.js";
import {
  Page,
  page,
  check,
  found,
  bump,
  Version,
  requireTrue,
  transact,
} from "../crm/core.js";

const max = 1048576;
const bucket = "tsai-pilot-media";
const secret = randomBytes(32);
const sign = (owner: string, id: string, expiry: number) =>
  createHmac("sha256", secret)
    .update([owner, id, expiry].join("/"))
    .digest("hex");
const view = {
  id: true,
  version: true,
  bytes: true,
  mime: true,
  tag: true,
  classification: true,
  sha256: true,
  usageRights: true,
};
class Metadata {
  @P() @IsIn(["INTERNET", "TV", "CAMERA"]) tag!: string;
  @P() @IsIn(["PRIVATE", "AI_PUBLIC_OK"]) classification!: string;
  @P() @IsIn(["true"]) usageRights!: string;
}
class Ticket {
  @P() @Type(() => Number) @IsInt() @Min(1) expires!: number;
  @P() @Matches(/^[0-9a-f]{64}$/) signature!: string;
}
type File = { buffer: Buffer; mimetype: string };
export async function cleanImage(file: File) {
  requireTrue(!!file?.buffer?.length && file.buffer.length <= max);
  try {
    const b = file.buffer;
    const kind =
      b[0] === 255 && b[1] === 216
        ? "jpeg"
        : b[0] === 137 && b.subarray(1, 4).toString() === "PNG"
          ? "png"
          : b.subarray(0, 4).toString() === "RIFF" &&
              b.subarray(8, 12).toString() === "WEBP"
            ? "webp"
            : null;
    requireTrue(!!kind && file.mimetype === "image/" + kind);
    const img = sharp(b, { limitInputPixels: 12000000, failOn: "warning" });
    const meta = await img.metadata();
    requireTrue(meta.format === kind && (meta.pages ?? 1) === 1);
    const data = await img
      .rotate()
      .resize({
        width: 1600,
        height: 1600,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toBuffer();
    requireTrue(data.length <= max);
    return data;
  } catch {
    throw new BadRequestException();
  }
}
@Injectable()
export class PrivateImages {
  private samples = new Map<string, Buffer>();
  private remote = process.env.DEPLOY_TARGET === "render";
  private async request(method: string, path: string, body?: Buffer | string) {
    const key = process.env.SUPABASE_STORAGE_SECRET;
    const ref = new URL(process.env.DATABASE_URL!).username.split(".")[1];
    if (!key?.startsWith("sb_secret_") || !ref || !/^[a-z0-9]{20}$/.test(ref))
      throw new ServiceUnavailableException();
    try {
      const res = await fetch(
        "https://" + ref + ".supabase.co/storage/v1/object/" + path,
        {
          method,
          redirect: "error",
          signal: AbortSignal.timeout(10000),
          headers: {
            apikey: key,
            "Content-Type":
              typeof body === "string" ? "application/json" : "image/webp",
          },
          body:
            typeof body === "string"
              ? body
              : body
                ? new Uint8Array(body)
                : undefined,
        },
      );
      if (!res.ok) throw new ServiceUnavailableException();
      return Buffer.from(await res.arrayBuffer());
    } catch {
      throw new ServiceUnavailableException();
    }
  }
  async put(name: string, data: Buffer) {
    if (this.remote) await this.request("POST", bucket + "/" + name, data);
    else this.samples.set(name, data);
  }
  async get(name: string) {
    if (this.remote)
      return this.request("GET", "authenticated/" + bucket + "/" + name);
    return found(this.samples.get(name));
  }
  async remove(name: string) {
    if (this.remote)
      await this.request(
        "DELETE",
        bucket,
        JSON.stringify({ prefixes: [name] }),
      );
    else this.samples.delete(name);
  }
}
@ApiCookieAuth()
@Controller("media")
export class MediaController {
  constructor(
    private db: Database,
    private storage: PrivateImages,
  ) {}
  @Get() list(@Req() r: Context, @Query() q: Page) {
    return this.db.client.mediaAsset.findMany({
      ...page(q),
      where: { ownerId: r.actor.id, deletedAt: null, status: "READY" },
      select: view,
    });
  }
  @Post()
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    schema: {
      type: "object",
      required: ["image", "usageRights", "classification", "tag"],
      properties: {
        image: { type: "string", format: "binary" },
        usageRights: { type: "string" },
        classification: { type: "string" },
        tag: { type: "string" },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor("image", {
      limits: { files: 1, fileSize: max, fields: 3, fieldSize: 64 },
    }),
  )
  async upload(
    @Req() r: Context,
    @UploadedFile() file: File,
    @Body() d: Metadata,
  ) {
    const bytes = await cleanImage(file),
      objectKey = randomUUID() + ".webp";
    await this.storage.put(objectKey, bytes);
    try {
      return await transact(this.db, r, "MEDIA_ADD", async (tx, ownerId) => {
        const total = await tx.mediaAsset.aggregate({
          where: { ownerId, deletedAt: null },
          _sum: { bytes: true },
        });
        requireTrue((total._sum.bytes ?? 0) + bytes.length <= 10 * max);
        return tx.mediaAsset.create({
          data: {
            ownerId,
            objectKey,
            mime: "image/webp",
            bytes: bytes.length,
            usageRights: true,
            classification: d.classification,
            tag: d.tag,
            sha256: createHash("sha256").update(bytes).digest("hex"),
          },
          select: view,
        });
      });
    } catch (e) {
      await this.storage.remove(objectKey);
      throw e;
    }
  }
  private async asset(ownerId: string, id: string) {
    return found(
      await this.db.client.mediaAsset.findFirst({
        where: {
          ownerId,
          id,
          usageRights: true,
          status: "READY",
          deletedAt: null,
        },
      }),
    );
  }
  @Get(":id/download-url") async ticket(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    await this.asset(r.actor.id, id);
    const expires = Date.now() + 60000;
    return {
      url:
        "/api/v1/media/" +
        id +
        "/file?expires=" +
        expires +
        "&signature=" +
        sign(r.actor.id, id, expires),
      expires,
    };
  }
  @Get(":id/file") async download(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() q: Ticket,
  ) {
    requireTrue(
      q.expires > Date.now() && q.signature === sign(r.actor.id, id, q.expires),
    );
    const asset = await this.asset(r.actor.id, id);
    const bytes = await this.storage.get(asset.objectKey);
    requireTrue(
      createHash("sha256").update(bytes).digest("hex") === asset.sha256,
    );
    return new StreamableFile(bytes, {
      type: "image/webp",
      disposition: 'attachment; filename="sample.webp"',
    });
  }
  @Delete(":id") async remove(
    @Req() r: Context,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: Version,
  ) {
    const row = await transact(
      this.db,
      r,
      "MEDIA_REMOVE",
      async (tx, ownerId) => {
        check(
          await tx.mediaAsset.findFirst({
            where: { ownerId, id, deletedAt: null },
          }),
          d,
        );
        return tx.mediaAsset.update({
          where: { id, ownerId },
          data: { status: "REMOVING", usageRights: false, version: bump },
        });
      },
    );
    await this.storage.remove(row.objectKey);
    await this.db.client.mediaAsset.update({
      where: { id, ownerId: r.actor.id },
      data: { status: "REMOVED", deletedAt: new Date() },
    });
    return { id };
  }
}
