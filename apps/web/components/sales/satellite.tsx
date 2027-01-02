import { useEffect, useState } from "react";
import type { Map as GLMap, ImageSource } from "maplibre-gl";
import { Layers, Satellite } from "lucide-react";

// One degree consists of 12000 samples. The last block on each axis is partial.
type Corner = [number, number];
type Corners = [Corner, Corner, Corner, Corner];
function visible(map: GLMap) {
  const bounds = map.getBounds();
  const images = new Map<string, Corners>();
  for (
    let n = Math.max(8, Math.floor(bounds.getSouth()));
    n <= Math.min(23, bounds.getNorth());
    n++
  ) {
    for (
      let e = Math.max(102, Math.floor(bounds.getWest()));
      e <= Math.min(117, bounds.getEast());
      e++
    ) {
      for (let r = 0; r < 12; r++) {
        const top = n + 1 - (r * 1024) / 12000,
          bottom = Math.max(n, top - 1024 / 12000);
        if (bottom >= bounds.getNorth() || top <= bounds.getSouth()) continue;
        for (let c = 0; c < 12; c++) {
          const left = e + (c * 1024) / 12000,
            right = Math.min(e + 1, left + 1024 / 12000);
          if (left >= bounds.getEast() || right <= bounds.getWest()) continue;
          images.set([n, e, r, c].join("-"), [
            [left, top],
            [right, top],
            [right, bottom],
            [left, bottom],
          ]);
        }
      }
    }
  }
  return images;
}
export function SatelliteSwitch({
  map,
  target,
}: {
  map: GLMap;
  target?: { lat: number; lng: number };
}) {
  const [active, toggle] = useState(false),
    [message, status] = useState(""),
    [attempt, retry] = useState(0);
  const [detail, setDetail] = useState(false);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    async function outlines() {
      const { mapTemplate } = await import("@/lib/nearby-street");
      const tile = await mapTemplate(
        AbortSignal.any([controller.signal, AbortSignal.timeout(9000)]),
      );
      if (controller.signal.aborted) return;
      map.addSource("atlas-detail", {
        type: "vector",
        tiles: [tile],
        minzoom: 12,
        maxzoom: 14,
      });
      map.addLayer({
        id: "atlas-road",
        type: "line",
        source: "atlas-detail",
        "source-layer": "transportation",
        minzoom: 13,
        filter: ["!in", "class", "rail", "transit", "ferry"],
        paint: {
          "line-color": "#ffe7a1",
          "line-opacity": 0.86,
          "line-width": ["interpolate", ["linear"], ["zoom"], 13, 1, 18, 5],
        },
      });
      map.addLayer({
        id: "atlas-home",
        type: "line",
        source: "atlas-detail",
        "source-layer": "building",
        minzoom: 15,
        paint: {
          "line-color": "#ffffff",
          "line-opacity": 0.88,
          "line-width": 1.4,
        },
      });
      setDetail(true);
    }
    const start = () => {
      void outlines().catch(() => {
        if (!controller.signal.aborted) setDetail(false);
      });
    };
    if (map.getLayer("osm")) start();
    else map.once("load", start);
    return () => {
      controller.abort();
      map.off("load", start);
      if (map.style) {
        for (const id of ["atlas-home", "atlas-road"])
          if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource("atlas-detail")) map.removeSource("atlas-detail");
      }
    };
  }, [map, active, attempt]);

  useEffect(() => {
    if (!active) return;

    const loaded = new Map<
      string,
      { url: string; controller: AbortController }
    >();
    let timer: ReturnType<typeof setTimeout>;
    let failure = false;
    function remove(id: string) {
      const item = loaded.get(id);
      item?.controller.abort();
      if (map.style) {
        if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(id)) map.removeSource(id);
      }
      if (item?.url) URL.revokeObjectURL(item.url);
      loaded.delete(id);
    }
    function update() {
      const tiles =
        map.getZoom() >= 12.5 ? visible(map) : new Map<string, Corners>();
      const large = tiles.size > 9;
      if (large) tiles.clear();
      for (const id of loaded.keys()) if (!tiles.has(id)) remove(id);
      if (!tiles.size) {
        status(
          large || map.getZoom() < 12.5
            ? "Phóng to để xem ảnh vệ tinh."
            : "Ngoài vùng ảnh vệ tinh Việt Nam.",
        );
        return;
      }
      failure = false;
      function progress() {
        status(
          failure
            ? "Thiếu ảnh khu vực. Thử lại hoặc dùng nền đường."
            : [...loaded.values()].some((v) => !v.url)
              ? "Đang tải ảnh vệ tinh…"
              : "",
        );
      }
      for (const [id, coordinates] of tiles) {
        if (loaded.has(id)) continue;
        const controller = new AbortController();
        const item = { controller, url: "" };
        loaded.set(id, item);
        void fetch("/api/v1/imagery/" + id, {
          credentials: "same-origin",
          cache: "no-store",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(40000),
          ]),
        })
          .then(async (res) => {
            if (
              !res.ok ||
              !res.headers.get("content-type")?.includes("image/jpeg")
            )
              throw Error("Imagery unavailable");
            const blob = await res.blob();
            if (controller.signal.aborted) return;
            item.url = URL.createObjectURL(blob);
            const image = new Image();
            image.src = item.url;
            await image.decode();
            if (controller.signal.aborted) return;
            map.addSource(id, { type: "image", coordinates });
            map.getSource<ImageSource>(id)?.updateImage({ image });
            map.addLayer(
              {
                id,
                type: "raster",
                source: id,
                paint: { "raster-fade-duration": 0, "raster-contrast": 0.16 },
              },
              map.getLayer("atlas-road") ? "atlas-road" : undefined,
            );
            progress();
          })
          .catch(() => {
            if (controller.signal.aborted) return;
            remove(id);
            failure = true;
            progress();
          });
      }
      progress();
    }
    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(update, 180);
    }
    map.on("moveend", schedule);
    map.on("resize", schedule);
    schedule();
    return () => {
      clearTimeout(timer);
      map.off("moveend", schedule);
      map.off("resize", schedule);
      for (const id of loaded.keys()) remove(id);
    };
  }, [map, active, attempt]);
  return (
    <>
      <button
        type="button"
        className="atlas-layer"
        aria-pressed={active}
        onClick={() => {
          if (!active) {
            setDetail(false);
            if (map.getZoom() < 12.5) map.jumpTo({ zoom: 14 });
            status("Đang tải ảnh vệ tinh…");
          }
          toggle(!active);
        }}
      >
        {active ? <Layers size={17} /> : <Satellite size={17} />}
        {active ? "Bản đồ đường" : "Vệ tinh"}
      </button>
      {active && (
        <div className="atlas-credit">
          {target && (
            <button
              type="button"
              className="rounded-xl bg-blue-50"
              onClick={() => {
                if (
                  !window.confirm(
                    "Mở ảnh vệ tinh trên Google Maps? Google sẽ nhận tọa độ điểm đang chọn. Tên, số điện thoại và địa chỉ không được gửi.",
                  )
                )
                  return;
                const url = new URL("https://www.google.com/maps/@");
                url.search = new URLSearchParams({
                  api: "1",
                  map_action: "map",
                  center: target.lat + "," + target.lng,
                  zoom: "19",
                  basemap: "satellite",
                }).toString();
                window.open(url.href, "_blank", "noopener,noreferrer");
              }}
            >
              Xem vệ tinh Google Maps ↗
            </button>
          )}
          {detail && (
            <div>
              Đường vàng · Viền nhà trắng nếu có ·{" "}
              <a
                href="https://openfreemap.org"
                target="_blank"
                rel="noreferrer"
              >
                OpenFreeMap
              </a>{" "}
              © OpenMapTiles
            </div>
          )}
          {message && (
            <span role="status">
              {message}
              {message.startsWith("Thiếu") && (
                <button type="button" onClick={() => retry((n) => n + 1)}>
                  Tải lại ảnh
                </button>
              )}
            </span>
          )}
          <a
            target="_blank"
            rel="noreferrer"
            href="https://registry.opendata.aws/esa-worldcover-vito-composites/"
          >
            ESA WorldCover · Sentinel-2 2021 · 10 m · RGB
          </a>
          {" · "}
          <a
            target="_blank"
            rel="noreferrer"
            href="https://creativecommons.org/licenses/by/4.0/"
          >
            CC BY 4.0
          </a>
        </div>
      )}
    </>
  );
}
