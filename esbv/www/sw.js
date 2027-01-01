/* ESBV — cache offline untuk file aplikasi (cache-first, versi dinaikkan agar update terambil) */
const V = 'esbv-v4';
const FILES = ['./','index.html','app.css','app.js','studio.js','video.js','konten.js','manifest.webmanifest','favicon.png','icon-192.png','icon-512.png','wallpaper-light.jpg','wallpaper-dark.jpg'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
