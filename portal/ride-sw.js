"use strict";

const CACHE = "ride-files";
const WAIT_MS = 3000;
const FILES = [
  "/portal/ride",
  "/portal/ride/ride.css",
  "/portal/ride/ride.js",
  "/portal/ride/trip-pdf.js",
  "/portal/ride/icon-32.png",
  "/portal/ride/icon-180.png",
  "/assets/fonts/geist-latin.UHM4kO1b.woff2",
  "/assets/fonts/castoro-latin.Ph7vz0VB.woff2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.open(CACHE)
    .then((cache) => cache.keys().then((kept) => Promise.all(kept.filter((request) => !FILES.includes(new URL(request.url).pathname)).map((request) => cache.delete(request)))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || !FILES.includes(url.pathname)) return;
  const got = fetch(request);
  event.waitUntil(got.then((response) => {
    if (response.status !== 200) return undefined;
    const copy = response.clone();
    return caches.open(CACHE).then((cache) => cache.put(url.pathname, copy));
  }).catch(() => {}));
  const late = new Promise((resolve) => {
    setTimeout(resolve, WAIT_MS, null);
  });
  event.respondWith(Promise.race([got.catch(() => null), late]).then((response) => (response && response.status === 200 ? response : caches.open(CACHE).then((cache) => cache.match(url.pathname)).then((hit) => hit || response || got))));
});
