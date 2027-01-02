import { z } from "zod";
import { call, write } from "./api";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";

export const channels = {
  CALL: "Điện thoại",
  CHAT: "Tin nhắn",
  MEETING: "Gặp mặt",
};
export const tags = { HOME: "Gia đình", SHOP: "Cửa hàng", OFFICE: "Văn phòng" };
export const services = {
  INTERNET: "Internet",
  TV: "Truyền hình",
  CAMERA: "Camera",
};
export const sources = {
  FIELD: "Thị trường",
  REFERRAL: "Giới thiệu",
  LANDING: "Trang tư vấn",
  SOCIAL: "Mạng xã hội",
  UNKNOWN: "Chưa rõ",
};
export const stages = {
  NEW: "Mới",
  CONTACTED: "Đã liên hệ",
  CONSULTING: "Đang tư vấn",
  PENDING_DECISION: "Chờ quyết định",
  REGISTERED: "Đã đăng ký",
  INSTALLED: "Đã lắp đặt",
  AFTER_SALES: "Sau bán hàng",
  LOST: "Không thành công",
  CANCELLED: "Đã hủy",
};
export const outcomes = {
  ANSWERED: "Đã trao đổi",
  BUSY: "Bận",
  NO_ANSWER: "Không nghe máy",
  REQUESTED: "Yêu cầu tư vấn",
};
export const articles = {
  INSTALLATION: "Lắp đặt",
  EQUIPMENT: "Thiết bị",
  SUPPORT: "Chăm sóc",
};
export const providers = {
  UNKNOWN: "Chưa rõ",
  NONE: "Chưa lắp mạng",
  FPT: "FPT Telecom",
  VNPT: "VNPT",
  VIETTEL: "Viettel",
  SCTV: "SCTV",
  OTHER: "Khác",
};
export const currentServices = {
  ...services,
  MOBILE: "Di động",
  OTHER: "Dịch vụ khác",
};
export const potential = {
  UNKNOWN: "Chưa đánh giá",
  YES: "Tiềm năng",
  NO: "Chưa có nhu cầu",
};
export const visitResults = {
  NOT_REACHED: "Chưa tiếp cận",
  NO_ANSWER: "Không gặp",
  NO_INTEREST: "Không quan tâm",
  INTERESTED: "Quan tâm",
  FOLLOW_UP: "Hẹn gặp lại",
  EXISTING_CUSTOMER: "Khách hiện hữu",
};
export const codes = <T extends Record<string, string>>(labels: T) =>
  z.enum(Object.keys(labels) as (keyof T & string)[]);
export const surveySchema = z.object({
  provider: codes(providers),
  services: z.array(codes(currentServices)),
  potential: codes(potential),
  result: codes(visitResults).optional(),
  visitOn: z.iso.date().optional(),
});
const entity = z.object({ id: z.string(), version: z.number() });
export const contact = entity.extend({
  survey: surveySchema.optional(),
  fixtureName: z.string(),
  phoneLookup: z.string().nullable(),
  name: z.string().optional(),
  exportAllowed: z.boolean().optional(),
  location: z
    .object({
      address: z.string().optional(),
      point: z.object({ lat: z.number(), lng: z.number() }).optional(),
    })
    .optional(),
  phone: z.string().optional(),
  retireAt: z.string().optional(),
  contactMethod: z.enum(channelsKeys()),
  tag: z.enum(["HOME", "SHOP", "OFFICE"]),
  personalOnly: z.boolean().optional(),
  doNotContact: z.boolean(),
});
function channelsKeys() {
  return ["CALL", "CHAT", "MEETING"] as const;
}
const task = entity.extend({
  channel: z.enum(channelsKeys()),
  status: z.enum(["OPEN", "DONE", "CANCELLED"]),
  dueAt: z.string(),
});
const kind = z.enum(["INTERNET", "TV", "CAMERA"]);
const stage = z.enum([
  "NEW",
  "CONTACTED",
  "CONSULTING",
  "PENDING_DECISION",
  "REGISTERED",
  "INSTALLED",
  "AFTER_SALES",
  "LOST",
  "CANCELLED",
]);
const lead = entity.extend({
  contact,
  serviceInterest: kind,
  sourceType: z.enum(["FIELD", "REFERRAL", "SOCIAL", "UNKNOWN", "LANDING"]),
  urgent: z.boolean(),
  requested: z.boolean(),
  stage,
  score: z.number(),
  reasons: z.array(z.string()),
  followUps: z.array(task),
});
const detail = lead.extend({
  events: z.array(
    z.object({
      toStage: stage,
      occurredAt: z.string(),
      reasonCode: z.string(),
    }),
  ),
  interactions: z.array(
    z.object({
      kind: z.enum(channelsKeys()),
      outcome: z.enum(["ANSWERED", "BUSY", "NO_ANSWER", "REQUESTED"]),
      happenedAt: z.string(),
    }),
  ),
  sales: z.array(z.object({ priceVnd: z.number(), status: z.string() })),
});
const offer = entity.extend({
  publicSafe: z.boolean(),
  priceVnd: z.number(),
  setupFeeVnd: z.number(),
  terms: z.string(),
  sourceUrl: z.string(),
  regionScope: z.string(),
  validFrom: z.string(),
  validTo: z.string(),
  verifiedAt: z.string().nullable(),
});
const product = entity.extend({
  name: z.string(),
  active: z.boolean(),
  serviceType: kind,
  offers: z.array(offer),
});
const article = entity.extend({
  title: z.enum(["INSTALLATION", "EQUIPMENT", "SUPPORT"]),
  approvedExcerpt: z.string(),
  sourceUrl: z.string(),
  verifiedAt: z.string().nullable(),
  validUntil: z.string(),
  classification: z.string(),
});
const report = z.object({
  days: z.array(
    z.object({ date: z.string(), visits: z.number(), leads: z.number() }),
  ),
  areas: z.array(
    z.object({ id: z.string(), name: z.string(), visits: z.number() }),
  ),
  leads: z.number(),
  installed: z.number(),
  visits: z.number(),
  reached: z.number(),
  published: z.number(),
  done: z.number(),
  converted: z.number(),
  conversion: z.number().nullable(),
  cutoff: z.string(),
  sources: z.array(
    z.object({
      source: z.enum(["FIELD", "REFERRAL", "SOCIAL", "UNKNOWN", "LANDING"]),
      total: z.number(),
      converted: z.number(),
    }),
  ),
});
export const valid = (o: z.infer<typeof offer>) =>
  !!o.verifiedAt &&
  Date.parse(o.validFrom) <= Date.now() &&
  Date.now() < Date.parse(o.validTo);
export const stamp = (iso: string) =>
  new Date(iso).toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    dateStyle: "short",
    timeStyle: "short",
  });
export const localTime = (ms = Date.now()) =>
  new Date(ms + 25200000).toISOString().slice(0, 16);
export const money = (n: number) => n.toLocaleString("vi-VN") + " ₫";
export type Contact = z.infer<typeof contact>;
export type Lead = z.infer<typeof detail>;
export type Product = z.infer<typeof product>;
export type Offer = z.infer<typeof offer>;
export type Article = z.infer<typeof article>;

export async function list<T extends { id: string }>(
  path: string,
  schema: z.ZodType<T>,
) {
  const rows: T[] = [];
  for (;;) {
    const cursor = rows.at(-1)?.id;
    const result: T[] = z
      .array(schema)
      .parse(
        await call(path + "?limit=100" + (cursor ? "&cursor=" + cursor : "")),
      );
    rows.push(...result);
    if (result.length < 100) return rows;
  }
}
export function useCustomers() {
  return useQuery({
    queryKey: ["sales", "customers"],
    queryFn: async () => {
      const [people, opportunities] = await Promise.all([
        list("/contacts", contact),
        list("/leads", lead),
      ]);
      return { people, opportunities };
    },
  });
}
export function useLead(id: string) {
  return useQuery({
    queryKey: ["sales", "lead", id],
    queryFn: async () => detail.parse(await call("/leads/" + id)),
  });
}
export function useCatalog() {
  return useQuery({
    queryKey: ["sales", "catalog"],
    queryFn: async () => {
      const [products, knowledge] = await Promise.all([
        list("/products", product),
        list("/knowledge", article),
      ]);
      return { products, knowledge };
    },
  });
}
export function useReport(
  from: string,
  to: string,
  source: string,
  territoryId: string,
) {
  const params = new URLSearchParams({ from, to });
  if (source) params.set("source", source);
  if (territoryId) params.set("territoryId", territoryId);
  return useQuery({
    queryKey: ["sales", "reports", from, to, source, territoryId],
    queryFn: async () =>
      report.parse(await call("/reports/summary?" + params.toString())),
    enabled:
      !!from &&
      !!to &&
      from <= to &&
      Date.parse(to) - Date.parse(from) <= 365 * 86400000,
  });
}
export function useSave(publicationsOnly = false) {
  const client = useQueryClient();
  return useMutation({
    retry: false,
    networkMode: "always",
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: async () => {
      await Promise.all(
        [
          publicationsOnly ? ["sales", "publications"] : ["sales"],
          ["dashboard"],
        ].map((queryKey) => client.invalidateQueries({ queryKey })),
      );
    },
    onError: () => {
      void client.invalidateQueries({ queryKey: ["sales"] });
    },
  });
}
export function changeTask(
  task: { id: string; version: number },
  status: string,
  dueAt?: string,
) {
  return write(
    "/follow-ups/" + task.id,
    { status, dueAt, baseVersion: task.version },
    "PATCH",
  );
}
