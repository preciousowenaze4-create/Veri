const CACHE_NAME = 'veribox-pwa-v8';
const BG_MEDIA_CACHE = 'veribox-global-bg-v1';
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/icon.svg',
  '/manifest.json',
];

const OFFLINE_CACHEABLE_API_PATHS = new Set([
  '/api/background/global',
  '/api/numbers/services',
  '/api/numbers/lowest',
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS_TO_CACHE).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key !== CACHE_NAME && key !== BG_MEDIA_CACHE) {
              return caches.delete(key);
            }
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

async function buildRangeResponseFromFull(cachedResponse, rangeHeader) {
  const bytes = await cachedResponse.arrayBuffer();
  const total = bytes.byteLength;
  const match = /bytes=(\d+)-(\d*)/i.exec(rangeHeader || '');
  if (!match) {
    return cachedResponse;
  }
  const start = Math.min(Number(match[1]) || 0, Math.max(0, total - 1));
  const requestedEnd = match[2] ? Number(match[2]) : total - 1;
  const end = Math.min(Number.isFinite(requestedEnd) ? requestedEnd : total - 1, Math.max(0, total - 1));
  if (start > end || total === 0) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${total}` },
    });
  }
  const slice = bytes.slice(start, end + 1);
  const contentType = cachedResponse.headers.get('Content-Type') || 'application/octet-stream';
  return new Response(slice, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': contentType,
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(slice.byteLength),
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);

  // Instant cached playback (offline & cold start) for owner global wallpaper media
  if (url.pathname.startsWith('/api/background/media/')) {
    event.respondWith(
      (async () => {
        try {
          const mediaCache = await caches.open(BG_MEDIA_CACHE);
          const cached = await mediaCache.match(url.pathname);
          if (cached && cached.ok) {
            const rangeHeader = event.request.headers.get('range');
            if (rangeHeader) {
              return await buildRangeResponseFromFull(cached, rangeHeader);
            }
            return cached;
          }
        } catch {
          // fall through to network
        }
        return fetch(event.request).catch(() => Response.error());
      })()
    );
    return;
  }

  // Network-first with saved offline fallback for public app config & number catalogs
  if (OFFLINE_CACHEABLE_API_PATHS.has(url.pathname)) {
    event.respondWith(
      (async () => {
        try {
          const netRes = await fetch(event.request);
          if (netRes && netRes.ok) {
            const clone = netRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(url.pathname, clone)).catch(() => {});
          }
          return netRes;
        } catch {
          const cached = await caches.match(url.pathname);
          if (cached) return cached;
          if (url.pathname === '/api/background/global') {
            return new Response(JSON.stringify({ enabled: false, slots: [null, null, null] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return new Response(JSON.stringify({ offline: true }), {
            status: 503,
            headers: {
              'Content-Type': 'application/json',
              'X-Veribox-Offline': '1',
            },
          });
        }
      })()
    );
    return;
  }

  // Never intercept Server-Sent Events or Supabase realtime sockets
  if (
    url.pathname.includes('/stream') ||
    url.pathname.includes('supabase.co')
  ) {
    return;
  }

  // Return clean offline JSON marker on failed API GETs so client never shows raw HTTP/HTML error banners offline
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(event.request).catch(
        () =>
          new Response(JSON.stringify({ offline: true }), {
            status: 503,
            headers: {
              'Content-Type': 'application/json',
              'X-Veribox-Offline': '1',
            },
          })
      )
    );
    return;
  }

  // Network-first for HTML navigation so UI layout updates apply immediately on open
  if (event.request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith(
      (async () => {
        try {
          const netRes = await fetch(event.request, { cache: 'no-cache' });
          if (netRes && netRes.ok && netRes.type === 'basic') {
            const clone = netRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', clone)).catch(() => {});
          }
          return netRes;
        } catch {
          return (await caches.match('/index.html')) || (await caches.match('/')) || Response.error();
        }
      })()
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        fetch(event.request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, networkResponse));
            }
          })
          .catch(() => {});
        return cachedResponse;
      }
      return fetch(event.request)
        .then((response) => {
          if (!response || response.status !== 200 || response.type !== 'basic') {
            return response;
          }
          const responseToCache = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          });
          return response;
        })
        .catch(() => Response.error());
    })
  );
});
