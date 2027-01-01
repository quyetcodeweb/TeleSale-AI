import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";

type Point = { lat: number; lng: number };
const host = "https://tiles.openfreemap.org";
const n = 2 ** 14;
async function read(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    signal,
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "origin",
  });
  if (!response.ok) throw Error("Street tile unavailable");
  return response;
}
// Only a z14 public tile is requested. Point-to-segment distances stay on the device.
export async function nearbyStreet({ lat, lng }: Point, signal: AbortSignal) {
  const meta = await (await read(host + "/planet", signal)).json();
  const template = meta?.tiles?.[0];
  if (
    typeof template !== "string" ||
    !/^https:\/\/tiles\.openfreemap\.org\/planet\/[\w-]+\/\{z\}\/\{x\}\/\{y\}\.pbf$/.test(
      template,
    )
  )
    throw Error("Invalid tiles");
  const rad = (lat * Math.PI) / 180;
  const x = ((lng + 180) * n) / 360,
    y = ((1 - Math.asinh(Math.tan(rad)) / Math.PI) * n) / 2;
  const i = Math.min(n - 1, Math.max(0, Math.floor(x))),
    j = Math.min(n - 1, Math.max(0, Math.floor(y)));
  const resp = await read(
    template
      .replace("{z}", "14")
      .replace("{x}", String(i))
      .replace("{y}", String(j)),
    signal,
  );
  const data = await resp.arrayBuffer();
  if (data.byteLength > 5000000) throw Error("Tile too large");
  const layer = new VectorTile(new PbfReader(new Uint8Array(data))).layers
    .transportation_name;
  if (!layer) return;
  let best = 80,
    street = "";
  for (let k = 0; k < layer.length; k++) {
    const feature = layer.feature(k),
      p = feature.properties;
    const name = p["name:vi"] ?? p.name;
    if (
      feature.type !== 2 ||
      typeof name !== "string" ||
      !/^[^\p{Cc}\p{Cf}<>"\\]{1,140}$/u.test(name) ||
      ["rail", "transit", "ferry", "aerialway"].includes(String(p.class))
    )
      continue;
    const px = (x - i) * feature.extent,
      py = (y - j) * feature.extent;
    const scale = (40075016.69 * Math.cos(rad)) / (n * feature.extent);
    for (const line of feature.loadGeometry()) {
      for (let h = 1; h < line.length; h++) {
        const a = line[h - 1]!,
          b = line[h]!,
          dx = b.x - a.x,
          dy = b.y - a.y;
        const t = Math.min(
          1,
          Math.max(
            0,
            ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy || 1),
          ),
        );
        const distance =
          Math.hypot(px - a.x - t * dx, py - a.y - t * dy) * scale;
        if (distance < best) {
          best = distance;
          street = name.trim();
        }
      }
    }
  }
  if (street) return { street, meters: Math.round(best) };
}
