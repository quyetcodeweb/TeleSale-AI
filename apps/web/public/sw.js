/* Public assets only. The server supplies the build manifest. */
const prefix = "tsai-public-";
const version = prefix + "__VERSION__";
const assets = __ASSETS__;
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(version)
      .then((cache) =>
        cache.addAll(
          assets.map(
            (path) =>
              new Request(path, { credentials: "omit", cache: "reload" }),
          ),
        ),
      )
      // Change controllers only after the entire public shell was installed.
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith(prefix) && name !== version)
          await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method === "GET" && url.origin === self.location.origin &&
      request.mode === "navigate" && ["/", "/index.html"].includes(url.pathname)) {
    // A cached entry document can keep launching the previous map indefinitely.
    // Prefer the current document, keeping the last complete shell for offline use.
    event.respondWith((async () => {
      const cache = await caches.open(version);
      try {
        const response = await fetch(request, { cache: "no-cache" });
        if (response.ok || response.status < 500) return response;
        return (await cache.match("/")) ?? response;
      } catch {
        return (await cache.match("/")) ?? Response.error();
      }
    })());
    return;
  }
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    !assets.includes(url.pathname)
  )
    return;
  event.respondWith(
    caches
      .open(version)
      .then(
        async (cache) => (await cache.match(url.pathname)) ?? fetch(request),
      ),
  );
});
