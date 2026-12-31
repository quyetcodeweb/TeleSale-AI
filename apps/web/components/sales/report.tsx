import { useState } from "react";
import { localTime, stamp, sources, useReport } from "@/lib/sales";
import { Waiting } from "./forms";
export function Report() {
  const today = localTime().slice(0, 10);
  const [from, start] = useState(today.slice(0, 8) + "01");
  const [to, end] = useState(today);
  const { data, error } = useReport(from, to);
  return (
    <div className="sales reveal">
      <section className="box">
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
        </div>
      </section>
      {!from || !to ? (
        <p>Chọn đủ hai ngày.</p>
      ) : error || !data ? (
        <Waiting error={error} />
      ) : (
        <>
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
              {data.converted}/{data.leads} cơ hội tạo trong kỳ đã từng đăng ký
              hoặc lắp đặt.
            </p>
            <small>Chốt lúc {stamp(data.cutoff)} · Giờ Việt Nam</small>
          </section>
          <section className="box">
            <h2>Kết quả trong kỳ</h2>
            {Object.entries({
              "Cơ hội mới": data.leads,
              "Bài đã xác nhận thủ công": data.published,
              "Đã lắp đặt": data.installed,
              "Lượt ghé": data.visits,
              "Điểm đã tiếp cận": data.reached,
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
            {data.sources.map((row) => (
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
        </>
      )}
    </div>
  );
}
