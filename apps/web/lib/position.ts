export type Fix = { lat: number; lng: number; accuracy: number };
export const coarse = 35;
export function bestPosition(
  geo: Geolocation,
  done: (fix?: Fix, denied?: boolean) => void,
) {
  let best: Fix | undefined,
    watch: number | undefined,
    stopped = false;
  const started = Date.now();
  const deadline = setTimeout(() => finish(), 12000);
  let settle: ReturnType<typeof setTimeout> | undefined;
  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(deadline);
    clearTimeout(settle);
    if (watch !== undefined) geo.clearWatch(watch);
  }
  function finish(denied = false) {
    if (stopped) return;
    stop();
    done(denied ? undefined : best, denied);
  }
  function sample({ coords: c, timestamp }: GeolocationPosition) {
    if (
      stopped ||
      timestamp < started - 5000 ||
      ![c.latitude, c.longitude, c.accuracy].every(Number.isFinite) ||
      Math.abs(c.latitude) > 85.051128 ||
      Math.abs(c.longitude) > 180 ||
      c.accuracy <= 0 ||
      (best && best.accuracy <= c.accuracy)
    )
      return;
    best = {
      lat: +c.latitude.toFixed(6),
      lng: +c.longitude.toFixed(6),
      accuracy: c.accuracy,
    };
    if (c.accuracy <= 10 || !geo.watchPosition) finish();
    else if (c.accuracy <= coarse && !settle)
      settle = setTimeout(() => finish(), 3000);
  }
  const options = { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 };
  try {
    if (geo.watchPosition) {
      watch = geo.watchPosition(
        sample,
        (e) => {
          if (e.code === 1) finish(true);
        },
        options,
      );
      if (stopped) geo.clearWatch(watch);
    } else geo.getCurrentPosition(sample, (e) => finish(e.code === 1), options);
  } catch {
    finish();
  }
  return stop;
}
