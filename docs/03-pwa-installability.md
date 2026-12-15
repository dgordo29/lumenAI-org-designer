# 03 — PWA Installability, Offline Strategy and Native-Wrapper Decision

> **Owner decisions in [decisions.md](decisions.md) override this doc** wherever they differ (2026-12-11). This doc keeps the research and the options considered.

**Project:** LumenAI Blueprint (static site + Netlify Functions, Claude API called server-side)
**Audience:** implementing agents
**Research date / sources accessed:** 2026-12-11 · **Updated:** 2026-12-12 for D-36, D-44 and D-48 (round three)

> **Round three (2026-12-12).** Changes in this revision:
> - Routes are final (orchestrator, 2026-12-12; supersede the D-48 page names): pages `/`, `/sample/`, `/diagnose/` (`/diagnostic` redirects to it), `/run/?id=`, `/report/?id=`, `/signin/`, `/crew/`, `/how-it-works/`, `/resources/`, `/guide/`, `/console/`, `/offline.html`; API `/api/diagnostic/*` and `/api/console/*`. The old `/sample-report/` and `/agent-console*` paths are gone.
> - Implementation: `site/sw.js` (precache list and version stamped at build by `scripts/stamp-sw.mjs`), `src/web/pwa.ts`, `src/web/lib/install.ts`, `tests/e2e/pwa.spec.mjs`. Theme colors come from `tokens.css` (`#f4f5f7` light, `#0b0d11` dark).
> - The sample report file is `site/sample/report.json`, served at `/sample/report.json` (D-48). The wage snapshot is **not** precached: it is server-only (D-36).
> - Offline (D-44): the app shows the sample report; a live run says the user is offline. Offline `/api/*` calls get `503 {"error":{"code":"offline","message":"..."}}`.
> - `site/sw.js` and `site/manifest.webmanifest` are on the Agent Console deny-list (D-32): only a reviewed commit changes them.
> - `/console*` is `Cache-Control: no-store`; `offline.html` has no inline CSS or JS, so the CSP keeps `style-src 'self'` without `'unsafe-inline'`.
> - Devices (D-44): the owner tests on a real iPhone; Android is covered by emulator tests.
> - The iOS 26 statements below come from the WebKit Safari 26.0 notes and Apple Support as read on 2026-12-11; the menu path and "Open as Web App" default are **not verified on a device yet**. Check them on the owner's iPhone before writing install copy.

**Summary of the decision:** Ship as a standards-based PWA: a manifest, a hand-written service worker, and an install UX that is aware of iOS. Do not build a native wrapper now. A Trusted Web Activity (TWA) for Google Play is an optional, low-cost follow-up. Skip an App Store wrapper unless real native features are added, because of Apple guideline 4.2.

---

## 1. Installability checklists

### 1.1 Android: Chrome, Samsung Internet, Edge (Chromium)

| # | Requirement | Exact value / note | Source |
|---|---|---|---|
| 1 | Secure origin | HTTPS (or `localhost` / `127.0.0.1` for dev). `file://` does not qualify. | [MDN installable][mdn-inst] |
| 2 | Manifest linked from **every page** | `<link rel="manifest" href="/manifest.webmanifest">` | [MDN installable][mdn-inst] |
| 3 | `name` or `short_name` | Both recommended | [web.dev criteria][wd-crit] |
| 4 | `icons` | Must include **192px and 512px** | [web.dev criteria][wd-crit] |
| 5 | `start_url` | Must be present | [web.dev criteria][wd-crit] |
| 6 | `display` | One of `fullscreen`, `standalone`, `minimal-ui`, `window-controls-overlay` (or `display_override`) | [web.dev criteria][wd-crit], [MDN installable][mdn-inst] |
| 7 | `prefer_related_applications` | Absent or `false` | [web.dev criteria][wd-crit] |
| 8 | Engagement heuristic (for `beforeinstallprompt` and the mini-infobar) | At least one click/tap, and at least 30 s viewing the page (at any time) | [web.dev criteria][wd-crit] |
| 9 | Not already installed | `beforeinstallprompt` does not fire if the app is installed | [web.dev criteria][wd-crit] |
| 10 | Service worker | **No longer required** for install. Chrome dropped the fetch-handler requirement in Chrome 108 (mobile) and 112 (desktop), and Lighthouse 11 removed the SW check. We still ship one, for offline use. | [Chrome blog][cr-criteria], [Lighthouse 11][lh11] |
| 11 | Recommended: `id` | Stable app identity. MDN says always include it. | [MDN installable][mdn-inst] |
| 12 | Recommended: `description` and `screenshots` | Shown in the richer install dialog on **Android only** | [MDN installable][mdn-inst] |

**WebAPK note:** only Chrome on devices with Google Mobile Services, and Samsung Internet on Samsung devices, install a real WebAPK (launcher and app-settings entry). Firefox, Edge, Opera and non-GMS Chrome create a browser-badged shortcut instead ([MDN installable][mdn-inst]).

**Emerging API:** MDN now documents a declarative `<install>` element and `Navigator.install()` as newer install triggers, and calls `beforeinstallprompt` a fallback ([MDN installable][mdn-inst]). Support is limited, so implement `beforeinstallprompt` first and feature-detect the newer APIs.

### 1.2 iPhone / iPad (Safari, plus other iOS browsers since 16.4)

| # | Requirement / behavior | Detail | Source |
|---|---|---|---|
| 1 | Install path | Manual only: Share sheet, then **Add to Home Screen**. iOS 26 Safari: Page Menu (…), then Share, then Add to Home Screen. **No `beforeinstallprompt`.** | [Apple support][apple-webapp] |
| 2 | Formal installability criteria | **None in iOS/iPadOS 26.** Every site added to the Home Screen opens as a web app by default, and the user can turn "Open as Web App" off. | [WebKit Safari 26.0][wk26] |
| 3 | Manifest | Still honored: icons, name, `display`, `start_url`, `id`. On iOS ≤ 18 a `display` of `standalone`/`fullscreen` (or the Apple meta tag) is what made the shortcut open as an app. | [WebKit Safari 26.0][wk26], [WebKit 16.4 push][wk-push] |
| 4 | Other browsers | Since iOS 16.4, Chrome, Edge, Firefox and Orion can also Add to Home Screen from their Share menu. The app is still WebKit. | [MDN installable][mdn-inst], [WebKit 16.4 push][wk-push] |
| 5 | Identity | iOS 16.4+ combines the user-editable name with the manifest `id` | [WebKit 16.4 push][wk-push] |
| 6 | Web Push | iOS/iPadOS **16.4+ only for Home Screen web apps**. The permission request must come from a user gesture. Uses APNs and needs no Apple Developer membership. | [WebKit 16.4 push][wk-push] |
| 7 | Icon | Provide `apple-touch-icon` at 180×180 as a fallback for older iOS; manifest icons are used when present (iOS 26) | [WebKit Safari 26.0][wk26], [Apple Safari Web Content Guide][apple-wcg] |
| 8 | Storage | Since Safari/iOS 17, per-origin quota is based on disk size and there is no prompt. Eviction happens by origin when overall quota is exceeded, and `persistent` mode exempts an origin. Home Screen apps have their own usage counter, so ITP's 7-day script-storage cap is not expected to wipe a used web app. | [WebKit storage policy][wk-storage], [WebKit ITP][wk-itp] |
| 9 | Login state | Separate storage from Safari. When added from Safari, only **cookies** are copied in (Safari 17+). | [WebKit WWDC23][wk17] |
| 10 | EU (DMA) | iOS 17.4 betas removed Home Screen web apps in the EU. Apple **reversed** this before release (1 Mar 2024), so behavior is unchanged in the EU. | [TechCrunch][tc-dma], [9to5Mac][9to5-dma] |

---

## 2. Manifest, icons, head tags

### 2.1 `/manifest.webmanifest`

```json
{
  "id": "/",
  "name": "LumenAI Blueprint",
  "short_name": "LumenAI Blueprint",
  "description": "Design and diagnose your org structure. Sample report works offline.",
  "lang": "en",
  "dir": "ltr",
  "start_url": "/?source=pwa",
  "scope": "/",
  "display": "standalone",
  "display_override": ["standalone", "minimal-ui"],
  "orientation": "any",
  "theme_color": "#0B1F3A",
  "background_color": "#FFFFFF",
  "categories": ["business", "productivity"],
  "prefer_related_applications": false,
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" },
    { "src": "/icons/maskable-192.png", "sizes": "192x192", "type": "image/png", "purpose": "maskable" },
    { "src": "/icons/maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" },
    { "src": "/icons/monochrome-512.png", "sizes": "512x512", "type": "image/png", "purpose": "monochrome" }
  ],
  "screenshots": [
    { "src": "/screenshots/report-narrow.png", "sizes": "1080x1920", "type": "image/png", "form_factor": "narrow", "label": "Sample org diagnostic report" },
    { "src": "/screenshots/report-wide.png", "sizes": "1920x1080", "type": "image/png", "form_factor": "wide", "label": "Org chart designer" }
  ],
  "shortcuts": [
    { "name": "Sample report", "short_name": "Sample", "url": "/sample?source=shortcut",
      "icons": [{ "src": "/icons/shortcut-sample-96.png", "sizes": "96x96" }] },
    { "name": "New diagnostic", "short_name": "Diagnose", "url": "/diagnose/?source=shortcut",
      "icons": [{ "src": "/icons/shortcut-diagnose-96.png", "sizes": "96x96" }] }
  ]
}
```

Notes for implementers, with member references in the [MDN manifest reference][mdn-manifest]:
- `id` must stay **stable forever**. Changing it makes browsers treat the app as a different one. If `id` is omitted, `start_url` is used as the identity, so changing `start_url` later would break that identity.
- `scope: "/"` keeps the whole site in-app. Do **not** add the Agent Console as a shortcut.
- `?source=pwa` lets analytics tell installed launches apart. Precache `/` and make the SW ignore query strings for it (`ignoreSearch`).
- The colors are placeholders. Keep `theme_color` identical to `<meta name="theme-color">`.

### 2.2 Icon set

| File | Size | Purpose | Notes |
|---|---|---|---|
| `icon-192.png`, `icon-512.png` | 192, 512 | `any` | Required by Chromium ([web.dev][wd-crit]) |
| `maskable-192.png`, `maskable-512.png` | 192, 512 | `maskable` | Keep the logo inside the central safe zone, a circle of radius 40% of the icon width. Fill the full bleed with the background color ([web.dev maskable][wd-maskable]). Test at maskable.app. |
| `monochrome-512.png` | 512 | `monochrome` | Optional (Android themed icons) |
| `apple-touch-icon.png` | 180×180 | n/a | Opaque, no transparency. iOS applies its own rounding. |
| `favicon.svg` + `favicon.ico` (32) | n/a | n/a | Browser tab |

Keep `any` and `maskable` icons as separate entries, as in the manifest above. (An earlier draft attributed a rule against `"purpose": "any maskable"` to web.dev; that wording was not found on the cited page, so it is removed. Separate entries are simply the safer design: a maskable icon's safe-zone padding makes it look small where `any` is used.)

### 2.3 `<head>` tags (every HTML page)

```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#0B1F3A">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<!-- iOS: still useful for iOS < 26 and for title/status-bar control -->
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="LumenAI">
<meta name="apple-mobile-web-app-status-bar-style" content="default"><!-- or black-translucent with safe-area padding -->
```

The meta names are from [Apple's Safari Web Content Guide][apple-wcg]. If you use `black-translucent` or `viewport-fit=cover`, pad the UI with `env(safe-area-inset-*)`. Optional: `apple-touch-startup-image` launch images. They need one image per device resolution, so skip them in v1. iOS shows `background_color` and the icon instead.

---

## 3. Service worker strategy

### 3.1 Routing table

| Request | Strategy | Rationale |
|---|---|---|
| Navigations to app shell pages (`/`, `/sample/`, `/diagnose/`, `/run/`, `/report/`, `/crew/`, `/signin/`) | **Network-first with a 3 s timeout, then precache, then `/offline.html`** | Fresh HTML when online, and it still works offline |
| Precached at install: shell HTML, core JS/CSS, icons, `/sample/report.json`, `/offline.html` (**not** the wage snapshot, which is server-only, D-36) | **Cache-first from the versioned precache** | Sample report must work fully offline (D-44) |
| Other same-origin static assets (`/assets/*`, fonts, images) | **Stale-while-revalidate** in `static-vN` | Fast, and updates on the next load ([MDN caching strategies][mdn-caching]) |
| `/.netlify/functions/*`, `/api/*` (any method) | **Network-only (D-26).** Never `cache.put`. When offline, return `503 {"error":{"code":"offline","message":"You're offline. Live diagnostics need a connection."}}` (D-44). | Live diagnostics need the network, and responses may be user-specific |
| Any other non-`GET` | **Bypass**: `return;` without calling `respondWith` | The Cache API cannot store POST, and it must not ([MDN Service Worker API][mdn-sw]) |
| `/console*` (Supabase sign-in + `super_admin`, D-40) | **Network-only, never cached, not precached.** Server sends `Cache-Control: no-store`. | Authenticated content must not persist on the device |
| Responses with `Authorization` request header, `Set-Cookie`, or `Cache-Control: no-store/private` | **Never cache** | Defense in depth |
| Cross-origin (analytics, CDNs) | Not handled (browser default) | Avoid opaque-response cache bloat |

### 3.2 Reference implementation (hand-written, ~100 lines)

```js
// /sw.js  — served from site root so scope is "/"
const VERSION = 'v2026-12-11-1';          // bump on every deploy (inject at build)
const PRECACHE = `precache-${VERSION}`;
const STATIC = `static-${VERSION}`;
const PRECACHE_URLS = [
  '/', '/sample/', '/diagnose/', '/crew/', '/signin/', '/offline.html',
  '/assets/app.js', '/assets/app.css',
  '/sample/report.json',                  // D-48; the wage snapshot is server-only (D-36)
  '/icons/icon-192.png', '/icons/icon-512.png', '/manifest.webmanifest'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(PRECACHE).then((c) => c.addAll(PRECACHE_URLS)));
  // no skipWaiting() here: page asks user first (see update flow)
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keep = [PRECACHE, STATIC];
    for (const k of await caches.keys()) if (!keep.includes(k)) await caches.delete(k);
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => { if (e.data?.type === 'SKIP_WAITING') self.skipWaiting(); });

const isApi = (u) => u.pathname.startsWith('/.netlify/functions/') || u.pathname.startsWith('/api/');
const isPrivate = (u) => u.pathname === '/console' || u.pathname.startsWith('/console/');
const cacheable = (res) => res.ok && res.type === 'basic' &&
  !/no-store|private/.test(res.headers.get('Cache-Control') || '');

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (isApi(url)) {                                       // D-26: any method, network-only
    e.respondWith(fetch(req).catch(() => new Response(JSON.stringify({ error: { code: 'offline',
      message: "You're offline. Live diagnostics need a connection." } }),
      { status: 503, headers: { 'Content-Type': 'application/json' } })));
    return;
  }
  if (req.method !== 'GET') return;                       // other POSTs: browser default
  if (isPrivate(url) || req.headers.has('Authorization')) return; // network only, never cached
  if (req.mode === 'navigate') { e.respondWith(networkFirst(e)); return; }
  e.respondWith(precacheOrSWR(e));
});

async function networkFirst(e) {
  try {
    const preload = await e.preloadResponse;
    const res = preload || await Promise.race([fetch(e.request),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000))]);
    return res;
  } catch {
    return (await caches.match(e.request, { ignoreSearch: true })) ||
           (await caches.match('/offline.html'));
  }
}

async function precacheOrSWR(e) {
  const pre = await caches.match(e.request, { cacheName: PRECACHE });
  if (pre) return pre;
  const cache = await caches.open(STATIC);
  const cached = await cache.match(e.request);
  const network = fetch(e.request).then((res) => {
    if (cacheable(res)) cache.put(e.request, res.clone());
    return res;
  }).catch(() => cached);
  if (cached) { e.waitUntil(network); return cached; }
  return network;
}
```

The lifecycle (install → waiting → activate, `clients.claim`, cache cleanup in `activate`) follows [web.dev SW lifecycle][wd-lifecycle] and [MDN Service Worker API][mdn-sw]. Strategy names follow [MDN caching strategies][mdn-caching] and [MDN offline/background operation][mdn-offline].

**Requirements:**
- Register at root with `navigator.serviceWorker.register('/sw.js', { scope: '/' })`. The default maximum scope is the directory of the SW script, so `/sw.js` gives `/` ([MDN Service Worker API][mdn-sw]).
- Pre-hash the asset filenames (`app.3f9c.js`) if the build supports it, then generate `PRECACHE_URLS` and `VERSION` at build time so they never drift.
- Request persistent storage after install so Safari and Chrome are less likely to evict the offline report: `navigator.storage.persist?.()` ([WebKit storage policy][wk-storage]).

### 3.3 Update flow (user-prompted `skipWaiting`)

```js
// app.js
if ('serviceWorker' in navigator) {
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  const promptUpdate = (w) => showToast('Update available', 'Reload', () => w.postMessage({ type: 'SKIP_WAITING' }));
  if (reg.waiting) promptUpdate(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    w.addEventListener('statechange', () => {
      if (w.state === 'installed' && navigator.serviceWorker.controller) promptUpdate(w);
    });
  });
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && reg.update());
}
```

Do not auto-`skipWaiting` while a diagnostic is in flight. Old and new code would mix in the same session ([web.dev SW lifecycle][wd-lifecycle]).

### 3.4 Hand-written SW vs Workbox

| Criterion | Hand-written (above) | Workbox (`workbox-build` `generateSW`/`injectManifest`, or `vite-plugin-pwa`) |
|---|---|---|
| Size / deps | ~3 KB, zero deps | Workbox runtime modules plus a build plugin |
| Precache manifest + revisioning | Manual or a small build script | Automatic, with hashed revisions ([Workbox docs][workbox]) |
| Routing, strategies, expiration, navigation preload | Hand-coded | Built-in (`NetworkFirst`, `StaleWhileRevalidate`, `ExpirationPlugin`) |
| Auditability (important for "never cache auth/POST") | Every line visible | Config-driven. `generateSW` hides the code, `injectManifest` keeps control. |
| Fit for a framework-free static site | Excellent | Good if Vite is already the bundler (`vite-plugin-pwa` also emits the manifest and an update-prompt hook) ([vite-plugin-pwa][vpp]) |

**Recommendation:** use the **hand-written SW** for this small static site, with a ~20-line build script that injects `VERSION` and `PRECACHE_URLS`. The routing table is short, and the security rules (API network-only, Agent Console never cached) are easier to review in plain code. If the project adopts Vite, switch to **`vite-plugin-pwa` in `injectManifest` mode**. That keeps this custom `sw.js` and has Workbox generate only the precache list.

---

## 4. Install UX

```js
// Detect installed / standalone
const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  window.matchMedia('(display-mode: fullscreen)').matches ||
  window.navigator.standalone === true;            // iOS Safari legacy flag

const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // iPadOS desktop UA

// Android / Chromium
let deferred;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();            // suppress mini-infobar; show our own button
  deferred = e;
  showInstallButton();
});
installBtn.onclick = async () => {
  if (!deferred) return;
  deferred.prompt();
  const { outcome } = await deferred.userChoice;   // 'accepted' | 'dismissed'
  deferred = null; hideInstallButton(); track('install_prompt', outcome);
};
window.addEventListener('appinstalled', () => { hideInstallButton(); track('installed'); });

// iOS: no event, so show instructions sheet
if (isIOS && !isStandalone() && !localStorage.getItem('iosHintDismissed')) showIOSSheet();
```

Event behavior follows [MDN beforeinstallprompt][mdn-bip] and the [web.dev criteria][wd-crit]. The display-mode media query is the standard check. `navigator.standalone` is the iOS-specific flag.

**iOS instruction sheet (bottom sheet, dismissible, shown after the user has opened the sample report):**
1. Tap **•••** (Page Menu) in Safari's address bar, then **Share**. On iOS 18 and earlier, tap the Share icon directly.
2. Scroll and tap **Add to Home Screen**.
3. Keep **Open as Web App** on (iOS 26), then tap **Add**.

This matches the flow in [Apple support][apple-webapp]. Include a small illustration of the Share glyph. Never show the sheet when `isStandalone()` is true. Show it again only from a "How to install" menu item, not repeatedly.

**Standalone-mode UX:** with no browser chrome there is no back button or URL bar. Provide in-app back navigation, a visible offline banner (`navigator.onLine` plus failed API calls), and disable the "Run live diagnostic" button when offline, with a link to the sample report (D-44).

**`offline.html`:** plain HTML that links one external stylesheet from the precache (for example `/assets/app.css`). No inline `<style>`, no `style=` attributes and no inline `<script>`, so the CSP needs neither `'unsafe-inline'` nor hashes.

---

## 5. Netlify specifics

### 5.1 `site/_headers` (in the publish directory)

```
/sw.js
  Cache-Control: no-cache, no-store, must-revalidate
  Content-Type: application/javascript; charset=utf-8
  Service-Worker-Allowed: /

/manifest.webmanifest
  Content-Type: application/manifest+json
  Cache-Control: public, max-age=0, must-revalidate

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/data/*
  Cache-Control: public, max-age=0, must-revalidate

/console
  Cache-Control: no-store
  X-Robots-Tag: noindex

/console/*
  Cache-Control: no-store
  X-Robots-Tag: noindex

/*
  Strict-Transport-Security: max-age=63072000; includeSubDomains; preload
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()
  X-Frame-Options: DENY
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://YOUR-PROJECT-REF.supabase.co wss://YOUR-PROJECT-REF.supabase.co; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests
```

Notes:
- The `_headers` file must be in the **publish directory** and is global across deploy contexts ([Netlify custom headers][nf-headers]). Check that the build copies it into the publish directory, since a missing file is a common failure ([Netlify forum][nf-forum]).
- Netlify's default for static assets is already `Cache-Control: public, max-age=0, must-revalidate` with ETag revalidation ([Netlify caching overview][nf-cache]). Setting `no-cache` on `sw.js` explicitly protects against later blanket rules, and browsers also bypass HTTP cache for SW update checks after 24 h ([web.dev SW lifecycle][wd-lifecycle]). Only use `immutable` on content-hashed filenames.
- **CSP (D-18):** the Claude API is called only from Netlify Functions (same origin), so the API key never reaches the browser. The browser does talk to Supabase Auth directly, so `connect-src` allows the Supabase project origin over `https:` and `wss:` (Realtime, which the Auth client may open). `YOUR-PROJECT-REF` is a placeholder the owner replaces at deploy time. `_headers` doesn't apply to function responses, so each function sets its own headers. (The build guide calls the file `public/_headers`; the publish directory here is `site/`.) Add any analytics host explicitly. `style-src` has no `'unsafe-inline'`: `offline.html` and the app use external stylesheets only (round three). `/console` and `/console/*` are listed separately because a `/console/*` rule may not match the bare `/console` path; check both on a deploy preview. Keep `worker-src 'self'` and `manifest-src 'self'`. Netlify deploys have HTTPS by default.
- **SW scope:** serve `sw.js` from `/`, not `/js/sw.js`. `Service-Worker-Allowed` is only needed if the script ever moves to a subdirectory.
- Netlify Functions responses should set `Cache-Control: no-store` themselves, as belt and braces alongside the SW network-only rule.

---

## 6. Native wrapper decision

| Need | PWA (iOS 26 / Android) | TWA (Android, Bubblewrap/PWABuilder) | Capacitor (iOS + Android) |
|---|---|---|---|
| Install on home screen | Yes | Yes (Play Store) | Yes (both stores) |
| Store presence / search | No | **Google Play** | App Store + Play |
| Push notifications | Android: yes. iOS: 16.4+ Home Screen apps only ([WebKit][wk-push]) | Yes | Yes, incl. older iOS |
| Background tasks / sync, geofencing | Limited (none on iOS) | Chrome capabilities only | Yes |
| Biometrics (Face ID / fingerprint) | WebAuthn passkeys only | WebAuthn | Native biometric plugins |
| In-app purchases | No (web payments/Stripe instead) | Play Billing via Digital Goods API | StoreKit / Play Billing |
| Contacts, NFC, broad file system | Partial on Android, minimal on iOS | Android web APIs | Yes |
| Enterprise MDM distribution | Web clip / URL only | Managed Play | Full MDM (ABM / Managed Play) |
| Review / policy risk | None | Low. Needs Digital Asset Links (`/.well-known/assetlinks.json`) and the Play policies ([Chrome TWA quick start][twa-qs]). | **Apple 4.2:** an app must be more than "a repackaged website" ([Apple guidelines][apple-42]) |
| Build/maintenance cost | Lowest | Low (one wrapper, web updates instantly) | Medium–high (two native projects, store releases) |

**Recommendation for LumenAI Blueprint:** **stay a PWA.** The app's value (org design, sample report, Claude-backed diagnostics) uses no native-only API. iOS 26 makes Add-to-Home-Screen-as-app the default ([WebKit 26][wk26]), and Chrome installs it as a WebAPK. **Optional later:** package a **TWA** with Bubblewrap or PWABuilder for Google Play discoverability ([MDN installable][mdn-inst], [Chrome TWA quick start][twa-qs]). Revisit Capacitor only if the product needs App Store presence, native biometrics, IAP or MDM. If it does, add real native features first, because a thin WebView wrapper risks rejection under guideline 4.2 ([Apple guidelines][apple-42]).

---

## 7. Testing installability

| Tool | What to check | Note |
|---|---|---|
| Lighthouse | Performance, best practices, SEO, accessibility | **The PWA category was removed in Lighthouse 12.0.0** (Apr 2024, shipped in Chrome 126 DevTools) ([Lighthouse changelog][lh-changelog], [GitHub #15535][lh-issue]). Do not treat a Lighthouse "PWA badge" as a gate. |
| Chrome DevTools, then Application panel | **Manifest** pane: installability errors, icon and maskable preview, `id`. **Service workers**: status, "Update on reload", offline toggle. **Cache storage**: verify that no `/.netlify/functions/*`, `/api/*` or `/console` entries exist, and that the wage snapshot is not cached (D-36). | Primary desktop check |
| Android emulator (Android Studio emulator with Chrome; D-44: no real Android device is planned) | Install via the custom button and the menu. Confirm the WebAPK (app info shows "LumenAI"; WebAPK minting needs Play services in the emulator image). Airplane mode: launch, open the sample report, and check that the live diagnostic shows an offline message. Deploy a new version and check that the update toast appears. | Use `chrome://inspect` for remote DevTools |
| iPhone real device, the owner's (D-44) | Add to Home Screen via Safari **and** Chrome. Check icon, title, status bar, safe areas. Offline sample report. Login cookie behavior. Instruction sheet never appears in standalone. | Safari Web Inspector via Mac |
| Automated | Playwright test: SW registers, the precache contains `/sample/report.json` and not the wage snapshot, POST, `/api/*` and `/console` routes are absent from caches, offline `/api/*` returns the D-44 error body | Run in CI against Netlify deploy previews |

---

## 8. Sources (all accessed 2026-12-11)

- [mdn-pwa]: MDN, Progressive web apps. https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps
- [mdn-inst]: MDN, Making PWAs installable. https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
- [mdn-manifest]: MDN, Web application manifest (member reference). https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest
- [mdn-sw]: MDN, Service Worker API. https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API
- [mdn-caching]: MDN, Caching (PWA guide). https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Caching
- [mdn-offline]: MDN, Offline and background operation. https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Offline_and_background_operation
- [mdn-bip]: MDN, `beforeinstallprompt` event. https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeinstallprompt_event
- [wd-crit]: web.dev, What does it take to be installable? https://web.dev/articles/install-criteria
- [wd-lifecycle]: web.dev, The service worker lifecycle. https://web.dev/articles/service-worker-lifecycle
- [wd-maskable]: web.dev, Adaptive icon support with maskable icons. https://web.dev/articles/maskable-icon
- [cr-criteria]: Chrome for Developers, Revisiting Chrome's installability criteria. https://developer.chrome.com/blog/update-install-criteria
- [lh11]: Chrome for Developers, What's new in Lighthouse 11. https://developer.chrome.com/blog/lighthouse-11-0
- [lh-changelog]: Lighthouse changelog (12.0.0, PWA category removal). https://github.com/GoogleChrome/lighthouse/blob/main/changelog.md
- [lh-issue]: Lighthouse issue #15535, Remove PWA Category. https://github.com/GoogleChrome/lighthouse/issues/15535
- [wk26]: WebKit, WebKit Features in Safari 26.0 ("Every site can be a web app"). https://webkit.org/blog/17333/webkit-features-in-safari-26-0/
- [wk-push]: WebKit, Web Push for Web Apps on iOS and iPadOS. https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
- [wk-storage]: WebKit, Updates to Storage Policy. https://webkit.org/blog/14403/updates-to-storage-policy/
- [wk-itp]: WebKit, Full Third-Party Cookie Blocking and More (7-day cap; Home Screen apps note). https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/
- [wk17]: WebKit, News from WWDC23: WebKit Features in Safari 17 beta. https://webkit.org/blog/14205/news-from-wwdc23-webkit-features-in-safari-17-beta/
- [apple-webapp]: Apple Support, Turn a website into an app in Safari on iPhone. https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios
- [apple-wcg]: Apple, Safari Web Content Guide: Configuring Web Applications. https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariWebContent/ConfiguringWebApplications/ConfiguringWebApplications.html
- [apple-42]: Apple, App Review Guidelines (4.2 Minimum Functionality). https://developer.apple.com/app-store/review/guidelines/
- [tc-dma]: TechCrunch, Apple reverses decision about blocking web apps on iPhones in the EU (2024-03-01). https://techcrunch.com/2024/03/01/apple-reverses-decision-about-blocking-web-apps-on-iphones-in-the-eu/
- [9to5-dma]: 9to5Mac, iOS 17.4 won't remove Home Screen web apps in the EU after all. https://9to5mac.com/2024/03/01/apple-home-screen-web-apps-ios-17-eu/
- [nf-headers]: Netlify Docs, Custom headers. https://docs.netlify.com/manage/routing/headers/
- [nf-cache]: Netlify Docs, Caching overview. https://docs.netlify.com/build/caching/caching-overview/
- [nf-forum]: Netlify Support Forum, `_headers` file not affecting the site. https://answers.netlify.com/t/headers-file-not-affecting-the-site/24056
- [twa-qs]: Chrome for Developers, Trusted Web Activity quick start (Bubblewrap). https://developer.chrome.com/docs/android/trusted-web-activity/quick-start
- [workbox]: Chrome for Developers, Workbox. https://developer.chrome.com/docs/workbox
- [vpp]: vite-plugin-pwa documentation. https://vite-pwa-org.netlify.app/

[mdn-pwa]: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps
[mdn-inst]: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
[mdn-manifest]: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest
[mdn-sw]: https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API
[mdn-caching]: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Caching
[mdn-offline]: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Offline_and_background_operation
[mdn-bip]: https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeinstallprompt_event
[wd-crit]: https://web.dev/articles/install-criteria
[wd-lifecycle]: https://web.dev/articles/service-worker-lifecycle
[wd-maskable]: https://web.dev/articles/maskable-icon
[cr-criteria]: https://developer.chrome.com/blog/update-install-criteria
[lh11]: https://developer.chrome.com/blog/lighthouse-11-0
[lh-changelog]: https://github.com/GoogleChrome/lighthouse/blob/main/changelog.md
[lh-issue]: https://github.com/GoogleChrome/lighthouse/issues/15535
[wk26]: https://webkit.org/blog/17333/webkit-features-in-safari-26-0/
[wk-push]: https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
[wk-storage]: https://webkit.org/blog/14403/updates-to-storage-policy/
[wk-itp]: https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/
[wk17]: https://webkit.org/blog/14205/news-from-wwdc23-webkit-features-in-safari-17-beta/
[apple-webapp]: https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios
[apple-wcg]: https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariWebContent/ConfiguringWebApplications/ConfiguringWebApplications.html
[apple-42]: https://developer.apple.com/app-store/review/guidelines/
[tc-dma]: https://techcrunch.com/2024/03/01/apple-reverses-decision-about-blocking-web-apps-on-iphones-in-the-eu/
[9to5-dma]: https://9to5mac.com/2024/03/01/apple-home-screen-web-apps-ios-17-eu/
[nf-headers]: https://docs.netlify.com/manage/routing/headers/
[nf-cache]: https://docs.netlify.com/build/caching/caching-overview/
[nf-forum]: https://answers.netlify.com/t/headers-file-not-affecting-the-site/24056
[twa-qs]: https://developer.chrome.com/docs/android/trusted-web-activity/quick-start
[workbox]: https://developer.chrome.com/docs/workbox
[vpp]: https://vite-pwa-org.netlify.app/
