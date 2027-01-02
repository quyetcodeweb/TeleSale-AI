import { useEffect, useRef, useState } from "react";
import { bestPosition, coarse } from "@/lib/position";
import { SatelliteSwitch } from "./satellite";
import { codes, potential, visitResults } from "@/lib/sales";
import type { Map as GLMap } from "maplibre-gl";
import { LocateFixed, UserRoundPlus, Scan } from "lucide-react";
import { z } from "zod";

import { Button } from "../ui/button";

export const coordinate = z.object({
  lat: z.number().min(-85.051128).max(85.051128),
  lng: z.number().min(-180).max(180),
});
export type Position = z.infer<typeof coordinate>;
export const marker = coordinate.extend({
  id: z.uuid(),
  label: z.string(),
  visitOn: z.iso.date().optional(),
  potential: codes(potential).optional(),
  result: codes(visitResults).optional(),
});
export type Pin = z.infer<typeof marker>;
const coordinates = (p: Position): [number, number] => [p.lng, p.lat];
const empty: Pin[] = [];
export function CustomerMap({
  point,
  pick,
  pins = empty,
  itinerary,
  reportFix,
  atlas = false,
  create,
  focus,
  clear,
  open,
}: {
  point?: Position;
  pick?: (p?: Position) => void;
  pins?: Pin[];
  itinerary?: string[];
  reportFix?: (p?: Position) => void;
  atlas?: boolean;
  create?: (p: Position) => void;
  focus?: Pin;
  clear?: () => void;
  open?: (id: string) => void;
}) {
  const canvas = useRef<HTMLDivElement>(null);
  const [map, ready] = useState<GLMap>();
  const [manual, enter] = useState("");
  const [error, warn] = useState("");
  const [busy, locating] = useState(false);
  const [fix, locate] = useState<Position & { accuracy: number }>();
  useEffect(() => {
    reportFix?.(fix);
  }, [fix, reportFix]);
  const stopGPS = useRef<() => void>(() => {});
  const [initial] = useState(() => point);
  const fitted = useRef(false);
  useEffect(() => {
    if (map && focus) {
      fitted.current = true;
      map.jumpTo({
        center: coordinates(focus),
        zoom: Math.max(16, map.getZoom()),
      });
    }
  }, [map, focus]);
  const [retry, reload] = useState(0);
  const [loading, loadingMap] = useState(true);
  const [mapError, mapProblem] = useState("");
  const pickRef = useRef(pick);
  useEffect(() => {
    pickRef.current = pick;
  }, [pick]);
  useEffect(() => {
    let disposed = false,
      instance: GLMap | undefined;
    const cancel = () => {
      stopGPS.current();
    };
    const clear = () => {
      cancel();
      locate(undefined);
      locating(false);
    };
    document.addEventListener("visibilitychange", clear);
    void import("maplibre-gl")
      .then((gl) => {
        if (disposed || !canvas.current) return;
        gl.setWorkerUrl(
          "/_next/static/maplibre-" +
            gl.getVersion() +
            "/maplibre-gl-worker.mjs",
        );
        instance = new gl.Map({
          container: canvas.current,
          center: initial ? coordinates(initial) : [106.2, 16.3],
          zoom: initial ? 16 : 4,
          style: {
            version: 8,
            sources: {
              osm: {
                type: "raster",
                tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
                tileSize: 256,
                maxzoom: 19,
              },
            },
            layers: [{ id: "osm", type: "raster", source: "osm" }],
          },
          maxZoom: 19,
          attributionControl: false,
          dragRotate: false,
          pitchWithRotate: false,
          fadeDuration: 0,
          renderWorldCopies: false,
        });
        instance.addControl(
          new gl.NavigationControl({ showCompass: false }),
          "top-right",
        );
        instance.on("error", (event) => {
          if ("sourceId" in event && event.sourceId && event.sourceId !== "osm")
            return;
          if (!disposed) {
            loadingMap(false);
            mapProblem(
              "Chưa tải được nền OpenStreetMap. Hãy kiểm tra kết nối.",
            );
          }
        });
        instance.once("load", () => {
          if (!disposed) loadingMap(false);
        });
        instance.on("click", (e) => {
          const parsed = coordinate.safeParse({
            lat: +e.lngLat.lat.toFixed(6),
            lng: +e.lngLat.lng.toFixed(6),
          });
          if (parsed.success) {
            cancel();
            locating(false);
            fitted.current = true;
            pickRef.current?.(parsed.data);
          }
        });
        ready(instance);
      })
      .catch(() => {
        if (!disposed) {
          loadingMap(false);
          mapProblem(
            "Trình duyệt chưa mở được bản đồ. Kiểm tra WebGL hoặc thử lại.",
          );
        }
      });
    return () => {
      disposed = true;
      cancel();
      document.removeEventListener("visibilitychange", clear);
      instance?.remove();
    };
  }, [initial, retry]);
  useEffect(() => {
    if (!map) return;
    let disposed = false;
    const cleanup: (() => void)[] = [];
    void import("maplibre-gl").then((gl) => {
      if (disposed) return;
      if (!fitted.current && pins.length > 0 && !fix && !point) {
        fitted.current = true;
        if (pins.length === 1)
          map.jumpTo({ center: coordinates(pins[0]!), zoom: 16 });
        else
          map.fitBounds(
            pins.reduce(
              (b, p) => b.extend(coordinates(p)),
              new gl.LngLatBounds(),
            ),
            { maxZoom: 16, padding: 44, duration: 0 },
          );
      }
      const add = (p: Position, color: string, label: string) => {
        const m = new gl.Marker({ color }).setLngLat(coordinates(p)).addTo(map);
        const el = m.getElement();
        el.title = label;
        el.setAttribute("aria-label", label);

        cleanup.push(() => m.remove());
      };
      if (fix) {
        const dot = document.createElement("div");
        dot.className = "atlas-fix";
        dot.setAttribute("aria-label", "Vị trí của tôi");
        const circle = document.createElement("span");
        dot.append(circle);
        const scale = () => {
          const diameter =
            (fix.accuracy * 2 * 512 * 2 ** map.getZoom()) /
            (40075016.69 * Math.cos((fix.lat * Math.PI) / 180));
          circle.style.width = circle.style.height =
            Math.min(5000, diameter) + "px";
        };
        scale();
        map.on("zoom", scale);
        const gps = new gl.Marker({ element: dot, anchor: "center" })
          .setLngLat(coordinates(fix))
          .addTo(map);
        cleanup.push(() => {
          map.off("zoom", scale);
          gps.remove();
        });
      }
      if (point) add(point, "#d34b22", "Ghim khách");
      for (const p of pins) {
        const button = document.createElement("button");
        button.type = "button";
        button.className =
          "atlas-pin" +
          (p.visitOn ? " planned" : p.potential === "YES" ? " warm" : "") +
          (focus?.id === p.id ? " chosen" : "");
        button.setAttribute(
          "aria-label",
          p.label +
            (p.visitOn
              ? " · Hẹn " + p.visitOn
              : p.potential === "YES"
                ? " · Tiềm năng"
                : ""),
        );
        const badge = document.createElement("span");
        const rank = itinerary?.indexOf(p.id) ?? -1;
        badge.textContent =
          rank >= 0
            ? String(rank + 1)
            : p.visitOn
              ? p.visitOn.slice(-2)
              : p.potential === "YES"
                ? "★"
                : "•";
        button.append(badge);
        button.onclick = (e) => {
          e.stopPropagation();
          open?.(p.id);
        };
        const m = new gl.Marker({ element: button, anchor: "bottom" })
          .setLngLat(coordinates(p))
          .addTo(map);
        cleanup.push(() => m.remove());
      }
    });
    return () => {
      disposed = true;
      cleanup.forEach((f) => f());
    };
  }, [map, point, fix, pins, open, focus, itinerary]);
  useEffect(() => {
    if (!fix) return;
    map?.jumpTo({
      center: coordinates(fix),
      zoom:
        fix.accuracy > coarse
          ? Math.min(
              16,
              Math.max(5, Math.floor(Math.log2(8000000 / fix.accuracy))),
            )
          : 17,
    });
    const timer = setTimeout(() => locate(undefined), 60000);
    return () => clearTimeout(timer);
  }, [map, fix]);
  function gps(addHere = false) {
    stopGPS.current();
    if (!navigator.geolocation) {
      warn("GPS không khả dụng.");
      return;
    }
    warn("");
    locating(true);
    locate(undefined);
    stopGPS.current = bestPosition(navigator.geolocation, (pos, denied) => {
      locating(false);
      if (document.hidden) return;
      if (!pos) {
        warn(
          denied
            ? "Hãy cho phép vị trí chính xác trong cài đặt trình duyệt."
            : "Không lấy được GPS. Hãy ra chỗ thoáng hoặc chọn ghim trên bản đồ.",
        );
        return;
      }
      clear?.();
      fitted.current = true;
      locate({ ...pos, accuracy: Math.ceil(pos.accuracy) });
      if (addHere && pos.accuracy <= coarse)
        create?.({ lat: pos.lat, lng: pos.lng });
    });
  }
  return (
    <section className={"grid gap-3 min-w-0" + (focus ? " is-focused" : "")}>
      <div className="field-map" aria-busy={loading}>
        {loading && (
          <span className="map-problem atlas-loading" role="status">
            Đang tải OpenStreetMap…
          </span>
        )}
        <div
          ref={canvas}
          className="field-canvas"
          aria-label="Bản đồ vị trí khách"
        />
        {map && atlas && pins.length > 0 && (
          <button
            type="button"
            className="atlas-fit"
            aria-label="Xem tất cả ghim đang lọc"
            title="Xem tất cả ghim đang lọc"
            onClick={() => {
              stopGPS.current();
              locating(false);
              clear?.();
              fitted.current = true;
              const first = pins[0]!;
              const bounds: [number, number, number, number] = [
                first.lng,
                first.lat,
                first.lng,
                first.lat,
              ];
              for (const p of pins) {
                bounds[0] = Math.min(bounds[0], p.lng);
                bounds[1] = Math.min(bounds[1], p.lat);
                bounds[2] = Math.max(bounds[2], p.lng);
                bounds[3] = Math.max(bounds[3], p.lat);
              }
              if (pins.length === 1)
                map.jumpTo({ center: coordinates(first), zoom: 16 });
              else
                map.fitBounds(bounds, {
                  maxZoom: 16,
                  padding: 54,
                  duration: 350,
                });
            }}
          >
            <Scan size={20} />
          </button>
        )}
        {map && <SatelliteSwitch map={map} target={focus ?? point ?? fix} />}
        <a
          className="map-label"
          target="_blank"
          rel="noreferrer"
          href="https://www.openstreetmap.org/copyright"
        >
          © OpenStreetMap contributors
        </a>
      </div>
      {mapError && (
        <div role="alert">
          <p>{mapError}</p>
          <Button
            type="button"
            variant="soft"
            onClick={() => {
              fitted.current = false;
              ready(undefined);
              mapProblem("");
              loadingMap(true);
              reload((n) => n + 1);
            }}
          >
            Tải lại bản đồ
          </Button>
        </div>
      )}
      {pick && !atlas && (
        <details>
          <summary>Nhập tọa độ thủ công</summary>
          <label>
            Vĩ độ, kinh độ
            <input
              autoComplete="off"
              value={manual}
              onChange={(e) => enter(e.target.value)}
              placeholder="Vĩ độ, kinh độ"
            />
          </label>
          <Button
            type="button"
            variant="soft"
            onClick={() => {
              const values = manual.split(",").map((x) => x.trim());
              const pos = coordinate.safeParse({
                lat: Number(values[0]),
                lng: Number(values[1]),
              });
              if (
                values.length !== 2 ||
                !values.every((v) => /^-?\d+(\.\d{1,6})?$/.test(v)) ||
                !pos.success
              ) {
                warn(
                  "Nhập vĩ độ và kinh độ, ngăn cách bằng dấu phẩy, tối đa 6 chữ số thập phân.",
                );
                return;
              }
              pick(pos.data);
              warn("");
              enter("");
              map?.jumpTo({ center: coordinates(pos.data), zoom: 16 });
            }}
          >
            Đặt ghim
          </Button>
        </details>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="sales-actions">
        <Button
          type="button"
          variant="soft"
          disabled={busy}
          onClick={() => gps()}
        >
          <LocateFixed size={18} />
          {busy ? "Đang đo GPS · tối đa 12 giây" : "Vị trí của tôi"}
        </Button>
        {atlas &&
          create &&
          !focus &&
          (point || !fix || fix.accuracy <= coarse) && (
            <Button
              type="button"
              disabled={busy}
              onClick={() => {
                if (point) create(point);
                else if (fix) create({ lat: fix.lat, lng: fix.lng });
                else gps(true);
              }}
            >
              <UserRoundPlus size={18} />
              {point || fix ? "Thêm khách tại đây" : "Thêm tại GPS"}
            </Button>
          )}
        {fix && fix.accuracy <= coarse && pick && !atlas && (
          <Button
            type="button"
            onClick={() => pick({ lat: fix.lat, lng: fix.lng })}
          >
            Dùng vị trí này làm ghim
          </Button>
        )}
      </div>
      {fix && fix.accuracy > coarse && (
        <p
          role="alert"
          className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-950"
        >
          Sai số lớn. Bật vị trí chính xác, thử lại ngoài trời hoặc chạm đúng
          nhà trên bản đồ để đặt ghim.
        </p>
      )}
      {fix && (
        <p role="status">
          Vị trí máy · {fix.lat}, {fix.lng} · ±{fix.accuracy} m · Chỉ hiện 60
          giây
        </p>
      )}
      {atlas ? (
        <small>
          {point
            ? "Đang chọn ghim cam. Chạm lại để đổi vị trí."
            : fix
              ? "Chấm xanh là vị trí máy. Chạm bản đồ để chỉnh."
              : "Chạm bản đồ để đặt ghim hoặc dùng vị trí của tôi."}
        </small>
      ) : (
        <small>
          {pick ? "Chạm bản đồ để đặt ghim khách. " : ""}Màu xanh là vị trí máy,
          màu cam là ghim khách. GPS không tự lưu.
        </small>
      )}
    </section>
  );
}
