// Offline copy of the app, and notifications. The saved feed stays locked.
// The football app shares this web address, so only ever touch caches that start with "stocknews-".
const CACHE = 'stocknews-1';
const FILES = ['./', 'app.js', 'data.js', 'shell.js', 'lib.js', 'style.css', 'config.json', 'manifest.webmanifest', 'icon-192.png'];
const SCOPE = self.registration.scope;

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('stocknews-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Network first, so the feed is fresh; the saved copy is only for when there is no connection.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(SCOPE)) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(CACHE).then(x => x.put(e.request, c))); }
    return r;
  }).catch(async err => {
    const c = await caches.open(CACHE);
    const hit = await c.match(e.request, { ignoreSearch: true }) || (e.request.mode === 'navigate' && await c.match('./'));
    if (hit) return hit;
    throw err;
  }));
});

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch (_) { /* shown as a plain message */ }
  e.waitUntil((async () => {
    await self.registration.showNotification(d.title || 'Stock news', {
      body: d.body || '', tag: d.tag || String(Date.now()), icon: 'icon-192.png', badge: 'badge-96.png' });
    const n = await self.registration.getNotifications();
    await self.navigator.setAppBadge?.(n.length).catch(() => {});
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const mine = list.find(c => c.url.startsWith(SCOPE));
    return mine ? mine.focus() : clients.openWindow(SCOPE);
  }));
});
