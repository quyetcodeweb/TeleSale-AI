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
  const [initial] = useState(() => point ?? pins[0]);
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
        instance.on("error", () =>
          warn("Nền bản đồ chưa tải được. Kiểm tra mạng hoặc nhập tọa độ."),
        );
        instance.on("click", (e) => {
          const parsed = coordinate.safeParse({
            lat: +e.lngLat.lat.toFixed(6),
            lng: +e.lngLat.lng.toFixed(6),
          });
          if (parsed.success) pickRef.current?.(parsed.data);
        });
        if (pins.length > 1)
          instance.fitBounds(
            pins.reduce(
              (b, p) => b.extend(coordinates(p)),
              new gl.LngLatBounds(),
            ),
            { maxZoom: 16, padding: 42, duration: 0 },
          );
        ready(instance);
      })
      .catch(() =>
        warn(
          "Trình duyệt không mở được bản đồ. Vẫn có thể dùng GPS hoặc nhập tọa độ.",
        ),
      );
    return () => {
      disposed = true;
      cancel();
      document.removeEventListener("visibilitychange", clear);
      instance?.remove();
    };
  }, [initial, pins]);
  useEffect(() => {
    if (!map) return;
    let disposed = false;
    const cleanup: (() => void)[] = [];
    void import("maplibre-gl").then((gl) => {
      if (disposed) return;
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
      <div className="field-map">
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

export function CustomerAtlas({ open }: { open: (id: string) => void }) {
  const pins = useQuery({
    queryKey: ["sales", "pins"],
    queryFn: async () => marker.array().parse(await call("/contacts/pins")),
    gcTime: 0,
  });
  const [active, show] = useState(false);
  if (pins.error) return <p role="alert">{feedback(pins.error)}</p>;
  if (!pins.data) return <p role="status">Đang tải điểm khách…</p>;
  return (
    <div className="sales reveal">
      <section className="box grid gap-3">
        <h2>Vị trí khách hàng · {pins.data.length}</h2>
        {!active ? (
          <>
            <p>
              OpenStreetMap tải nền theo khu vực đang xem. Ghim và tên khách chỉ
              được hiển thị trong ứng dụng.
            </p>
            <Button onClick={() => show(true)}>
              <MapPin size={18} />
              Mở bản đồ
            </Button>
          </>
        ) : (
          <CustomerMap pins={pins.data} open={open} />
        )}
      </section>
      <section className="box">
        {!pins.data.length && (
          <p>
            Chọn Khách hàng → Thêm khách hoặc Sửa hồ sơ để lưu vị trí đã được
            khách đồng ý.
          </p>
        )}
        {pins.data.map((p) => (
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
