/* Service worker : réception des notifications (Web Push), ouverture de la
 * bonne page au clic, et page de secours « mise à jour en cours ».
 * Les fichiers du site (/assets/…, nommés d'après leur contenu, donc immuables)
 * sont gardés en mémoire : une réouverture du site n'a pas à les retélécharger.
 * Les pages elles-mêmes ne sont jamais mises en cache : le site reste à jour. */
const MT_CACHE = 'maintenance-v1';
const ASSET_CACHE = 'assets-v1';
const ASSET_MAX = 400;
const MT_PAGE = '/maintenance.html';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(MT_CACHE).then((c) => c.add(new Request(MT_PAGE, { cache: 'reload' }))).catch(() => undefined).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== MT_CACHE && k !== ASSET_CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

// Pendant une publication, GitHub Pages peut renvoyer sa propre page « 404 File not found »
// (ou une erreur serveur) : on affiche alors la page de secours animée, qui recharge
// toute seule dès que le site répond. Notre propre 404.html (routes profondes) passe normalement.
// Fichiers du site : cache d'abord (le nom change à chaque nouvelle version).
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/assets/')) return;
  event.respondWith((async () => {
    const cache = await caches.open(ASSET_CACHE);
    const hit = await cache.match(req);
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && res.type === 'basic') {
      event.waitUntil((async () => {
        await cache.put(req, res.clone());
        const keys = await cache.keys();
        for (const k of keys.slice(0, Math.max(0, keys.length - ASSET_MAX))) await cache.delete(k);
      })().catch(() => undefined));
    }
    return res;
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.mode !== 'navigate' || req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const fallback = async () => (await caches.match(MT_PAGE, { cacheName: MT_CACHE })) || null;
    try {
      const res = await fetch(req);
      if (res.status === 404 || res.status >= 500) {
        const body = await res.clone().text().catch(() => '');
        if (!body.includes('data-app="prefecture-rp"')) {
          const page = await fallback();
          if (page) return new Response(await page.text(), { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
        }
      } else if (res.ok) {
        // Garde la page de secours à jour (sans bloquer la navigation).
        event.waitUntil(caches.open(MT_CACHE).then((c) => c.add(new Request(MT_PAGE, { cache: 'no-cache' }))).catch(() => undefined));
      }
      return res;
    } catch (e) {
      const page = await fallback();
      if (page) return new Response(await page.text(), { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
      throw e;
    }
  })());
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { title: event.data ? event.data.text() : '' }; }
  const title = data.title || 'Préfecture de Police';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    icon: '/icon-192-gp.png',
    badge: '/badge-96.png',
    tag: data.tag,
    data: { url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/notifications' },
    requireInteraction: !!data.urgent,
    lang: 'fr',
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data && event.notification.data.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin) { await c.focus(); return c.navigate(url); }
    }
    return self.clients.openWindow(url);
  })());
});
