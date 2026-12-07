// Offline-Cache für die App-Dateien und die Texterkennung (Tesseract vom CDN).
const CACHE = 'zaehlerstand-v10';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'lib.js', 'ocr.js', 'photos.js', 'store.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('zaehlerstand-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Eigene Dateien: erst Netz (für Updates), offline aus dem Cache
  if (url.origin === location.origin) {
    // Daten vom Server nie aus dem Cache (relativ zur App, denn unter Home Assistant beginnt schon der App-Pfad mit /api/)
    if (url.href.startsWith(new URL('api/', self.registration.scope).href)) return;
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
          return res;
        })
        .catch(() => caches.match(e.request, { ignoreSearch: true })),
    );
    return;
  }
  // Versionierte Bibliotheken vom CDN dauerhaft cachen
  if (url.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    })));
  }
});
