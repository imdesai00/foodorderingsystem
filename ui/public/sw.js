/*
 * Service worker: speeds up repeat visits by caching ONLY immutable static assets (hashed build files under /assets/, the app icons).
 * It never touches anything else. In particular these always go to the network, untouched by this worker:
 *   - every /api/ call (menu, prices, orders, auth, the whole admin),
 *   - /uploads/ images, /sitemap.xml, /robots.txt, /manifest.webmanifest,
 *   - page navigations (index.html), so /admin and every storefront page are always fresh.
 * Because it caches nothing dynamic there is nothing to invalidate when the menu or prices change.
 */
const CACHE = 'gl-static-v1';
const MAX_ENTRIES = 150;

/** The one rule that decides what may be cached. Everything else is left to the browser. */
function isCacheable(request, url) {
  if (request.method !== 'GET') return false;
  if (url.origin !== self.location.origin) return false;
  if (request.mode === 'navigate' || request.destination === 'document') return false;
  if (url.search) return false;
  return url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/') || url.pathname === '/favicon.svg' || url.pathname === '/apple-touch-icon.png' || url.pathname === '/favicon-32.png';
}

self.addEventListener('install', () => { self.skipWaiting(); });

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('gl-static-') && name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ENTRIES; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (!isCacheable(request, url)) return; // not ours: the browser handles it normally
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(request);
    if (hit) return hit;
    const res = await fetch(request);
    // Only successful, complete, same-origin responses are stored (never a 404 page or a partial/opaque response).
    if (res.status === 200 && res.type === 'basic') { cache.put(request, res.clone()).then(() => trim(cache)).catch(() => undefined); }
    return res;
  })());
});
