// Prima la rete, poi la copia salvata: il sito si apre anche senza segnale.
const C = 'magazzino-1';
const FILE = ['./','index.html','stile.css','logica.js','app.js','manifest.json','icona.png','fonts/archivo.woff2','vendor/lettore.js','vendor/zxing_reader.wasm'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(FILE)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copia = r.clone(); e.waitUntil(caches.open(C).then(c => c.put(e.request, copia))); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error())));
});
