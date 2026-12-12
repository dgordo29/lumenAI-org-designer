/*
 * Example 2: LumenAI service worker (hand-written, no Workbox).
 *
 * What it shows, and why it's good:
 *  - Versioned precache of the app shell + offline page, installed atomically
 *    (cache.addAll inside waitUntil: if any file fails, install fails and the
 *    old worker keeps serving).
 *  - /api/* and /.netlify/functions/*: network only. Function responses can hold
 *    user data (runs, quotas), so they are NEVER written to the Cache API.
 *    Offline -> a synthetic 503 {error:{code:'offline',message}} the UI can render (D-44).
 *  - Navigations: network first -> cached shell -> offline.html.
 *  - Static same-origin assets: cache first (versioned), runtime-filled.
 *  - Never intercepts non-GET, cross-origin (e.g. Supabase auth), /console*,
 *    or requests carrying an Authorization header.
 *  - No skipWaiting() in install: the page asks the user ("Reload to update")
 *    and posts SKIP_WAITING. Old caches are deleted in activate.
 * Sources: knowledge/pwa-mobile-engineer/docs/service-worker-lifecycle.md,
 *          caching-strategies.md, offline-fallback.md
 */
const VERSION = 'v2026-12-11-1'; // bump on every deploy (byte change triggers update)
const PRECACHE = `precache-${VERSION}`;
const RUNTIME = `static-${VERSION}`;
const OFFLINE_URL = '/offline.html';
const PRECACHE_URLS = [
  '/',
  OFFLINE_URL,
  '/offline.css',
  '/offline.js',
  '/app.js',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(PRECACHE).then((cache) =>
      // cache: 'reload' bypasses the HTTP cache so we precache fresh copies
      cache.addAll(PRECACHE_URLS.map((u) => new Request(u, { cache: 'reload' })))
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([PRECACHE, RUNTIME]);
    for (const key of await caches.keys()) {
      if (!keep.has(key)) await caches.delete(key);
    }
    if (self.registration.navigationPreload) {
      await self.registration.navigationPreload.enable();
    }
    // Safe here: the shell is identical whether it came from network or cache.
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

const isApi = (url) =>
  url.pathname.startsWith('/api/') || url.pathname.startsWith('/.netlify/functions/');
const isPrivate = (url) => url.pathname.startsWith('/console');

function cacheable(response) {
  if (!response || !response.ok || response.type !== 'basic') return false;
  const cc = response.headers.get('Cache-Control') || '';
  return !/no-store|private/i.test(cc);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return; // POST etc: browser default, never cached
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Supabase, CDNs: not ours
  if (isApi(url)) {
    event.respondWith(apiNetworkOnly(request));
    return;
  }
  if (isPrivate(url) || request.headers.has('Authorization')) return;
  if (request.mode === 'navigate') {
    event.respondWith(navigationNetworkFirst(event));
    return;
  }
  event.respondWith(staticCacheFirst(request));
});

async function apiNetworkOnly(request) {
  try {
    return await fetch(request); // deliberately no cache.put
  } catch {
    // D-44 offline error body, same shape as every other API error.
    return new Response(JSON.stringify({ error: { code: 'offline', message: "You're offline. Live diagnostics need a connection." } }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }
}

async function navigationNetworkFirst(event) {
  try {
    const preload = await event.preloadResponse;
    if (preload) return preload;
    return await fetch(event.request);
  } catch {
    // Only network errors land here (4xx/5xx resolve normally).
    const cache = await caches.open(PRECACHE);
    return (
      (await cache.match(event.request, { ignoreSearch: true })) ||
      (await cache.match(OFFLINE_URL))
    );
  }
}

async function staticCacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (cacheable(response)) {
      const cache = await caches.open(RUNTIME);
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    return Response.error();
  }
}
// Verified: NODE_PATH=/opt/node-tools/node_modules node verify.mjs -> 10 checks passed
// (Playwright 1.63 headless Chromium, local server on 127.0.0.1; "offline" = server
// stopped, so requests fail with connection refused), 2026-12-11. Re-run 2026-12-12 after the
// round-three changes (D-44 offline error body; offline page with no inline CSS/JS): 10 checks passed.
