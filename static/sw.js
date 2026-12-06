// Mustering Demo service worker.
//  - Pages (the app, the guide) always come from the network when there's signal,
//    so a new version shows up straight away; the last copy is used offline.
//  - Built code (/assets/*, named by content) is cached forever once loaded.
//  - Models, textures, panoramas and icons are cached as they're used and
//    refreshed in the background, so a phone isn't made to download ~20 MB up front.
//  - Audio isn't cached: browsers fetch it in pieces (range requests).
// Bump VERSION to throw away everything cached by older versions.

const VERSION = "v1";
const CACHE = `muster-${VERSION}`;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("muster-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.headers.has("range")) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/audio/")) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone()));
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match("/"))),
    );
    return;
  }

  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone()));
            return res;
          }),
      ),
    );
    return;
  }

  if (/^\/(models|textures|panoramas|icons)\//.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE).then((c) =>
        c.match(req).then((hit) => {
          const fresh = fetch(req)
            .then((res) => {
              if (res.ok) c.put(req, res.clone());
              return res;
            })
            .catch(() => hit);
          if (hit) event.waitUntil(fresh);
          return hit || fresh;
        }),
      ),
    );
  }
});
