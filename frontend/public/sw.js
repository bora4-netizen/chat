/* BORA Messenger service worker - provides offline app shell and asset caching. */
const CACHE_NAME = 'bora-shell-v2';
const RUNTIME_CACHE = 'bora-runtime-v2';
const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/bora-icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      // Cache shell assets individually so one missing optional asset doesn't break offline install.
      await Promise.all(
        APP_SHELL.map(async (url) => {
          try {
            const req = new Request(url, { cache: 'reload' });
            const res = await fetch(req);
            if (res && res.ok) await cache.put(req, res);
          } catch {
            // Ignore missing/unreachable shell asset during install.
          }
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== RUNTIME_CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

function isApiRequest(url) {
  return url.pathname.startsWith('/api/');
}
function isUpload(url) {
  return url.pathname.startsWith('/uploads/');
}
function isSocket(url) {
  return url.pathname.startsWith('/socket.io/');
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw err;
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) {
    // update in background
    fetch(request).then((res) => { if (res && res.ok) cache.put(request, res.clone()); }).catch(() => {});
    return cached;
  }
  const response = await fetch(request);
  if (response && response.ok) cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isSocket(url)) return;

  // Navigation: serve app shell offline
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          const cache = await caches.open(CACHE_NAME);
          if (response && response.ok) {
            cache.put('/index.html', response.clone());
            cache.put('/', response.clone());
          }
          return response;
        } catch {
          const cache = await caches.open(CACHE_NAME);
          const cached =
            (await cache.match(request, { ignoreSearch: true })) ||
            (await cache.match('/index.html')) ||
            (await cache.match('/'));
          if (cached) return cached;
          return new Response(
            '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BORA Messenger</title></head><body style="font-family:system-ui;padding:24px;background:#0f172a;color:#fff"><h2>You are offline</h2><p>BORA Messenger needs an internet connection the first time you open it. After that, saved chats can open offline.</p></body></html>',
            { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        }
      })()
    );
    return;
  }

  // API GETs: network-first so data is fresh but available offline
  if (isApiRequest(url)) {
    event.respondWith(
      networkFirst(request, RUNTIME_CACHE).catch(() => new Response(JSON.stringify({ message: 'Offline. Showing cached data if available.' }), { status: 503, headers: { 'Content-Type': 'application/json' } }))
    );
    return;
  }

  // Uploads / images: cache-first
  if (isUpload(url) || request.destination === 'image' || request.destination === 'font') {
    event.respondWith(cacheFirst(request, RUNTIME_CACHE));
    return;
  }

  // Static assets (JS/CSS/workers): cache-first
  if (request.destination === 'script' || request.destination === 'style' || request.destination === 'worker') {
    event.respondWith(cacheFirst(request, RUNTIME_CACHE));
    return;
  }

  // Default: network-first
  event.respondWith(networkFirst(request, RUNTIME_CACHE));
});
