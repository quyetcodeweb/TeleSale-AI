"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Headphones,
  Wifi,
  Tv,
  Camera,
} from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { call, feedback, write } from "@/lib/api";

const kinds = {
  INTERNET: { icon: Wifi, title: "Internet" },
  TV: { icon: Tv, title: "Truyền hình" },
  CAMERA: { icon: Camera, title: "Camera" },
};
const landing = z.object({
  trial: z.literal(true),
  noticeVersion: z.literal("LOCAL-SELF-v1"),
  services: z.array(z.enum(["INTERNET", "TV", "CAMERA"])),
});
export default function Consult() {
  const [info, set] = useState<z.infer<typeof landing>>(),
    [failed, fail] = useState(false),
    [error, warn] = useState(""),
    [done, finish] = useState(false),
    [busy, wait] = useState(false);
  const key = useRef(""),
    src = useRef("");
  useEffect(() => {
    src.current = new URLSearchParams(location.search).get("src") ?? "";
    if (!/^[\w-]{24}$/.test(src.current)) {
      fail(true);
      return;
    }
    void call("/public/landing?src=" + src.current)
      .then((value) => set(landing.parse(value)))
      .catch(() => fail(true));
  }, []);
  return (
    <main className="consult">
      <section className="consult-hero">
        <div className="m6-kicker">
          <Headphones size={19} />
          TƯ VẤN DỊCH VỤ
        </div>
        <h1>{done ? "Đã nhận yêu cầu" : "Bạn muốn tìm hiểu dịch vụ nào?"}</h1>
        <p>
          {done
            ? "Yêu cầu đã được lưu để người tư vấn xem xét."
            : "Chọn một dịch vụ để được tư vấn theo khu vực."}
        </p>
      </section>
      <section className="glass consult-panel">
        {done ? (
          <div className="m6-empty" role="status">
            <CheckCircle2 size={42} />
            Cảm ơn bạn đã đăng ký.
          </div>
        ) : failed ? (
          <p role="alert">
            Liên kết chưa hoạt động hoặc đã hết hạn. Vui lòng kiểm tra lại.
          </p>
        ) : !info ? (
          <p role="status">Đang mở trang tư vấn…</p>
        ) : !info.services.length ? (
          <p>Chưa có dịch vụ đã xác minh và cho phép hiển thị công khai.</p>
        ) : (
          <form
            className="sales-form"
            inert={busy}
            aria-busy={busy}
            onChange={() => {
              key.current = "";
            }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              wait(true);
              warn("");
              const form = new FormData(e.currentTarget);
              key.current ||= crypto.randomUUID();
              try {
                const result = await write("/public/leads", {
                  requestKey: key.current,
                  src: src.current,
                  name: form.get("name"),
                  phone: form.get("phone"),
                  region: form.get("region"),
                  service: form.get("service"),
                  consent: form.has("consent"),
                  noticeVersion: info.noticeVersion,
                  website: form.get("website"),
                });
                z.object({ received: z.literal(true) }).parse(result);
                finish(true);
              } catch (e) {
                warn(feedback(e));
              } finally {
                wait(false);
              }
            }}
          >
            <div className="m6-notice">
              Thử trên máy · Chỉ dùng tên và số mô phỏng. Không nhập thông tin
              thật.
            </div>
            <fieldset className="service-picks">
              <legend className="sr-only">Dịch vụ quan tâm</legend>
              {info.services.map((k, i) => {
                const { icon: Icon, title } = kinds[k];
                return (
                  <label key={k}>
                    <input
                      type="radio"
                      name="service"
                      value={k}
                      defaultChecked={!i}
                      required
                      className="sr-only"
                    />
                    <Icon size={24} />
                    {title}
                  </label>
                );
              })}
            </fieldset>
            <label>
              Họ tên thử
              <input
                required
                name="name"
                pattern="Khách mẫu [0-9]{1,6}"
                placeholder="Khách mẫu 123"
                maxLength={16}
                autoComplete="off"
              />
            </label>
            <label>
              Điện thoại thử
              <input
                required
                name="phone"
                inputMode="numeric"
                pattern="0000[0-9]{6}"
                placeholder="0000123456"
                maxLength={10}
                autoComplete="off"
              />
            </label>
            <label>
              Khu vực
              <select name="region" required defaultValue="">
                <option value="" disabled>
                  Chọn vùng
                </option>
                <option value="NORTH">Miền Bắc</option>
                <option value="CENTRAL">Miền Trung</option>
                <option value="SOUTH">Miền Nam</option>
              </select>
            </label>
            <input name="website" hidden tabIndex={-1} autoComplete="off" />
            <small>
              Thông tin được lưu trên máy thử để người tư vấn xem xét, gọi lại
              về dịch vụ đã chọn và xử lý yêu cầu xóa. Không sử dụng để quảng
              cáo.
            </small>
            <label className="tick">
              <input type="checkbox" name="consent" required />
              Tôi đăng ký cho mình và đồng ý lưu thông tin để được gọi tư vấn.
            </label>
            {error && <p role="alert">{error}</p>}
            <Button disabled={busy} type="submit">
              {busy ? "Đang gửi…" : "Gửi yêu cầu"}
              <ArrowRight size={17} />
            </Button>
          </form>
        )}
      </section>
    </main>
  );
}
