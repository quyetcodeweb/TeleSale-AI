import writeWorkbook, { type Row } from "write-excel-file/node";
import type {
  ContactChannel,
  LeadSource,
  LeadStage,
  ServiceKind,
} from "../../generated/prisma/client.js";
import type { CustomerLocation } from "./contact-vault.js";

export const workbookType =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
type RecordRow = {
  fixtureName: string;
  name: string;
  phone: string;
  location?: CustomerLocation;
  tag: string;
  contactMethod: ContactChannel;
  leads: {
    serviceInterest: ServiceKind;
    sourceType: LeadSource;
    stage: LeadStage;
    followUps: { dueAt: Date }[];
  }[];
};
const stages: Record<LeadStage, string> = {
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
const channels = { CALL: "Điện thoại", CHAT: "Tin nhắn", MEETING: "Gặp mặt" };
const sources = {
  FIELD: "Thị trường",
  SOCIAL: "Mạng xã hội",
  REFERRAL: "Giới thiệu",
  LANDING: "Trang tư vấn",
  UNKNOWN: "Chưa rõ",
};
const services = { INTERNET: "Internet", TV: "Truyền hình", CAMERA: "Camera" };
const tags: Record<string, string> = {
  SHOP: "Cửa hàng",
  HOME: "Gia đình",
  OFFICE: "Văn phòng",
};
const time = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Ho_Chi_Minh",
});
const headings = [
  "Mã CRM",
  "Họ tên",
  "Số di động",
  "Nhóm",
  "Kênh đồng ý",
  "Địa chỉ",
  "Vĩ độ",
  "Kinh độ",
  "Nhu cầu",
  "Nguồn",
  "Trạng thái",
  "Hẹn còn mở (giờ VN)",
];
export function buildWorkbook(records: RecordRow[]) {
  const rows: Row[] = [
    headings.map((value) => ({
      value,
      type: String,
      fontWeight: "bold",
      backgroundColor: "#1746A2",
      textColor: "#FFFFFF",
    })),
  ];
  for (const row of records) {
    for (const lead of row.leads.length ? row.leads : [null]) {
      // Literal string cells preserve leading zeroes and never become formulas.
      const data = [
        row.fixtureName,
        row.name,
        row.phone.replace(/^\+84/, "0"),
        tags[row.tag] ?? row.tag,
        channels[row.contactMethod],
        row.location?.address ?? "",
        row.location?.point?.lat.toString() ?? "",
        row.location?.point?.lng.toString() ?? "",
        lead ? services[lead.serviceInterest] : "",
        lead ? sources[lead.sourceType] : "",
        lead ? stages[lead.stage] : "",
        lead?.followUps.map((x) => time.format(x.dueAt)).join("\n") ?? "",
      ];
      rows.push(data.map((value) => ({ value, type: String, wrap: true })));
    }
  }
  return writeWorkbook(rows, {
    sheet: "Khách hàng",
    stickyRowsCount: 1,
    autoFilter: {
      from: { row: 1, column: 1 },
      to: { row: rows.length, column: headings.length },
    },
    columns: [19, 28, 18, 17, 18, 45, 17, 17, 18, 18, 24, 30].map((width) => ({
      width,
    })),
  }).toBuffer();
}
