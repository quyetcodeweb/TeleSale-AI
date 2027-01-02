import { useQuery } from "@tanstack/react-query";
import { ShieldCheck, ChevronDown } from "lucide-react";
import { z } from "zod";
import { call } from "@/lib/api";
import { platforms } from "@/lib/marketing";

const status = z.array(
  z.object({
    platform: z.string(),
    eligibility: z.enum(["MANUAL_ONLY", "NOT_VERIFIED"]),
    connected: z.literal(false),
    background: z.literal(false),
    publishingApi: z.literal(false),
    messagingApi: z.literal(false),
    requirement: z.string(),
  }),
);
export function ChannelStatus() {
  const { data, error } = useQuery({
    queryKey: ["sales", "channel-status"],
    queryFn: async () => status.parse(await call("/social-accounts/readiness")),
    retry: false,
  });
  return (
    <details className="channel-status">
      <summary>
        <ShieldCheck size={18} />
        Quyền theo kênh
        <ChevronDown size={16} />
      </summary>
      <p>
        Hồ sơ do bạn tự quản lý. Lịch chỉ nhắc trong ứng dụng. Bạn duyệt và tự
        đăng từng bài, tự gửi từng tin.
      </p>
      {error ? (
        <small role="alert">
          Chưa kiểm tra được quyền. Chỉ dùng thao tác thủ công.
        </small>
      ) : !data ? (
        <small>Đang kiểm tra…</small>
      ) : (
        data.map((row) => (
          <section key={row.platform}>
            <div>
              <b>{platforms[row.platform]}</b>
              <span>
                {row.eligibility === "MANUAL_ONLY"
                  ? "Thủ công"
                  : "Chưa xác minh"}
              </span>
            </div>
            <small>{row.requirement}</small>
          </section>
        ))
      )}
    </details>
  );
}
