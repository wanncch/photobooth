// sw.js — service worker booth: membuat aplikasi bisa dipasang (Install) dan tetap terbuka saat internet putus.
// Strategi "jaringan dulu": selalu ambil versi terbaru dari server; kalau gagal (offline), pakai salinan terakhir.
// Permintaan ke server pembayaran/galeri (Apps Script, Midtrans, Google Drive) tidak pernah disimpan.

const CACHE = 'photobooth-v1';
const NEVER = /script\.google|googleusercontent|midtrans|drive\.google|lh3\.google/;

// file inti disimpan sejak pertama dipasang, supaya booth tetap terbuka walau internet putus
const CORE = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './admin.js',
  './camera.js',
  './qris.js',
  './store.js',
  './uploader.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  '../config.js',
  '../lib/camera-settings.js',
  '../lib/compose.js',
  '../lib/filters.js',
  '../lib/frame-designs.js',
  '../lib/frame-kit.js',
  '../lib/frame-trends.js',
  '../lib/frames.js',
  '../lib/ptp.js',
  '../lib/qr.js',
  '../lib/server.js',
  '../lib/sony.js',
  '../lib/zip.js',
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(CORE.map((u) => c.add(u).catch(() => {})))));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;
  const fonts = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if ((!same && !fonts) || NEVER.test(url.href)) return;
  e.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await fetch(req);
        if (res.ok || res.type === 'opaque') cache.put(req, res.clone()).catch(() => {});
        return res;
      } catch (err) {
        const hit = await cache.match(req, { ignoreSearch: same });
        if (hit) return hit;
        throw err;
      }
    })(),
  );
});
