/* BORA Messenger service worker - provides offline app shell and asset caching. */
const CACHE_NAME = 'bora-shell-v1';
const RUNTIME_CACHE = 'bora-runtime-v1';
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
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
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
          cache.put('/index.html', response.clone());
          return response;
        } catch (err) {
          const cache = await caches.open(CACHE_NAME);
          return (await cache.match(request)) || (await cache.match('/index.html')) || Response.error();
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
