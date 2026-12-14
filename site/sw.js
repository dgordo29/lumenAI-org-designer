/*
 * LumenAI service worker (hand-written, no Workbox). Owner: pwa-mobile-engineer.
 * Not editable from the Agent Console (D-32).
 *
 * Rules (D-15, D-26, D-36, D-44):
 *  - Precache the app shell, CSS/JS bundles, icons, /sample/ + /sample/report.json and /offline.html.
 *    The wage snapshot is server-only and is never precached or served (D-36).
 *  - NEVER cached, never answered from cache: /api/*, /.netlify/*, any non-GET request, /console*,
 *    /signin with a query string (auth callbacks), requests with an Authorization header, and
 *    every cross-origin request (Supabase etc.: not intercepted at all).
 *  - /api/* is network-only; offline it returns 503 {"error":{"code":"offline","message":...}}.
 *  - Navigations: network first (3 s), then the precached page, then /offline.html.
 *  - No skipWaiting() on install: the page shows "New version available, Reload" and posts SKIP_WAITING.
 *
 * The block between the STAMP markers is rewritten at build time by scripts/stamp-sw.mjs:
 * VERSION becomes a hash of every precached file, so any deploy that changes the shell changes
 * this file's bytes and triggers the update flow.
 */
// STAMP:START
const VERSION = '2a741dfe9766';
const PRECACHE_URLS = [
  "/",
  "/assets/brand/app-icon.svg",
  "/assets/brand/crew/bridget.svg",
  "/assets/brand/crew/felix.svg",
  "/assets/brand/crew/grace.svg",
  "/assets/brand/crew/margo.svg",
  "/assets/brand/crew/penny.svg",
  "/assets/brand/logo-mark.svg",
  "/assets/brand/logo-wordmark.svg",
  "/assets/css/app.css",
  "/assets/css/print.css",
  "/assets/css/tokens.css",
  "/assets/js/auth.js",
  "/assets/js/chunks/chunk-7VAN3CBE.js",
  "/assets/js/chunks/chunk-IVACHKAJ.js",
  "/assets/js/chunks/chunk-PIOMOU7E.js",
  "/assets/js/chunks/chunk-SKPDSU5Z.js",
  "/assets/js/chunks/chunk-WNLJ2L3Y.js",
  "/assets/js/chunks/chunk-YL3OW3AK.js",
  "/assets/js/chunks/chunk-ZOMOPTGQ.js",
  "/assets/js/crew.js",
  "/assets/js/diagnose.js",
  "/assets/js/home.js",
  "/assets/js/pages.js",
  "/assets/js/pwa.js",
  "/assets/js/report.js",
  "/assets/js/run.js",
  "/assets/js/sample.js",
  "/assets/js/signin.js",
  "/assets/team.public.json",
  "/content/copy.json",
  "/crew/",
  "/diagnose/",
  "/guide/",
  "/how-it-works/",
  "/icons/apple-touch-icon.png",
  "/icons/favicon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/maskable-192.png",
  "/icons/maskable-512.png",
  "/manifest.webmanifest",
  "/offline.css",
  "/offline.html",
  "/offline.js",
  "/report/",
  "/resources/",
  "/run/",
  "/sample/",
  "/sample/report.json",
  "/signin/"
];
// STAMP:END

const PRECACHE = `lumen-precache-${VERSION}`;
const RUNTIME = `lumen-runtime-${VERSION}`;
const CACHE_PREFIX = 'lumen-';
const OFFLINE_URL = '/offline.html';
// Install fails (old worker keeps serving) if one of these cannot be fetched.
const REQUIRED_URLS = ['/offline.html', '/sample/', '/sample/report.json'];
const NAV_TIMEOUT_MS = 3000;
const OFFLINE_MESSAGE = "You're offline. Live diagnostics need a connection.";

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(PRECACHE);
    const fetchOne = async (url) => {
      // cache: 'reload' skips the HTTP cache so a new version never precaches stale bytes.
      const res = await fetch(new Request(url, { cache: 'reload' }));
      if (!res.ok || res.redirected) throw new Error(`precache ${url}: ${res.status}`);
      await cache.put(url, res);
    };
    const required = new Set(REQUIRED_URLS);
    const results = await Promise.allSettled(PRECACHE_URLS.map(fetchOne));
    results.forEach((r, i) => {
      if (r.status === 'rejected' && required.has(PRECACHE_URLS[i])) throw r.reason;
    });
    for (const url of REQUIRED_URLS) {
      if (!PRECACHE_URLS.includes(url)) await fetchOne(url);
    }
    // Deliberately NO self.skipWaiting() here.
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([PRECACHE, RUNTIME]);
    for (const key of await caches.keys()) {
      if (key.startsWith(CACHE_PREFIX) && !keep.has(key)) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data && event.data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: VERSION });
  }
});

const isApi = (url) => url.pathname.startsWith('/api/') || url.pathname === '/api' || url.pathname.startsWith('/.netlify/');
const isConsole = (url) => url.pathname === '/console' || url.pathname.startsWith('/console/');
// Auth callbacks land on /signin?code=... (or error=...): never serve those from cache.
const isAuthCallback = (url) => url.pathname.startsWith('/signin') && url.search !== '';
const isSupabase = (url) => /(^|\.)supabase\.(co|in)$/.test(url.hostname);

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return; // POST etc.: browser default, never cached
  const url = new URL(request.url);
  if (isSupabase(url) || url.origin !== self.location.origin) return; // not ours
  if (isApi(url)) {
    event.respondWith(apiNetworkOnly(request));
    return;
  }
  if (isConsole(url)) {
    // Private, no-store. Network only; offline shows the offline page without caching anything.
    if (request.mode === 'navigate') event.respondWith(networkOnlyNavigation(request));
    return;
  }
  if (isAuthCallback(url) || request.headers.has('Authorization')) return;
  if (request.mode === 'navigate') {
    event.respondWith(navigate(request, url));
    return;
  }
  event.respondWith(staticAsset(request));
});

function offlineApiResponse() {
  return new Response(JSON.stringify({ error: { code: 'offline', message: OFFLINE_MESSAGE } }), {
    status: 503,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

async function apiNetworkOnly(request) {
  try {
    return await fetch(request); // deliberately no cache.put
  } catch {
    return offlineApiResponse();
  }
}

async function offlinePage() {
  const cache = await caches.open(PRECACHE);
  return (await cache.match(OFFLINE_URL)) || Response.error();
}

async function networkOnlyNavigation(request) {
  try {
    return await fetch(request);
  } catch {
    return offlinePage();
  }
}

// Cached page for a URL: exact path, then with a trailing slash, ignoring the query string
// (/run/?id=... and /?source=pwa map to the precached shell).
async function cachedPage(url) {
  const cache = await caches.open(PRECACHE);
  const path = url.pathname;
  const candidates = [path];
  if (!path.endsWith('/')) candidates.push(`${path}/`);
  if (path.endsWith('/index.html')) candidates.push(path.slice(0, -'index.html'.length));
  for (const p of candidates) {
    const hit = await cache.match(p, { ignoreSearch: true });
    if (hit) return hit;
  }
  return undefined;
}

async function navigate(request, url) {
  const networkP = fetch(request);
  networkP.catch(() => {}); // avoid an unhandled rejection if the timeout wins
  try {
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), NAV_TIMEOUT_MS));
    return await Promise.race([networkP, timeout]);
  } catch (err) {
    const cached = await cachedPage(url);
    if (cached) return cached;
    if (err && err.message === 'timeout') {
      // Slow network and nothing cached: keep waiting for the real response.
      try { return await networkP; } catch { /* fall through */ }
    }
    return offlinePage();
  }
}

function cacheable(response) {
  if (!response || !response.ok || response.type !== 'basic') return false;
  return !/no-store|private/i.test(response.headers.get('Cache-Control') || '');
}

// Precached assets: cache-first. Other same-origin static GETs: stale-while-revalidate.
async function staticAsset(request) {
  const precache = await caches.open(PRECACHE);
  const pre = await precache.match(request, { ignoreSearch: true });
  if (pre) return pre;
  const runtime = await caches.open(RUNTIME);
  const cached = await runtime.match(request);
  const refresh = fetch(request).then((res) => {
    if (cacheable(res)) runtime.put(request, res.clone());
    return res;
  });
  if (cached) {
    refresh.catch(() => {});
    return cached;
  }
  try {
    return await refresh;
  } catch {
    return Response.error();
  }
}
