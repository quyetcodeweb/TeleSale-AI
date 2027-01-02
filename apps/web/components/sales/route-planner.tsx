import { useState } from "react";
import { ArrowDown, ArrowUp, Route, LocateFixed } from "lucide-react";
import type { Pin, Position } from "./customer-map";
import { localRoute } from "@/lib/route";
import { Button } from "../ui/button";

export function RoutePlanner({
  pins,
  fix,
  open,
  ids,
  setIds,
}: {
  pins: Pin[];
  fix?: Position;
  open: (id: string) => void;
  ids: string[];
  setIds: (v: string[]) => void;
}) {
  const [active, toggle] = useState(false),
    [times, schedule] = useState<Record<string, string>>({});
  const lookup = new Map(pins.map((p) => [p.id, p]));
  const stops = ids.flatMap((id) => lookup.get(id) ?? []);
  const legs = stops.map((p, i) => {
    const prev = i ? stops[i - 1] : fix;
    return prev ? localRoute.distance(prev, p) : 0;
  });
  const length = (m: number) =>
    m < 1000
      ? Math.round(m) + " m"
      : (m / 1000).toLocaleString("vi-VN", { maximumFractionDigits: 2 }) +
        " km";
  function move(i: number, step: number) {
    const next = stops.map((p) => p.id);
    const id = next.splice(i, 1)[0]!;
    next.splice(i + step, 0, id);
    setIds(next);
  }
  return (
    <div className="trip">
      <Button
        variant="soft"
        aria-expanded={active}
        onClick={() => toggle(!active)}
      >
        <Route size={18} />
        {active ? "Thu gọn tuyến" : "Lập tuyến ghé"}
        {stops.length ? " · " + stops.length : ""}
      </Button>
      {active && (
        <div className="coach reveal">
          <div className="trip-overview">
            <small>
              <LocateFixed size={16} />
              {fix
                ? "Từ vị trí GPS hiện tại"
                : "Từ ghim đầu · Bấm GPS để lấy vị trí"}
            </small>
            <strong>{length(legs.reduce((a, b) => a + b, 0))}</strong>
            <span>Đường chim bay · Chưa tính đường đi thực tế</span>
          </div>
          <small>
            Ưu tiên ngày ghé, giờ hẹn rồi đến điểm gần nhất. Giờ nhập và thứ tự
            chỉ giữ trên máy khi mở bản đồ. Đổi bộ lọc sẽ xóa tuyến.
          </small>
          <div className="sales-actions">
            <Button
              variant="soft"
              onClick={() => setIds(pins.map((p) => p.id))}
            >
              Chọn tất cả
            </Button>
            <Button
              variant="soft"
              onClick={() => {
                setIds([]);
                schedule({});
              }}
            >
              Bỏ chọn
            </Button>
          </div>
          {pins.map((p) => (
            <label className="trip-check" key={p.id}>
              <input
                type="checkbox"
                checked={ids.includes(p.id)}
                onChange={(e) =>
                  setIds(
                    e.target.checked
                      ? [...ids, p.id]
                      : ids.filter((id) => id !== p.id),
                  )
                }
              />
              {p.label}{" "}
              {p.visitOn && " · " + p.visitOn.split("-").reverse().join("/")}
            </label>
          ))}
          <Button
            disabled={stops.length < 2}
            onClick={() => setIds(localRoute.order(stops, times, fix))}
          >
            Gợi ý thứ tự
          </Button>
          {stops.map((p, i) => (
            <div className="trip-stop" key={p.id}>
              <button onClick={() => open(p.id)}>
                <b>
                  {i + 1}. {p.label}
                </b>
                <small>
                  {i || fix ? length(legs[i]!) + " từ điểm trước" : "Điểm đầu"}{" "}
                  · Xem ghim
                </small>
              </button>
              <div>
                <input
                  aria-label={"Giờ hẹn " + p.label}
                  type="time"
                  value={times[p.id] ?? ""}
                  onChange={(e) =>
                    schedule({ ...times, [p.id]: e.target.value })
                  }
                />
                <button
                  aria-label={"Lên " + p.label}
                  disabled={!i}
                  onClick={() => move(i, -1)}
                >
                  <ArrowUp size={18} />
                </button>
                <button
                  aria-label={"Xuống " + p.label}
                  disabled={i === stops.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown size={18} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
