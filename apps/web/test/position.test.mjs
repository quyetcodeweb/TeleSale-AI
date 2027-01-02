import { test } from "node:test";
import assert from "node:assert/strict";
import { bestPosition } from "../lib/position.ts";
function simulate() {
  const results = [],
    cleared = [];
  let send, fail;
  const stop = bestPosition(
    {
      watchPosition(cb, error, options) {
        assert.equal(options.maximumAge, 0);
        assert.ok(options.enableHighAccuracy);
        send = cb;
        fail = error;
        return 42;
      },
      clearWatch: (id) => cleared.push(id),
    },
    (...args) => results.push(args),
  );
  return {
    results,
    cleared,
    stop,
    sample: (accuracy, age = 0) =>
      send({
        coords: { latitude: 16.3, longitude: 106.2, accuracy },
        timestamp: Date.now() - age,
      }),
    deny: () => fail({ code: 1 }),
  };
}
test("GPS ignores stale readings, settles on best accuracy and stops", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = simulate();
  f.sample(1, 20000);
  f.sample(150);
  f.sample(16);
  f.sample(23);
  t.mock.timers.tick(3000);
  f.sample(4);
  f.stop();
  assert.deepEqual(f.cleared, [42]);
  assert.equal(f.results.length, 1);
  assert.equal(f.results[0][0].accuracy, 16);
});
test("GPS cancellation, permission denial and coarse deadline", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const a = simulate(),
    b = simulate(),
    c = simulate();
  a.stop();
  a.sample(4);
  b.sample(32);
  b.deny();
  c.sample(121);
  t.mock.timers.tick(12000);
  assert.deepEqual(a.results, []);
  assert.deepEqual(b.results, [[undefined, true]]);
  assert.equal(c.results[0][0].accuracy, 121);
  for (const f of [a, b, c]) assert.deepEqual(f.cleared, [42]);
});
