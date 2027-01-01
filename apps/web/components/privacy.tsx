import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { call, feedback, write } from "@/lib/api";
import { stamp } from "@/lib/sales";
import { db } from "@/lib/field";
import { Button } from "./ui/button";

const activity = z.object({
  events: z.array(
    z.object({ id: z.string(), action: z.string(), occurredAt: z.string() }),
  ),
  otherSessions: z.number(),
  cloud: z.boolean(),
});
const labels: Record<string, string> = {
  LOGIN: "Đăng nhập",
  LOGOUT: "Đăng xuất",
  REVOKE_ALL: "Thu hồi mọi phiên",
  REVOKE_OTHERS: "Thu hồi phiên khác",
  SETTINGS: "Thay đổi cài đặt",
  DISABLE_PUBLISHING: "Khóa đăng bài",
  CONTACT_GRANTED: "Tạo liên hệ có đồng ý",
  REPORT_EXPORT: "Xuất báo cáo tổng hợp",
  SUBMISSION_ACCEPT: "Nhận yêu cầu tư vấn",
  SUBMISSION_LINK: "Gắn yêu cầu với khách",
  SUBMISSION_REJECT: "Từ chối yêu cầu",
  COMMISSION_CONFIRMED: "Đối soát hoa hồng",
  COMMISSION_PAID: "Đã nhận hoa hồng",
  COMMISSION_VOID: "Hủy khoản hoa hồng",
  CONTACT_EXPORT: "Xuất danh sách khách",
  CONTACT_ERASE: "Xóa liên hệ",
  CONTACT_EXPIRE: "Đã xóa hồ sơ hết hạn",
  CONSENT_GRANTED: "Đồng ý liên hệ",
  CONSENT_WITHDRAWN: "Rút đồng ý liên hệ",
  PUBLICATION_APPROVE: "Duyệt bài",
  PUBLICATION_REVOKE: "Thu hồi duyệt",
  PUBLICATION_CONFIRM: "Xác nhận đăng",
};

export function Privacy({
  retention,
}: {
  retention: number | "MANUAL" | null;
}) {
  const [confirm, setConfirm] = useState(false);
  const { data, error, refetch } = useQuery({
    queryKey: ["audit"],
    queryFn: async () => activity.parse(await call("/audit?limit=5")),
  });
  const revoke = useMutation({
    mutationFn: () => write("/audit/revoke-others"),
    onSuccess: async () => {
      setConfirm(false);
      await refetch();
    },
  });
  if (error || !data)
    return (
      <p role="status">{error ? feedback(error) : "Đang kiểm tra phiên…"}</p>
    );
  return (
    <div className="sales">
      <div>
        <h3>Nơi lưu dữ liệu</h3>
        <p>
          {data.cloud
            ? "Máy chủ Render và Supabase Singapore. Thông tin khách chỉ dùng trực tuyến."
            : "Máy chủ nội bộ. Khảo sát đồng bộ với cơ sở dữ liệu trên máy chủ này."}
        </p>
        <p>
          {retention === "MANUAL"
            ? "Đã bật quản lý khách hàng trực tuyến. Xóa hồ sơ khi hết mục đích tư vấn hoặc khách yêu cầu. Khi rút đồng ý, địa chỉ, ghim, khảo sát và kế hoạch ghé sẽ bị xóa."
            : retention
              ? "Hồ sơ trực tuyến · Hạn lưu " + retention + " ngày."
              : "Chưa mở lưu thông tin khách thật."}{" "}
          AI và kết nối mạng xã hội đang tắt.
        </p>
      </div>
      <div>
        <h3>Phiên khác đang hoạt động · {data.otherSessions}</h3>
        {data.otherSessions > 0 &&
          (confirm ? (
            <>
              <p>
                Các phiên khác sẽ cần đăng nhập lại. Bản nháp ngoại tuyến vẫn ở
                thiết bị đó.
              </p>
              <Button
                disabled={revoke.isPending}
                onClick={() => revoke.mutate()}
              >
                Xác nhận thu hồi
              </Button>
              <Button
                variant="soft"
                disabled={revoke.isPending}
                onClick={() => setConfirm(false)}
              >
                Hủy
              </Button>
            </>
          ) : (
            <Button
              variant="soft"
              onClick={() => {
                revoke.reset();
                setConfirm(true);
              }}
            >
              Thu hồi phiên khác
            </Button>
          ))}
        {revoke.error && <p role="alert">{feedback(revoke.error)}</p>}
        {revoke.isSuccess && <p role="status">Đã thu hồi các phiên khác.</p>}
      </div>
      <div>
        <h3>Nhật ký bảo mật</h3>
        {data.events.map((event) => (
          <div key={event.id} className="sale-row">
            <span>{labels[event.action] ?? "Hoạt động tài khoản"}</span>
            <small>{stamp(event.occurredAt)}</small>
          </div>
        ))}
      </div>
    </div>
  );
}
export function PendingDrafts() {
  const { data, error } = useQuery({
    queryKey: ["pending-count"],
    queryFn: () => db.outbox.count(),
    networkMode: "always",
  });
  if (error)
    return (
      <p role="alert">
        Không kiểm tra được bản chờ. Hãy kiểm tra đồng bộ trước khi đăng xuất.
      </p>
    );
  if (data === 0) return null;
  return (
    <p role="status">
      {data == null
        ? "Đang kiểm tra bản chờ…"
        : "Còn " +
          data +
          " thay đổi chưa đồng bộ. Bản chờ vẫn ở máy và cần đăng nhập lại để đồng bộ."}
    </p>
  );
}
