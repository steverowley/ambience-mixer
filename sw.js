/* Ambience service worker.
   The whole app is a single HTML file, so a cache-first shell gives full
   offline use of the UI, presets and saved mixes. The rooms' recordings are
   kept once heard, in a cache of their own that a new release does not
   clear: each file's name carries a fingerprint of its content, so a name
   never changes meaning. YouTube is not cacheable and must not be
   intercepted. */
var CACHE = "murmur-8d109f9a";
var SOUNDS_CACHE = "murmur-sounds";
var SHELL = ["/", "/index.html", "/manifest.webmanifest", "/icon.svg"];

/* The page asks for the new worker to take over when the reader accepts the
   update prompt. Without this the new build waits until every tab is closed
   which for an app left open all night may be days. */
self.addEventListener("message", function (e) {
  if (e.data === "skipWaiting") self.skipWaiting();
});

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return c.addAll(SHELL);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return (k === CACHE || k === SOUNDS_CACHE) ? null : caches.delete(k);
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;

  var url = new URL(req.url);
  /* Only ever handle our own origin. YouTube, the iframe API and Google Fonts
     must reach the network untouched: intercepting them breaks playback. */
  if (url.origin !== self.location.origin) return;

  if (url.pathname.indexOf("/sounds/") === 0) {
    e.respondWith(
      caches.open(SOUNDS_CACHE).then(function (c) {
        return c.match(req).then(function (hit) {
          return hit || fetch(req).then(function (res) {
            if (res && res.status === 200) c.put(req, res.clone());
            return res;
          });
        });
      })
    );
    return;
  }

  /* Network-first for navigations so a deploy is picked up immediately,
     falling back to the cached shell when offline. */
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put("/index.html", copy); });
        return res;
      }).catch(function () {
        return caches.match("/index.html");
      })
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(function (hit) {
      return hit || fetch(req).then(function (res) {
        if (res && res.status === 200 && res.type === "basic") {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      });
    })
  );
});
