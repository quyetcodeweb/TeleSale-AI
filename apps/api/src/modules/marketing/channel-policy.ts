import { SocialPlatform } from "../../generated/prisma/client.js";
import { ApiProperty as P } from "@nestjs/swagger";

const requirements: Record<SocialPlatform, string> = {
  FACEBOOK: "Mở trang cá nhân và tự đăng nội dung đã duyệt.",
  FACEBOOK_GROUP:
    "Kiểm tra nội quy, lịch và yêu cầu duyệt của quản trị viên nhóm.",
  FACEBOOK_PAGE:
    "Cần xác minh quyền quản trị Trang, quyền đăng bài và phê duyệt ứng dụng. Quyền tin nhắn được xét riêng.",
  INSTAGRAM:
    "Cần tài khoản chuyên nghiệp, quyền quản lý nội dung và phê duyệt ứng dụng. Tin nhắn cần quyền riêng.",
  ZALO: "Mở ứng dụng để trao đổi theo sự đồng ý của khách.",
  ZALO_OA:
    "Cần xác minh quyền quản trị OA, ứng dụng liên kết, phạm vi nhắn tin, hạn mức và phí.",
  TIKTOK:
    "Chuẩn bị nội dung, sau đó tự đăng bằng TikTok. Tiện ích cá nhân không hỗ trợ đăng trực tiếp.",
};

export const manualRights = Object.freeze({
  READ_PROFILE: "MANUAL",
  PUBLISH: "MANUAL",
  INBOX: "MANUAL",
  INSIGHTS: "DISABLED",
});
export class ChannelStatus {
  @P({ enum: SocialPlatform }) platform!: SocialPlatform;
  @P({ enum: ["MANUAL_ONLY", "NOT_VERIFIED"] }) eligibility!:
    "MANUAL_ONLY" | "NOT_VERIFIED";
  @P() requirement!: string;
  @P() connected!: boolean;
  @P() background!: boolean;
  @P() publishingApi!: boolean;
  @P() messagingApi!: boolean;
}
// No verified G2 provider or G3 runtime. Neither profile metadata nor user input grants access.
export function channelStatus(platform: SocialPlatform): ChannelStatus {
  return {
    platform,
    eligibility: ["FACEBOOK_PAGE", "INSTAGRAM", "ZALO_OA"].includes(platform)
      ? "NOT_VERIFIED"
      : "MANUAL_ONLY",
    requirement: requirements[platform],
    connected: false,
    background: false,
    publishingApi: false,
    messagingApi: false,
  };
}
