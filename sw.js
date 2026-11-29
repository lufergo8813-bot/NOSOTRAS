// Service worker: permite instalar la app y abrirla sin conexión.
// Estrategia: "red primero" para los archivos propios (siempre la versión más nueva si hay internet)
// y caché como respaldo. Las llamadas a Supabase nunca se guardan en caché.
const CACHE = 'nosotras-v4';
const SHELL = [
  './', './index.html', './css/styles.css', './manifest.webmanifest',
  './js/config.js', './js/app.js', './js/utils.js', './js/icons.js', './js/notify.js', './js/templates.js',
  './supabase/functions/_shared/utils.js', './supabase/functions/_shared/ics.js',
  './js/store/index.js', './js/store/base.js', './js/store/local.js', './js/store/supabase.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Librería de Supabase desde CDN: caché primero (versión fija, rara vez cambia).
  if (url.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res;
    })));
    return;
  }
  if (url.origin !== self.location.origin) return; // Supabase API, etc.: directo a la red.

  // cache: 'no-cache' obliga a preguntar al servidor si hay versión nueva (evita esperar
  // los ~10 minutos que GitHub Pages deja guardados los archivos en el navegador).
  e.respondWith(fetch(req, { cache: 'no-cache' }).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html'))));
});

// Aviso push enviado por el servidor (función daily-digest), aunque la app esté cerrada.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Nosotras', {
    body: d.body || '', tag: d.tag || 'nosotras', renotify: true,
    icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: d.url || './' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => 'focus' in c);
    if (open) { open.navigate?.(url).catch(() => {}); return open.focus(); }
    return self.clients.openWindow(url);
  }));
});
