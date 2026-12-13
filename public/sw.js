/* IPO Profit Desk service worker.
   - App shell is cached for offline use.
   - API GETs use network-first, then a clearly-marked cached copy.
   - Admin endpoints are never cached.
   - Cached API responses carry X-SW-Cache: hit so the UI can flag staleness. */

const VERSION = 'ipd-v1.2.0';
const SHELL_CACHE = VERSION + '-shell';
const STATIC_CACHE = VERSION + '-static';
const API_CACHE = VERSION + '-api';

const SHELL = [
  '/',
  '/index.html',
  '/offline.html',
  '/manifest.webmanifest',
  '/css/styles.css',
  '/js/app.js',
  '/js/api.js',
  '/js/store.js',
  '/js/ui.js',
  '/js/calc-engine.js',
  '/js/views/ipos.js',
  '/js/views/detail.js',
  '/js/views/calculator.js',
  '/js/views/gmp.js',
  '/js/views/calendar.js',
  '/js/views/watchlist.js',
  '/js/views/settings.js',
  '/js/views/admin.js',
  '/icons/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
      .catch((err) => {
        console.warn('[sw] shell precache failed:', err && err.message);
      })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

function isAdmin(url) {
  return url.pathname.startsWith('/api/admin');
}

function isApi(url) {
  return url.pathname.startsWith('/api/');
}

async function networkFirstApi(request) {
  const cache = await caches.open(API_CACHE);
  try {
    const res = await fetch(request);
    if (res && res.ok && request.method === 'GET') {
      cache.put(request, res.clone()).catch(() => {});
    }
    return res;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) {
      const headers = new Headers(cached.headers);
      headers.set('x-sw-cache', 'hit');
      headers.set('x-sw-cache-at', new Date().toISOString());
      const body = await cached.blob();
      return new Response(body, { status: cached.status, statusText: cached.statusText, headers });
    }
    return new Response(JSON.stringify({
      error: 'You are offline and no cached response exists for this request.',
      offline: true
    }), { status: 503, headers: { 'content-type': 'application/json' } });
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request).then((res) => {
    if (res && res.ok) cache.put(request, res.clone()).catch(() => {});
    return res;
  }).catch(() => null);
  return cached || network || new Response('Offline', { status: 503 });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache admin traffic.
  if (isAdmin(url)) return;

  // SPA navigations: network first, then app shell, then offline page.
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await fetch(request);
        const cache = await caches.open(SHELL_CACHE);
        cache.put('/index.html', res.clone()).catch(() => {});
        return res;
      } catch {
        const cache = await caches.open(SHELL_CACHE);
        return (await cache.match('/index.html')) || (await cache.match('/offline.html')) ||
          new Response('Offline', { status: 503, headers: { 'content-type': 'text/plain' } });
      }
    })());
    return;
  }

  if (isApi(url)) {
    event.respondWith(networkFirstApi(request));
    return;
  }

  if (url.pathname.startsWith('/icons/') || url.pathname.startsWith('/css/') ||
      url.pathname.startsWith('/js/') || url.pathname === '/manifest.webmanifest') {
    event.respondWith(staleWhileRevalidate(request));
  }
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});
