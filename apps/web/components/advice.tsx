import { useState } from "react";
import { z } from "zod";
import {
  Copy,
  Headphones,
  BookOpen,
  ArrowUpRight,
  MessageCircle,
  Phone,
  Wallet,
} from "lucide-react";
import { write, feedback } from "@/lib/api";
import { useCatalog, valid, stamp, money } from "@/lib/sales";
import { Button } from "./ui/button";
const topics = [
  ["DEVICES", "Nhiều thiết bị cùng lúc", "INTERNET"],
  ["COVERAGE", "Wi-Fi yếu, có góc khuất", "INTERNET"],
  ["SECURITY", "Quan sát từ xa", "CAMERA"],
  ["FAMILY", "Giải trí gia đình", "TV"],
] as const;
const formats = [
  ["PACKAGE", "Chọn gói", BookOpen],
  ["CALL", "Cuộc gọi", Phone],
  ["PRICE", "Khách ngại giá", Wallet],
  ["MESSAGE", "Tin nhắn", MessageCircle],
] as const;
const response = z.object({
  text: z.string(),
  provider: z.enum(["TEMPLATE", "GEMINI"]),
  warning: z.string(),
  source: z
    .object({
      product: z.string(),
      source: z.url({ protocol: /^https$/, hostname: /^(www\.)?fpt\.vn$/ }),
      validTo: z.string(),
      version: z.number(),
    })
    .nullable(),
});
export function Advice() {
  const [topic, choose] = useState(0),
    [mode, setMode] = useState("PACKAGE"),
    [offerId, select] = useState("");
  const [answer, set] = useState<z.infer<typeof response>>(),
    [text, edit] = useState(""),
    [busy, wait] = useState(false),
    [message, notice] = useState("");
  const catalog = useCatalog();
  const [situation, , kind] = topics[topic]!;
  const options =
    catalog.data?.products
      .filter((p) => p.active && p.serviceType === kind)
      .flatMap((p) =>
        p.offers
          .filter((o) => valid(o) && o.publicSafe)
          .map((o) => ({ ...o, name: p.name })),
      ) ?? [];
  function clear() {
    set(undefined);
    notice("");
    edit("");
  }
  async function draft() {
    wait(true);
    clear();
    try {
      const result = response.parse(
        await write("/ai/advice", {
          situation,
          mode,
          offerId: offerId || undefined,
        }),
      );
      set(result);
      edit(result.text);
    } catch (e) {
      notice(feedback(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="sales reveal coach">
      <section className="m6-hero">
        <span className="m6-kicker">
          <Headphones size={18} /> TRỢ LÝ TƯ VẤN
        </span>
        <h2>Khách đang cần gì?</h2>
        <p>
          Chọn tình huống chung. Tên khách, địa chỉ và hội thoại riêng không
          được dùng để tạo nháp.
        </p>
      </section>
      <section className="box sales-form">
        <fieldset className="coach-grid" disabled={busy}>
          {formats.map(([key, name, Icon]) => (
            <button
              type="button"
              key={key}
              aria-pressed={mode === key}
              onClick={() => {
                clear();
                setMode(key);
              }}
            >
              <Icon size={18} />
              {name}
            </button>
          ))}
        </fieldset>
        <label>
          Nhu cầu
          <select
            disabled={busy}
            value={topic}
            onChange={(e) => {
              clear();
              select("");
              choose(Number(e.target.value));
            }}
          >
            {topics.map(([id, title], i) => (
              <option key={id} value={i}>
                {title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Ưu đãi làm căn cứ
          <select
            value={offerId}
            disabled={busy}
            onChange={(e) => {
              clear();
              select(e.target.value);
            }}
          >
            <option value="">Chỉ gợi ý cách hỏi</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} · {money(o.priceVnd)} ·{" "}
                {o.regionScope === "ALL" ? "Mọi vùng" : o.regionScope}
              </option>
            ))}
          </select>
        </label>
        {catalog.error ? (
          <p role="alert">{feedback(catalog.error)}</p>
        ) : (
          !options.length &&
          catalog.data && (
            <small>
              Chưa có ưu đãi phù hợp. Kiểm tra thời hạn, xác minh và quyền công
              khai trong Kho kiến thức.
            </small>
          )
        )}
        <Button onClick={() => void draft()} disabled={busy}>
          {busy ? "Đang soạn…" : "Soạn lời tư vấn"}
        </Button>
      </section>
      {answer && (
        <section className="box sales-form reveal">
          <h2>
            {answer.provider === "GEMINI" ? "Nháp Gemini" : "Nháp theo mẫu"}
          </h2>
          {answer.source && (
            <a
              className="coach-source"
              href={answer.source.source}
              target="_blank"
              rel="noreferrer"
            >
              {answer.source.product} · Bản {answer.source.version} · Hết hạn{" "}
              {stamp(answer.source.validTo)} <ArrowUpRight size={17} />
            </a>
          )}
          <small>{answer.warning}</small>
          <label>
            Chỉnh sửa trước khi sử dụng
            <textarea
              rows={10}
              value={text}
              onChange={(e) => {
                notice("");
                edit(e.target.value);
              }}
            />
          </label>
          <Button
            disabled={!text.trim()}
            variant="soft"
            onClick={async () => {
              if (
                answer.source &&
                Date.parse(answer.source.validTo) <= Date.now()
              )
                return notice("Ưu đãi đã hết hạn. Hãy chọn lại.");
              try {
                await navigator.clipboard.writeText(text);
                notice("Đã sao chép nháp. Chưa gửi tin.");
              } catch {
                notice("Hãy chọn nội dung và sao chép thủ công.");
              }
            }}
          >
            <Copy size={17} />
            Sao chép nháp
          </Button>
        </section>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
export function PushCheck() {
  const [msg, show] = useState(
    "Chỉ kiểm tra quyền trên thiết bị. Lời nhắc hiện trong ứng dụng khi mở.",
  );
  async function check() {
    try {
      if (
        !window.isSecureContext ||
        !("Notification" in window) ||
        !("PushManager" in window) ||
        !("serviceWorker" in navigator)
      )
        return show(
          "Thiết bị chưa hỗ trợ. Trên iPhone, hãy thêm ứng dụng vào Màn hình chính rồi mở từ biểu tượng.",
        );
      const p =
        Notification.permission === "default"
          ? await Notification.requestPermission()
          : Notification.permission;
      show(
        p === "granted"
          ? "Đã cấp quyền. Chưa đăng ký nhận thông báo nền."
          : p === "denied"
            ? "Quyền đã bị từ chối. Bạn vẫn xem được lịch trong ứng dụng."
            : "Chưa cấp quyền. Bạn vẫn xem được lịch trong ứng dụng.",
      );
    } catch {
      show("Không kiểm tra được quyền. Lịch trong ứng dụng vẫn hoạt động.");
    }
  }
  return (
    <section className="box coach">
      <h2>Thông báo</h2>
      <small role="status">{msg}</small>
      <Button variant="soft" onClick={() => void check()}>
        Kiểm tra quyền thông báo
      </Button>
    </section>
  );
}
