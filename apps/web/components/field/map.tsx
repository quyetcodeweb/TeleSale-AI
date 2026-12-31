import { useEffect, useRef, useState } from "react";
import type { Map as GLMap, StyleSpecification } from "maplibre-gl";
import { outcomes, type Position, type Visit, type Home } from "@/lib/field";

export type Pin = { id: string; data: Home; latest?: Visit };
type Props = {
  position: Position;
  markers: Pin[];
  osm: boolean;
  onPick: (position: Position) => void;
  onOpen: (id: string) => void;
};
export const middle: Position = {
  lat: 10.78,
  lng: 106.7,
  positionSource: "MANUAL",
};
const round = (n: number) => Math.round(n * 10000) / 10000;
function manual(lng: number, lat: number): Position {
  return {
    lng: round(Math.max(106.68, Math.min(106.72, lng))),
    lat: round(Math.max(10.76, Math.min(10.8, lat))),
    positionSource: "MANUAL",
  };
}
// Synthetic, local-only streets. No map requests in offline mode.
function style(osm: boolean): StyleSpecification {
  if (osm)
    return {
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
    };
  const coordinates: number[][][] = [];
  for (let i = 0; i < 41; i++) {
    const x = 106.68 + i / 1000,
      y = 10.76 + i / 1000;
    coordinates.push(
      [
        [x, 10.756],
        [x + 0.003, 10.805],
      ],
      [
        [106.675, y],
        [106.725, y - 0.003],
      ],
    );
  }
  return {
    version: 8,
    sources: {
      grid: { type: "geojson", data: { type: "MultiLineString", coordinates } },
      river: {
        type: "geojson",
        data: {
          type: "LineString",
          coordinates: [
            [106.68, 10.795],
            [106.696, 10.779],
            [106.705, 10.777],
            [106.712, 10.77],
            [106.72, 10.763],
          ],
        },
      },
    },
    layers: [
      {
        id: "blocks",
        type: "background",
        paint: { "background-color": "#deebed" },
      },
      {
        id: "streets",
        source: "grid",
        type: "line",
        paint: {
          "line-color": "#fff",
          "line-width": ["interpolate", ["linear"], ["zoom"], 13, 2, 17, 10],
        },
      },
      {
        id: "river",
        source: "river",
        type: "line",
        paint: { "line-color": "#95d5f5", "line-width": 22 },
        layout: { "line-join": "round" },
      },
    ],
  };
}
export function FieldMap({ position, markers, osm, onPick, onOpen }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [map, ready] = useState<GLMap>();
  const [failed, fail] = useState(false);
  const [tilesError, tileFail] = useState(false);
  useEffect(() => {
    let stopped = false,
      instance: GLMap | undefined;
    const root = container.current;
    if (!root) return;
    void import("maplibre-gl")
      .then((gl) => {
        if (stopped) return;
        gl.setWorkerUrl(
          "/_next/static/maplibre-" +
            gl.getVersion() +
            "/maplibre-gl-worker.mjs",
        );
        const m = new gl.Map({
          container: root,
          style: style(osm),
          center: [middle.lng, middle.lat],
          maxBounds: [
            [106.68, 10.76],
            [106.72, 10.8],
          ],
          zoom: 14.8,
          maxZoom: 18,
          attributionControl: false,
          dragRotate: false,
          pitchWithRotate: false,
          fadeDuration: 0,
        });
        instance = m;
        m.addControl(
          new gl.NavigationControl({ showCompass: false }),
          "top-right",
        );
        m.on("error", () => (osm ? tileFail(true) : fail(true)));
        m.on("click", (e) => onPick(manual(e.lngLat.lng, e.lngLat.lat)));
        ready(m);
      })
      .catch(() => fail(true));
    // Dispose workers and event listeners when switching the basemap.
    return () => {
      stopped = true;
      instance?.remove();
    };
  }, [osm, onPick]);
  useEffect(() => {
    if (!map || failed) return;
    let stopped = false;
    const cleanup: (() => void)[] = [];
    void import("maplibre-gl").then((gl) => {
      if (stopped) return;
      for (const [index, point] of markers.entries()) {
        const element = document.createElement("button");
        element.type = "button";
        element.className = "field-pin";
        element.dataset.outcome = point.latest?.outcome ?? "";
        element.textContent = String(index + 1);
        element.title =
          point.data.label +
          " · " +
          (point.latest ? outcomes[point.latest.outcome] : "Mới");
        element.setAttribute("aria-label", element.title);
        element.onclick = (e) => {
          e.stopPropagation();
          onOpen(point.id);
        };
        const marker = new gl.Marker({ element, anchor: "bottom" })
          .setLngLat([point.data.lng, point.data.lat])
          .addTo(map);
        cleanup.push(() => marker.remove());
      }
      const pin = new gl.Marker({ draggable: true, color: "#235be8" })
        .setLngLat([position.lng, position.lat])
        .addTo(map);
      pin.on("dragend", () => {
        const p = pin.getLngLat();
        onPick(manual(p.lng, p.lat));
      });
      cleanup.push(() => pin.remove());
      if (!map.getBounds().contains([position.lng, position.lat]))
        map.jumpTo({ center: [position.lng, position.lat] });
    });
    return () => {
      stopped = true;
      cleanup.forEach((fn) => fn());
    };
  }, [map, failed, markers, position, onPick, onOpen]);
  return (
    <div className="field-map">
      <div className="field-canvas" ref={container} hidden={failed} />
      {failed && (
        <button
          className="grid-map"
          aria-label="Đặt điểm trên lưới mẫu"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            onPick(
              manual(
                106.68 + (0.04 * (e.clientX - box.left)) / box.width,
                10.8 - (0.04 * (e.clientY - box.top)) / box.height,
              ),
            );
          }}
        >
          <span
            style={{
              left: (position.lng - 106.68) * 2500 + "%",
              top: (10.8 - position.lat) * 2500 + "%",
            }}
          >
            ●
          </span>
        </button>
      )}
      {failed &&
        markers.map(({ id, data, latest }, index) => (
          <button
            key={id}
            type="button"
            className="field-pin grid-pin"
            data-outcome={latest?.outcome}
            style={{
              left: (data.lng - 106.68) * 2500 + "%",
              top: (10.8 - data.lat) * 2500 + "%",
            }}
            aria-label={
              data.label + " · " + (latest ? outcomes[latest.outcome] : "Mới")
            }
            onClick={() => onOpen(id)}
          >
            {index + 1}
          </button>
        ))}
      {osm && !failed ? (
        <a
          className="map-label"
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
        >
          © OpenStreetMap contributors
        </a>
      ) : (
        <small className="map-label">
          {failed ? "Lưới mẫu · Chế độ cơ bản" : "Sơ đồ mô phỏng"}
        </small>
      )}
      {tilesError && (
        <span className="map-problem">
          Không tải được bản đồ. Chọn sơ đồ mẫu.
        </span>
      )}
    </div>
  );
}
