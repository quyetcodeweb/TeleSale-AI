import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Map as GLMap } from "maplibre-gl";
import { MapPin, LocateFixed, ChevronRight } from "lucide-react";
import { z } from "zod";
import { call, feedback } from "@/lib/api";
import { Button } from "../ui/button";

export const coordinate = z.object({
  lat: z.number().min(-85.051128).max(85.051128),
  lng: z.number().min(-180).max(180),
});
export type Position = z.infer<typeof coordinate>;
const marker = coordinate.extend({ id: z.uuid(), label: z.string() });
type Pin = z.infer<typeof marker>;
const coordinates = (p: Position): [number, number] => [p.lng, p.lat];
const empty: Pin[] = [];
export function CustomerMap({
  point,
  pick,
  pins = empty,
  open,
}: {
  point?: Position;
  pick?: (p?: Position) => void;
  pins?: Pin[];
  open?: (id: string) => void;
}) {
  const canvas = useRef<HTMLDivElement>(null);
  const [map, ready] = useState<GLMap>();
  const [manual, enter] = useState("");
  const [error, warn] = useState("");
  const [busy, locating] = useState(false);
  const [fix, locate] = useState<Position & { accuracy: number }>();
  const request = useRef(0);
  const [initial] = useState(() => point);
  const [retry, reload] = useState(0);
  const [loading, loadingMap] = useState(true);
  const [mapError, mapProblem] = useState("");
  const fitted = useRef(false);
  const pickRef = useRef(pick);
  useEffect(() => {
    pickRef.current = pick;
  }, [pick]);
  useEffect(() => {
    let disposed = false,
      instance: GLMap | undefined;
    const cancel = () => {
      request.current++;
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
        instance.on("error", () => {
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
          if (parsed.success) pickRef.current?.(parsed.data);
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
      const add = (
        p: Position,
        color: string,
        label: string,
        activate?: () => void,
      ) => {
        const m = new gl.Marker({ color }).setLngLat(coordinates(p)).addTo(map);
        const el = m.getElement();
        el.title = label;
        el.setAttribute("aria-label", label);
        if (activate)
          el.onclick = (e) => {
            e.stopPropagation();
            activate();
          };
        cleanup.push(() => m.remove());
      };
      if (fix) add(fix, "#2563eb", "Vị trí của tôi");
      if (point) add(point, "#d34b22", "Ghim khách");
      for (const p of pins) add(p, "#d34b22", p.label, () => open?.(p.id));
    });
    return () => {
      disposed = true;
      cleanup.forEach((f) => f());
    };
  }, [map, point, fix, pins, open]);
  useEffect(() => {
    if (!fix) return;
    map?.jumpTo({ center: coordinates(fix), zoom: 17 });
    const timer = setTimeout(() => locate(undefined), 60000);
    return () => clearTimeout(timer);
  }, [map, fix]);
  function gps() {
    const id = ++request.current;
    if (!navigator.geolocation) {
      warn("GPS không khả dụng.");
      return;
    }
    warn("");
    locating(true);
    locate(undefined);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (id !== request.current || document.hidden) return;
        locating(false);
        const pos = coordinate.safeParse({
          lat: +coords.latitude.toFixed(6),
          lng: +coords.longitude.toFixed(6),
        });
        if (!pos.success) {
          warn("GPS ngoài vùng hiển thị.");
          return;
        }
        locate({ ...pos.data, accuracy: Math.ceil(coords.accuracy) });
      },
      () => {
        if (request.current === id) {
          locating(false);
          warn(
            "Không lấy được GPS. Kiểm tra quyền vị trí hoặc chọn điểm trên bản đồ.",
          );
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 },
    );
  }
  return (
    <section className="grid gap-3 min-w-0">
      <div className="field-map" aria-busy={loading}>
        {loading && (
          <span className="map-problem" role="status">
            Đang tải OpenStreetMap…
          </span>
        )}
        <div
          ref={canvas}
          className="field-canvas"
          aria-label="Bản đồ vị trí khách"
        />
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
      {pick && (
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
        <Button type="button" variant="soft" disabled={busy} onClick={gps}>
          <LocateFixed size={18} />
          {busy ? "Đang định vị…" : "Vị trí của tôi"}
        </Button>
        {fix && pick && (
          <Button
            type="button"
            onClick={() => pick({ lat: fix.lat, lng: fix.lng })}
          >
            Dùng vị trí này làm ghim
          </Button>
        )}
      </div>
      {fix && (
        <p role="status">
          Vị trí máy · {fix.lat}, {fix.lng} · ±{fix.accuracy} m · Chỉ hiện 60
          giây
        </p>
      )}
      <small>
        {pick ? "Chạm bản đồ để đặt ghim khách. " : ""}Màu xanh là vị trí máy,
        màu cam là ghim khách. GPS không tự lưu.
      </small>
    </section>
  );
}

export function CustomerAtlas({
  open,
  canRead,
}: {
  open: (id: string) => void;
  canRead: boolean;
}) {
  const pins = useQuery({
    enabled: canRead,
    queryKey: ["sales", "pins"],
    queryFn: async () => marker.array().parse(await call("/contacts/pins")),
    gcTime: 0,
  });
  const rows = canRead && !pins.error ? (pins.data ?? empty) : empty;
  return (
    <div className="sales reveal customer-atlas">
      <section className="box grid gap-2">
        <h2>
          Vị trí khách hàng
          {canRead && pins.data && !pins.error ? " · " + rows.length : ""}
        </h2>
        <CustomerMap pins={rows} open={open} />
        <small>
          OpenStreetMap tải nền theo vùng đang xem. Tên khách và ghim không gửi
          cho nhà cung cấp.
        </small>
      </section>
      <section className="box">
        {!canRead ? (
          <p>Chưa xác nhận quyền xem ghim. Bản đồ vẫn dùng được.</p>
        ) : pins.error ? (
          <div role="alert">
            <p>{feedback(pins.error)}</p>
            <Button onClick={() => void pins.refetch()}>Tải lại ghim</Button>
          </div>
        ) : !pins.data ? (
          <p role="status">Đang tải ghim khách…</p>
        ) : (
          !rows.length && (
            <p>
              Vào Khách hàng → Thêm khách hoặc Sửa hồ sơ để lưu vị trí khi khách
              đồng ý.
            </p>
          )
        )}
        {rows.map((p) => (
          <button key={p.id} className="sale-row" onClick={() => open(p.id)}>
            <MapPin size={18} />
            <span>
              <b>{p.label}</b>
              <small>
                {p.lat}, {p.lng}
              </small>
            </span>
            <ChevronRight size={18} />
          </button>
        ))}
      </section>
    </div>
  );
}
