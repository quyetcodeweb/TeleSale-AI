import { useEffect, useState } from "react";
import type { AddressHint } from "@/lib/nearby-street";
import type { Position } from "./customer-map";
export function StreetHint({
  point,
  suggest,
  apply,
}: {
  point: Position;
  suggest: (text: string) => void;
  apply: (text: string) => void;
}) {
  const [hint, show] = useState<AddressHint>();
  const [message, set] = useState("Đang tìm tên đường gần ghim…");
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { nearbyStreet } = await import("@/lib/nearby-street");
        const value = await nearbyStreet(
          point,
          AbortSignal.any([controller.signal, AbortSignal.timeout(9000)]),
        );
        if (controller.signal.aborted) return;
        if (!value) {
          set("Chưa tìm thấy đường gần ghim. Anh có thể nhập địa chỉ.");
          return;
        }
        show(value);
        const [first, second] = value.streets;
        if (
          first &&
          first.meters <= 35 &&
          (!second || second.meters - first.meters > 8)
        )
          suggest(first.street);
      } catch {
        if (!controller.signal.aborted)
          set("Không tải được tên đường. Hãy nhập địa chỉ.");
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [point, suggest]);
  return (
    <div className="street-hint">
      <span role="status">
        {hint
          ? "Chọn đường gần ghim. Kiểm tra lại số nhà và phường/xã."
          : message}
      </span>
      {hint?.house && (
        <span>Số nhà gần nhất theo bản đồ · {hint.house} (cần xác nhận)</span>
      )}
      {hint?.streets.map(({ street, meters }) => (
        <button
          className="rounded-2xl bg-white text-left"
          key={street}
          type="button"
          onClick={() => apply(street)}
        >
          {street} · {meters} m
        </button>
      ))}
      <small>
        <a href="https://openfreemap.org" target="_blank" rel="noreferrer">
          OpenFreeMap
        </a>{" "}
        ·{" "}
        <a href="https://openmaptiles.org" target="_blank" rel="noreferrer">
          © OpenMapTiles
        </a>{" "}
        ·{" "}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
        >
          © OpenStreetMap
        </a>
      </small>
    </div>
  );
}
