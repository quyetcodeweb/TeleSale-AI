type Point = { lat: number; lng: number };
type Visit = Point & { id: string; visitOn?: string };
export interface RouteProvider {
  distance(a: Point, b: Point): number;
  order(
    stops: Visit[],
    times: Record<string, string>,
    origin?: Point,
  ): string[];
}
const radians = (v: number) => (v * Math.PI) / 180;
export const localRoute: RouteProvider = {
  distance(a, b) {
    const h =
      Math.sin(radians(a.lat - b.lat) / 2) ** 2 +
      Math.cos(radians(a.lat)) *
        Math.cos(radians(b.lat)) *
        Math.sin(radians(a.lng - b.lng) / 2) ** 2;
    return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
  },
  order(stops, times, origin) {
    const pending = [...stops],
      result: string[] = [];
    let from = origin;
    const slot = (p: Visit) =>
      (p.visitOn ?? "9999-12-31") + "T" + (times[p.id] || "99:99");
    while (pending.length) {
      const start = from;
      const index = pending.reduce((best, p, i) => {
        const earlier = slot(p).localeCompare(slot(pending[best]!));
        if (earlier !== 0) return earlier < 0 ? i : best;
        return start &&
          localRoute.distance(start, p) <
            localRoute.distance(start, pending[best]!)
          ? i
          : best;
      }, 0);
      const next = pending.splice(index, 1)[0]!;
      result.push(next.id);
      from = next;
    }
    return result;
  },
};
export interface MapProvider {
  directions(destination: Point): string;
}
export const confirmedDirections: MapProvider = {
  directions: ({ lat, lng }) =>
    "https://www.google.com/maps/dir/?api=1&destination=" +
    encodeURIComponent(lat + "," + lng),
};
