import { useState } from "react";
import { localTime, stamp, sources, useReport } from "@/lib/sales";
import { Rewards } from "./rewards";
import { downloadReport, feedback } from "@/lib/api";
import { Button } from "../ui/button";
import { Download } from "lucide-react";
import { Waiting } from "./forms";
export function Report({ privateCrm }: { privateCrm: boolean }) {
  const [tab, switchTab] = useState(false),
    [busy, wait] = useState(false),
    [problem, warn] = useState("");
  const today = localTime().slice(0, 10);
  const [from, start] = useState(today.slice(0, 8) + "01");
  const [to, end] = useState(today);
  const [source, setSource] = useState("");
  const [area, setArea] = useState("");
  const { data, error } = useReport(from, to, source, area);
  const maximum = Math.max(
    1,
    ...(data?.days.flatMap((day) => [day.leads, day.visits]) ?? []),
  );
  return (
    <div className="sales reveal">
      <div className="facets">
        <button aria-pressed={!tab} onClick={() => switchTab(false)}>
          Tổng quan
        </button>
        <button aria-pressed={tab} onClick={() => switchTab(true)}>
          Mục tiêu & hoa hồng
        </button>
      </div>
      {tab ? (
        <Rewards />
      ) : (
        <>
          <section className="box">
            <div className="kpi-shortcuts" role="group" aria-label="Kỳ báo cáo">
              {[
                ["Hôm nay", today],
                [
                  "7 ngày",
                  new Date(Date.parse(today) - 6 * 86400000)
                    .toISOString()
                    .slice(0, 10),
                ],
                ["Tháng này", today.slice(0, 8) + "01"],
              ].map(([label, date]) => (
                <button
                  key={label}
                  aria-pressed={date === from && to === today}
                  onClick={() => {
                    start(date!);
                    end(today);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="period sales-form">
              <label>
                Từ ngày
                <input
                  type="date"
                  value={from}
                  max={to}
                  onChange={(e) => start(e.target.value)}
                />
              </label>
              <label>
                Đến ngày
                <input
                  type="date"
                  value={to}
                  min={from}
                  max={today}
                  onChange={(e) => end(e.target.value)}
                />
              </label>
              <label>
                Nguồn cơ hội
                <select
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                >
                  <option value="">Mọi nguồn</option>
                  {Object.entries(sources).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              {!privateCrm && (
                <label>
                  Khu khảo sát
                  <select
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                  >
                    <option value="">Mọi khu</option>
                    {area && !data?.areas.some((row) => row.id === area) && (
                      <option value={area}>
                        {data ? "Khu đã xóa" : "Đang tải…"}
                      </option>
                    )}
                    {data?.areas.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {(source || area) && (
              <p className="kpi-note">
                Nguồn lọc cơ hội, lắp đặt, hoa hồng và lịch hẹn.{" "}
                {privateCrm
                  ? "Lượt gặp tính từ trao đổi trực tiếp."
                  : "Khu lọc lượt ghé và điểm tiếp cận."}{" "}
                Bài đăng tính theo ngày.
              </p>
            )}
          </section>
          {!from || !to ? (
            <p>Chọn đủ hai ngày.</p>
          ) : from > to ||
            Date.parse(to) - Date.parse(from) > 365 * 86400000 ? (
            <p role="alert">Chọn khoảng thời gian hợp lệ, tối đa 366 ngày.</p>
          ) : error || !data ? (
            <Waiting error={error} />
          ) : (
            <>
              <div className="sales-bar">
                <small>5 trang tính · Không có thông tin liên hệ</small>
                <Button
                  disabled={busy}
                  onClick={async () => {
                    wait(true);
                    warn("");
                    try {
                      await downloadReport({
                        from,
                        to,
                        source: source || undefined,
                        territoryId: area || undefined,
                      });
                    } catch (e) {
                      warn(feedback(e));
                    } finally {
                      wait(false);
                    }
                  }}
                >
                  <Download size={18} />
                  {busy ? "Đang xuất…" : "Xuất báo cáo Excel"}
                </Button>
              </div>
              {problem && <p role="alert">{problem}</p>}
              <section className="box summary">
                <h2>Tỷ lệ chuyển đổi</h2>
                <strong className="percent">
                  {data.conversion === null
                    ? "N/A"
                    : (data.conversion * 100).toLocaleString("vi-VN", {
                        maximumFractionDigits: 1,
                      }) + "%"}
                </strong>
                <p>
                  {data.converted}/{data.leads} cơ hội tạo trong kỳ đã từng đăng
                  ký hoặc lắp đặt.
                </p>
                <small>Chốt lúc {stamp(data.cutoff)} · Giờ Việt Nam</small>
              </section>
              <section className="box">
                <h2>Kết quả trong kỳ</h2>
                {Object.entries({
                  "Cơ hội mới": data.leads,
                  "Bài đã xác nhận thủ công": data.published,
                  "Đã lắp đặt": data.installed,
                  [privateCrm ? "Lượt gặp mặt" : "Lượt ghé"]: data.visits,
                  [privateCrm ? "Khách đã gặp" : "Điểm đã tiếp cận"]:
                    data.reached,
                  "Hẹn hoàn thành": data.done,
                }).map(([label, n]) => (
                  <div className="sale-row" key={label}>
                    <span>{label}</span>
                    <b>{n}</b>
                  </div>
                ))}
              </section>
              <section className="box">
                <h2>Chuyển đổi theo nguồn đầu tiên</h2>
                {data.sources
                  .filter((row) => !source || row.source === source)
                  .map((row) => (
                    <div key={row.source} className="sale-row">
                      <span>{sources[row.source]}</span>
                      <progress
                        max={row.total || 1}
                        value={row.converted}
                        aria-label={sources[row.source]}
                      />
                      <b>
                        {row.converted}/{row.total}
                      </b>
                    </div>
                  ))}
              </section>
              <section className="box">
                <h2>Ngày có hoạt động</h2>
                {!data.days.length && <p>Chưa có lượt ghé hoặc cơ hội mới.</p>}
                <div className="kpi-days">
                  {data.days.map((row) => (
                    <div className="kpi-day" key={row.date}>
                      <time dateTime={row.date}>
                        {row.date.split("-").reverse().join("/")}
                      </time>
                      <label>
                        {privateCrm ? "Lượt gặp" : "Lượt ghé"}{" "}
                        <progress value={row.visits} max={maximum} />
                        <b>{row.visits}</b>
                      </label>
                      <label>
                        Cơ hội <progress value={row.leads} max={maximum} />
                        <b>{row.leads}</b>
                      </label>
                    </div>
                  ))}
                </div>
              </section>
              {!privateCrm && (
                <section className="box">
                  <h2>Lượt ghé theo khu</h2>
                  {!data.visits && <p>Chưa có lượt ghé trong kỳ.</p>}
                  {data.areas
                    .filter((row) => row.visits)
                    .map((row) => (
                      <div key={row.id} className="sale-row">
                        <span>{row.name}</span>
                        <progress
                          aria-label={row.name}
                          max={data.visits}
                          value={row.visits}
                        />
                        <b>{row.visits}</b>
                      </div>
                    ))}
                </section>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
