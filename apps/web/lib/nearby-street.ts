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
export async function mapTemplate(signal: AbortSignal) {
  const meta = await (await read(host + "/planet", signal)).json();
  const template = meta?.tiles?.[0];
  if (
    typeof template !== "string" ||
    !/^https:\/\/tiles\.openfreemap\.org\/planet\/[\w-]+\/\{z\}\/\{x\}\/\{y\}\.pbf$/.test(
      template,
    )
  )
    throw Error("Invalid tiles");
  return template;
}
type PointHint = { street: string; meters: number };
export type AddressHint = { streets: PointHint[]; house?: string };
export async function nearbyStreet(
  { lat, lng }: Point,
  signal: AbortSignal,
): Promise<AddressHint | undefined> {
  const template = await mapTemplate(signal);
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
  const layers = new VectorTile(new PbfReader(new Uint8Array(data))).layers;
  const layer = layers.transportation_name;
  if (!layer) return;
  const roads = new Map<string, number>();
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
        const street = name.trim();
        if (street && distance < (roads.get(street) ?? 80))
          roads.set(street, distance);
      }
    }
  }
  const streets = [...roads]
    .sort((a, b) => a[1] - b[1])
    .slice(0, 3)
    .map(([street, d]) => ({ street, meters: Math.round(d) }));
  if (!streets.length) return;
  const numbers = layers.housenumber;
  let house: string | undefined,
    nearest = 18;
  if (numbers)
    for (let k = 0; k < numbers.length; k++) {
      const f = numbers.feature(k),
        number = String(f.properties.housenumber ?? "").trim();
      if (f.type !== 1 || !/^\d[\d\p{L} /.-]{0,18}$/u.test(number)) continue;
      const a = f.loadGeometry()[0]?.[0];
      if (!a) continue;
      const distance =
        (Math.hypot(x - i - a.x / f.extent, y - j - a.y / f.extent) *
          40075016.69 *
          Math.cos(rad)) /
        n;
      if (distance < nearest) {
        nearest = distance;
        house = number;
      }
    }
  return { streets, house };
}
