import {
  Controller,
  Post,
  Body,
  Get,
  Req,
  ConflictException,
} from "@nestjs/common";
import {
  ApiProperty as P,
  ApiPropertyOptional as O,
  ApiCookieAuth,
} from "@nestjs/swagger";
import { IsIn, IsUUID, IsOptional, Equals } from "class-validator";
import { z } from "zod";
import { Database } from "../../db.js";
import { transact, found, type Tx } from "../crm/core.js";
import { account } from "./profiles.js";
import { period } from "../reports.js";
import type { Context } from "../security.js";

export class Sources {
  @O() @IsOptional() @IsUUID() offerId?: string;
  @O() @IsOptional() @IsUUID() mediaId?: string;
}
export async function resources(tx: Tx, ownerId: string, d: Sources) {
  const now = new Date();
  const item = d.offerId
    ? found(
        await tx.offer.findFirst({
          where: { id: d.offerId, ownerId, deletedAt: null },
          include: { product: true },
        }),
      )
    : null;
  if (
    item &&
    (!item.verifiedAt ||
      !item.publicSafe ||
      !item.product.active ||
      item.product.deletedAt ||
      item.validFrom > now ||
      item.validTo <= now)
  )
    throw new ConflictException();
  const asset = d.mediaId
    ? found(
        await tx.mediaAsset.findFirst({
          where: { id: d.mediaId, ownerId, deletedAt: null },
        }),
      )
    : null;
  if (
    asset &&
    (!asset.usageRights ||
      asset.classification !== "AI_PUBLIC_OK" ||
      asset.status !== "READY")
  )
    throw new ConflictException();
  return {
    facts: item
      ? {
          id: item.id,
          version: item.version,
          product: item.product.name,
          productVersion: item.product.version,
          priceVnd: item.priceVnd,
          fee: item.setupFeeVnd,
          terms: item.terms,
          scope: item.regionScope,
          validTo: item.validTo.toISOString(),
          source: item.sourceUrl,
        }
      : {},
    media: asset ? { id: asset.id, sha256: asset.sha256, tag: asset.tag } : {},
  };
}
const goals = ["WIFI", "CAMERA", "TV"] as const;
class Brief extends Sources {
  @P() @IsUUID() accountId!: string;
  @P({ enum: goals }) @IsIn(goals) goal!: (typeof goals)[number];
  @P() @Equals(true) publicOnly!: boolean;
}
const output = z.strictObject({
  caption: z.string().min(1).max(480),
  cta: z.string().min(1).max(120),
  hashtags: z.array(z.string().regex(/^#[\p{L}_]{1,24}$/u)).max(4),
  warnings: z.array(z.string().max(120)).max(4),
  sourceIds: z.array(z.uuid()).max(2),
});
type Answer = z.infer<typeof output>;
export interface ContentProvider {
  generate: (brief: string) => Promise<string | undefined>;
}
export class GeminiAdapter implements ContentProvider {
  constructor(
    private key: string,
    private model: string,
  ) {}
  async generate(brief: string) {
    const { GoogleGenAI } = await import("@google/genai");
    const sdk = new GoogleGenAI({
      apiKey: this.key,
      httpOptions: { timeout: 12000, retryOptions: { attempts: 1 } },
    });
    const result = await sdk.models.generateContent({
      model: this.model,
      contents: brief,
      config: {
        systemInstruction:
          "Viết bài mẫu tiếng Việt. Không thêm giá, ưu đãi, số, đường dẫn hoặc cam kết. Nhắc kiểm tra điều kiện. Trả đúng sourceIds.",
        responseMimeType: "application/json",
        responseJsonSchema: z.toJSONSchema(output),
        maxOutputTokens: 500,
      },
    });
    return result.text;
  }
}
export const safeCopy = (s: string) =>
  !/[\p{N}@<>]|https?:|www\.|miễn phí|cam kết|chắc chắn|giảm giá|bảo đảm|đồng\/|₫|vnd/iu.test(
    s,
  );
export async function generate(
  provider: ContentProvider | undefined,
  brief: string,
  template: Answer,
  available: number,
) {
  if (!provider || available <= 0)
    return { draft: template, status: "TEMPLATE" };
  try {
    const draft = output.parse(
      JSON.parse((await provider.generate(brief)) ?? ""),
    );
    if (
      !safeCopy(
        [draft.caption, draft.cta, ...draft.hashtags, ...draft.warnings].join(
          " ",
        ),
      ) ||
      JSON.stringify(draft.sourceIds) !== JSON.stringify(template.sourceIds)
    )
      throw Error("unsafe");
    return { draft, status: "GENERATED" };
  } catch {
    return { draft: template, status: "FALLBACK" };
  }
}
const themes = {
  WIFI: "Wi-Fi ổn định cho góc làm việc và những buổi xem phim",
  CAMERA: "Quan sát cửa ra vào khi vắng nhà",
  TV: "Giải trí tại nhà sau một ngày dài",
};
// A provider is registered only after its project and free allowance have been approved.
// The default pilot binding has no provider and no billable fallback.
export class ContentGateway {
  constructor(
    readonly provider?: ContentProvider,
    readonly model = "manual-v1",
    readonly freeLimit = 0,
  ) {}
  async quota(tx: Tx, ownerId: string) {
    const { start, end } = period({});
    const configured = await tx.ownerSettings.findUnique({
      where: { ownerId },
      select: { aiDailyLimit: true },
    });
    const limit = this.provider
      ? Math.max(0, Math.min(configured?.aiDailyLimit ?? 0, this.freeLimit))
      : 0;
    const used = await tx.aiRun.count({
      where: {
        ownerId,
        provider: "GEMINI",
        createdAt: { gte: start, lt: end },
      },
    });
    return { enabled: !!this.provider && limit > used, limit, used };
  }
}
@ApiCookieAuth()
@Controller("ai")
export class Content {
  constructor(
    private db: Database,
    private gateway: ContentGateway,
  ) {}
  @Get("usage") usage(@Req() r: Context) {
    return this.gateway.quota(this.db.client, r.actor.id);
  }
  @Post("content") async create(@Req() r: Context, @Body() d: Brief) {
    const { brief, fallback, run, allowed } = await transact(
      this.db,
      r,
      "CONTENT_DRAFT",
      async (tx, ownerId) => {
        const channel = await account(tx, ownerId, d.accountId);
        const { facts, media } = await resources(tx, ownerId, d);
        const sourceIds = [d.offerId, d.mediaId].filter(
          (x): x is string => !!x,
        );
        const brief = {
          platform: channel.platform,
          audience: channel.audience,
          tone: channel.tone,
          goal: d.goal,
          topic: themes[d.goal],
          product: facts.product,
          mediaTag: media.tag,
          sourceIds,
        };
        const audience: Record<string, string> = {
          HOME: "gia đình",
          SHOP: "cửa hàng",
          OFFICE: "văn phòng",
        };
        const intro =
          channel.platform === "TIKTOK"
            ? "Gợi ý cảnh quay · "
            : channel.tone === "FORMAL"
              ? "Gợi ý dành cho bạn · "
              : "";
        const caption =
          intro +
          themes[d.goal] +
          "? Cùng chọn giải pháp phù hợp cho " +
          audience[channel.audience] +
          "." +
          (channel.tone === "BRIEF"
            ? ""
            : " Hãy kiểm tra nhu cầu và điều kiện lắp đặt trước khi chọn gói.");
        const fallback = {
          caption,
          cta: "Bạn muốn tìm hiểu thêm? Hãy để lại câu hỏi.",
          hashtags: ["#TuVan", "#" + d.goal],
          sourceIds,
          warnings: ["Bản thử. Kiểm tra nội dung và quyền hình ảnh."],
        };
        const { enabled: allowed } = await this.gateway.quota(tx, ownerId);
        const run = await tx.aiRun.create({
          data: {
            ownerId,
            purpose: "CONTENT",
            provider: allowed ? "GEMINI" : "TEMPLATE",
            model: allowed ? this.gateway.model : "manual-v1",
            status: allowed ? "RESERVED" : "TEMPLATE",
            inputClass: "PUBLIC_APPROVED",
            durationMs: 0,
          },
        });
        return { brief, fallback, run, allowed };
      },
    );
    // Reserve before I/O, outside the transaction. Even an interrupted attempt consumes quota.
    const started = Date.now();
    const result = await generate(
      allowed ? this.gateway.provider : undefined,
      JSON.stringify(brief),
      fallback,
      allowed ? 1 : 0,
    );
    if (allowed)
      await this.db.client.aiRun.create({
        data: {
          ownerId: r.actor.id,
          purpose: "CONTENT_RESULT",
          provider: "GATEWAY",
          model: this.gateway.model,
          status: result.status,
          inputClass: "PUBLIC_APPROVED",
          durationMs: Date.now() - started,
        },
      });
    return {
      provider: result.status === "GENERATED" ? "GEMINI" : "TEMPLATE",
      runId: run.id,
      preview: brief,
      drafts: [{ platform: brief.platform, ...result.draft }],
    };
  }
}
