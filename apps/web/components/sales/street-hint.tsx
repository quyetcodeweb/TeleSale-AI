import { useEffect, useState } from "react";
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
  const [hint, show] = useState<{ street: string; meters: number }>();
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
        suggest(value.street);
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
          ? "Gần " +
            hint.street +
            " · khoảng " +
            hint.meters +
            " m. Kiểm tra số nhà, phường/xã."
          : message}
      </span>
      {hint && (
        <button type="button" onClick={() => apply(hint.street)}>
          Dùng tên đường
        </button>
      )}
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
