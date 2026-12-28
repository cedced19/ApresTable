// Service worker, after the one of domotic-center.
//
// The cache is named after VERSION, a fingerprint of the built files, so that
// every new build gets its own cache and the previous one is removed. VERSION
// and SHELL are filled in by scripts/build.ts.
//
// Meals typed offline are not handled here but in store.ts: /api/ is never
// intercepted.

export {};
declare const self: ServiceWorkerGlobalScope;
declare const VERSION: string;
declare const SHELL: string[];

const CACHE_PREFIX = "aprestable";
const CACHE_KEY = `${CACHE_PREFIX}-${VERSION}`;

self.addEventListener("install", (event) => {
  // "reload" skips the browser's own cache, so files always come from the server.
  event.waitUntil(
    caches
      .open(CACHE_KEY)
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key.startsWith(`${CACHE_PREFIX}-`) && key !== CACHE_KEY).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  event.respondWith(request.mode === "navigate" ? page(request) : asset(request));
});

/** Pages: from the network, or the saved one if the server does not answer. */
async function page(request: Request): Promise<Response> {
  const saved = () => caches.match("/index.html");
  try {
    const response = await fetch(request);
    if (response.status >= 500) return (await saved()) ?? response;
    // Only good pages are kept, unlike an error page of the server or proxy.
    if (response.ok && response.type === "basic" && new URL(request.url).pathname === "/") {
      const cache = await caches.open(CACHE_KEY);
      await cache.put("/index.html", response.clone());
    }
    return response;
  } catch {
    return (await saved()) ?? Response.error();
  }
}

/** Other files: from the cache, which is filled for each version. */
async function asset(request: Request): Promise<Response> {
  return (await caches.match(request)) ?? fetch(request);
}
