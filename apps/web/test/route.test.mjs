import { test } from "node:test";
import assert from "node:assert/strict";
import { localRoute, confirmedDirections } from "../lib/route.ts";

const first = { lat: 0, lng: 0, id: "a" },
  last = { lat: 0, lng: 1, id: "b" },
  near = { lat: 0, lng: 0.01, id: "c" };
test("GPS selects the nearest first stop, stable ties and no mutation", () => {
  const rows = [first, last, near];
  assert.deepEqual(localRoute.order(rows, {}), ["a", "c", "b"]);
  assert.deepEqual(localRoute.order(rows, {}, last), ["b", "c", "a"]);
  assert.deepEqual(
    localRoute.order([first, { ...first, id: "d" }], {}, first),
    ["a", "d"],
  );
  assert.deepEqual(
    rows.map((r) => r.id),
    ["a", "b", "c"],
  );
  assert.deepEqual(localRoute.order([], {}), []);
});
test("appointment day and time take precedence over proximity", () => {
  const visitOn = "2027-03-04";
  const rows = [
    { ...first, visitOn },
    { ...last, visitOn },
    { ...near, visitOn: "2027-03-05" },
  ];
  assert.deepEqual(
    localRoute.order(rows, { a: "11:30", b: "11:00", c: "07:00" }, first),
    ["b", "a", "c"],
  );
});
test("haversine metres and directions contain one destination only", () => {
  assert.equal(localRoute.distance(first, first), 0);
  assert.ok(Math.abs(localRoute.distance(first, last) - 111195) < 1);
  const point = { ...near, name: "fixture", phone: "0000000000" };
  const link = new URL(confirmedDirections.directions(point));
  assert.equal(link.origin, "https://www.google.com");
  assert.deepEqual(
    [...link.searchParams],
    [
      ["api", "1"],
      ["destination", "0,0.01"],
    ],
  );
});
