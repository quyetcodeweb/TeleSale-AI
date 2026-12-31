import { z } from "zod";
import { useQuery } from "@tanstack/react-query";
import { call } from "./api";
import { list } from "./sales";
export const platforms: Record<string, string> = {
  FACEBOOK: "Facebook cá nhân",
  FACEBOOK_GROUP: "Nhóm Facebook",
  FACEBOOK_PAGE: "Facebook Page",
  INSTAGRAM: "Instagram",
  ZALO: "Zalo cá nhân",
  ZALO_OA: "Zalo OA",
  TIKTOK: "TikTok",
};
export const audiences = {
  HOME: "Gia đình",
  OFFICE: "Văn phòng",
  SHOP: "Cửa hàng",
};
export const tones = {
  FRIENDLY: "Thân thiện",
  BRIEF: "Ngắn gọn",
  FORMAL: "Trang trọng",
};
export const rules = {
  REVIEW: "Cần quản trị viên duyệt",
  WEEKDAYS: "Chỉ ngày trong tuần",
  NO_LINKS: "Không chèn liên kết",
};
export const topics = { WIFI: "Wi-Fi", CAMERA: "Camera", TV: "Truyền hình" };
export const notes: Record<string, string> = {
  ADVICE: "Cần tư vấn thêm",
  AVAILABILITY: "Hỏi điều kiện lắp",
  OFFER: "Hỏi về gói mẫu",
};
export const states: Record<string, string> = {
  DRAFT: "Bản nháp",
  PENDING_APPROVAL: "Chờ duyệt",
  APPROVED: "Đã duyệt",
  SCHEDULED: "Đã hẹn",
  NEEDS_MANUAL_ACTION: "Chờ xác nhận",
  PUBLISHED: "Đã xác nhận",
  CANCELLED: "Đã hủy",
  UNKNOWN: "Cần đối soát",
};
export const links: Record<string, string> = {
  FACEBOOK: "www.facebook.com",
  FACEBOOK_PAGE: "www.facebook.com",
  FACEBOOK_GROUP: "www.facebook.com",
  INSTAGRAM: "www.instagram.com",
  TIKTOK: "www.tiktok.com",
  ZALO: "zalo.me",
  ZALO_OA: "oa.zalo.me",
};
const s = z.string(),
  n = z.number(),
  id = z.uuid();
const base = z.object({ id, version: n });
const account = base.extend({
  nickname: s,
  platform: s,
  profileUrl: s,
  postingLimit: n,
  tone: s,
  audience: s,
});
const group = base.extend({
  groupName: s,
  groupUrl: s,
  accountId: id,
  rules: s,
  postingLimit: n,
});
const campaign = base.extend({
  name: s,
  objective: s,
  active: z.boolean(),
  startAt: s,
  endAt: s,
});
const image = base.extend({ tag: s, bytes: n, classification: s, sha256: s });
const reply = base.extend({
  account,
  note: s,
  dueAt: s,
  lead: z.object({ contact: z.object({ fixtureName: s }) }),
});
const publication = base.extend({
  state: s,
  account,
  group: group.nullable(),
  stale: z.boolean(),
  plannedAt: s.nullable(),
  confirmedAt: s.nullable(),
  approvalDigest: s,
  approvals: z.array(z.object({ expiresAt: s })),
  postVersion: z.object({
    normalizedContent: s,
    contentHash: s,
    versionNo: n,
    postId: id,
    post: z.object({ campaign: campaign.nullable() }),
    mediaManifest: z.object({ id, tag: s, sha256: s }).partial(),
    factSnapshot: z
      .object({
        id,
        product: s,
        priceVnd: n,
        fee: n,
        terms: s,
        scope: s,
        validTo: s,
        source: s,
      })
      .partial(),
  }),
});
export type Publication = z.infer<typeof publication>;
export type Account = z.infer<typeof account>;
export type Group = z.infer<typeof group>;
export type Campaign = z.infer<typeof campaign>;
export function useStudio(inbox = false) {
  const publications = useQuery({
    queryKey: ["sales", "publications"],
    enabled: !inbox,
    queryFn: () => list("/publications", publication),
  });
  const resources = useQuery({
    queryKey: ["sales", "studio", inbox],
    queryFn: async () => {
      const accounts = await list("/social-accounts", account);
      if (inbox)
        return {
          accounts,
          replies: await list("/inbox/tasks", reply),
          groups: [],
          campaigns: [],
          images: [],
          enabled: false,
        };
      const [groups, campaigns, images, control] = await Promise.all([
        list("/social-groups", group),
        list("/campaigns", campaign),
        list("/media", image),
        call("/settings/manual"),
      ]);
      return {
        accounts,
        groups,
        campaigns,
        images,
        enabled: control.enabled === true,
        replies: [],
      };
    },
  });
  return {
    data: resources.data
      ? { ...resources.data, posts: publications.data ?? [] }
      : undefined,
    error: resources.error ?? publications.error,
    isPending: resources.isPending || (!inbox && publications.isPending),
  };
}
export type Studio = NonNullable<ReturnType<typeof useStudio>["data"]>;
export async function upload(file: File, tag: string, publicOk: boolean) {
  const body = new FormData();
  body.set("tag", tag);
  body.set("classification", publicOk ? "AI_PUBLIC_OK" : "PRIVATE");
  body.set("usageRights", "true");
  body.set("image", file);
  const { csrfToken } = await call("/auth/csrf");
  return call("/media", {
    method: "POST",
    body,
    headers: { "x-csrf-token": csrfToken },
    signal: AbortSignal.timeout(30000),
  });
}
export async function download(id: string) {
  const ticket = await call("/media/" + id + "/download-url");
  const a = document.createElement("a");
  a.href = ticket.url;
  a.download = "anh-mau.webp";
  a.click();
}
