const CACHE = "bukhnya-v2";

const FILES = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/book.css",
  "./js/db.js",
  "./js/parse.js",
  "./js/ocr.js",
  "./js/app.js",
  "./vendor/tesseract/tesseract.min.js",
  "./vendor/tesseract/worker.min.js",
  "./vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js",
  "./vendor/tesseract/core/tesseract-core-lstm.wasm.js",
  "./vendor/tesseract/lang/rus.traineddata.gz",
  "./vendor/tesseract/lang/eng.traineddata.gz",
  "./fonts/marck-cyrillic.woff2",
  "./fonts/marck-latin.woff2",
  "./fonts/pangolin-cyrillic.woff2",
  "./fonts/pangolin-latin.woff2",
  "./icons/icon-180.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const heavy = url.pathname.includes("/vendor/")
    || url.pathname.includes("/fonts/")
    || url.pathname.includes("/icons/");

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (heavy) {
      const cached = await cache.match(request);
      if (cached) return cached;
    }
    try {
      const fresh = await fetch(request);
      if (fresh.ok) cache.put(request, fresh.clone());
      return fresh;
    } catch (error) {
      const cached = await cache.match(request);
      if (cached) return cached;
      throw error;
    }
  })());
});
