import { Controller, Req, Body, Post, ConflictException } from "@nestjs/common";
import {
  ApiCookieAuth,
  ApiProperty as P,
  ApiPropertyOptional as O,
} from "@nestjs/swagger";
import { IsIn, IsUUID, ValidateIf } from "class-validator";
import { Database } from "../../db.js";
import type { Context } from "../security.js";
import { transact } from "../crm/core.js";
import { ContentGateway, generate, resources } from "./content.js";

const scenarios = {
  DEVICES: [
    "INTERNET",
    "Nhà mình thường dùng bao nhiêu thiết bị cùng lúc?",
    "Mình nên xem nhu cầu gọi video, học và làm việc cùng lúc trước khi chọn tốc độ.",
  ],
  COVERAGE: [
    "INTERNET",
    "Wi-Fi yếu ở mọi phòng hay chỉ ở khu vực xa bộ phát?",
    "Mình kiểm tra vị trí bộ phát và vật cản trước khi cân nhắc nâng gói nhé.",
  ],
  SECURITY: [
    "CAMERA",
    "Mình cần quan sát trong nhà hay ngoài trời?",
    "Mình nên kiểm tra nguồn điện, vùng phủ mạng và nhu cầu lưu hình trước.",
  ],
  FAMILY: [
    "TV",
    "Gia đình mình thường xem nội dung gì, trên bao nhiêu màn hình?",
    "Mình nên đối chiếu danh sách nội dung và thiết bị tương thích trước khi chọn.",
  ],
} as const;
const modes = ["PACKAGE", "CALL", "PRICE", "MESSAGE"] as const;
class AdviceInput {
  @P({ enum: Object.keys(scenarios) })
  @IsIn(Object.keys(scenarios))
  situation!: keyof typeof scenarios;
  @P({ enum: [...modes] }) @IsIn([...modes]) mode!: (typeof modes)[number];
  @O() @ValidateIf((_, v) => v !== undefined) @IsUUID() offerId?: string;
}
@ApiCookieAuth()
@Controller("ai")
export class Advisor {
  constructor(
    private db: Database,
    private gateway: ContentGateway,
  ) {}
  @Post("advice") async advise(@Req() r: Context, @Body() input: AdviceInput) {
    const { situation, mode, offerId } = input;
    const [service, question, hint] = scenarios[situation];
    const { facts, enabled, run } = await transact(
      this.db,
      r,
      "ADVICE_DRAFT",
      async (tx, ownerId) => {
        const { facts } = await resources(tx, ownerId, { offerId });
        if (
          offerId &&
          !(await tx.offer.findFirst({
            where: { ownerId, id: offerId, product: { serviceType: service } },
            select: { id: true },
          }))
        )
          throw new ConflictException();
        const enabled =
          !!offerId && (await this.gateway.quota(tx, ownerId)).enabled;
        const run = await tx.aiRun.create({
          data: {
            ownerId,
            purpose: "ADVICE",
            provider: enabled ? "GEMINI" : "TEMPLATE",
            model: enabled ? this.gateway.model : "manual-v1",
            status: enabled ? "RESERVED" : "TEMPLATE",
            inputClass: "PUBLIC_APPROVED",
            durationMs: 0,
          },
        });
        return { facts, enabled, run };
      },
    );
    const opening = {
      PACKAGE: "Để chọn gói phù hợp, mình cùng xem nhu cầu thực tế nhé.",
      CALL: "Em chào anh chị. Bây giờ mình tiện trao đổi về dịch vụ một chút không ạ?",
      PRICE:
        "Em hiểu mình đang cân nhắc chi phí. Mình muốn ưu tiên mức phí hay tính năng nào nhất ạ?",
      MESSAGE: "Em gửi mình một gợi ý để tham khảo nhé.",
    }[mode];
    const sourceIds = offerId ? [offerId] : [];
    const fallback = {
      caption: opening + " " + hint,
      cta: question,
      sourceIds,
      hashtags: [],
      warnings: [],
    };
    const start = Date.now();
    // Only enums and internal offer references leave this boundary, never free text or CRM.
    const result = await generate(
      enabled ? this.gateway.provider : undefined,
      JSON.stringify({
        situation,
        mode,
        service,
        sourceIds,
        task: "Tư vấn ngắn, đặt câu hỏi tìm hiểu nhu cầu. Không hứa lắp đặt.",
      }),
      fallback,
      enabled ? 1 : 0,
    );
    if (enabled)
      await this.db.client.aiRun.create({
        data: {
          ownerId: r.actor.id,
          purpose: "ADVICE_RESULT",
          provider: "GATEWAY",
          model: this.gateway.model,
          status: result.status,
          inputClass: "PUBLIC_APPROVED",
          durationMs: Date.now() - start,
        },
      });
    const source = facts.id ? facts : null;
    const detail = source
      ? "Gói tham khảo: " +
        source.product +
        " · " +
        source.priceVnd!.toLocaleString("vi-VN") +
        " đ. Phí lắp đặt: " +
        source.fee!.toLocaleString("vi-VN") +
        " đ. Phạm vi: " +
        (source.scope === "ALL" ? "mọi vùng" : source.scope) +
        ". Thanh toán " +
        (source.terms === "MONTHLY" ? "theo tháng." : "trả trước.")
      : "";
    return {
      provider: result.status === "GENERATED" ? "GEMINI" : "TEMPLATE",
      source,
      sourceIds,
      runId: run.id,
      text: [
        result.draft.caption,
        result.draft.cta,
        detail,
        "Cần kiểm tra hạ tầng và điều kiện áp dụng trước khi xác nhận.",
      ]
        .filter(Boolean)
        .join("\n\n"),
      warning: source
        ? "Kiểm tra lại giá, phạm vi và thời hạn trước khi sử dụng."
        : "Chưa có ưu đãi đã xác minh được chọn. Thiếu giá, phí và điều kiện áp dụng.",
    };
  }
}
