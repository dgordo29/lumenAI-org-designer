# pwa-mobile-engineer knowledge

Reference notes from official docs (MDN, web.dev) and worked examples for `site/manifest.webmanifest`, `site/sw.js`, icons and install UX. Owner decisions in `docs/decisions.md` (D-01 to D-48) override anything here. Round three (2026-12-12): the wage snapshot is server-only and never precached (D-36); offline `/api/*` returns `503 {"error":{"code":"offline","message":...}}` (D-44); `site/sw.js` and `site/manifest.webmanifest` are console deny-listed (D-32); routes per D-48 (`/sample`, `/diagnostic`, `/console`); real-device testing is the owner's iPhone, Android by emulator (D-44).

## docs/
- `docs/web-app-manifest.md`: manifest members, `id` / `start_url` / `scope` / `display` rules, icons and maskable safe zone. Also notes a contradiction with doc 03 on `"any maskable"`.
- `docs/installability-criteria.md`: Chromium's required members, HTTPS, the engagement heuristic, Android WebAPK vs shortcut, iOS manual install.
- `docs/service-worker-lifecycle.md`: register, install, activate, waiting, update checks, and cautions on `skipWaiting()` / `clients.claim()`, plus the Reload-prompt pattern.
- `docs/caching-strategies.md`: Cache API, cache-first, SWR, network-first, network-only, and LumenAI's routing table (never cache `/api/*`; network-only approved as D-26).
- `docs/offline-fallback.md`: navigation-only offline page, navigation preload, and offline page behavior.
- `docs/install-prompt-android.md`: `beforeinstallprompt`, `prompt()` once, `userChoice`, `appinstalled`, `<install>` / `navigator.install()`.
- `docs/ios-install-and-standalone.md`: Add to Home Screen steps, `apple-touch-icon`, `display-mode` and `navigator.standalone`, storage isolation, push/badging scope.

## examples/
- `examples/01-manifest.webmanifest` + `examples/01-manifest-and-icons.md`: a minimal correct manifest, an icon spec table and the head tags.
- `examples/02-service-worker/`: `sw.js` (versioned precache, network-only `/api/*` per D-26, cache-first static, network-first navigations, offline page, user-confirmed update), plus `index.html`, `app.js`, `offline.html` and the `verify.mjs` harness.
- `examples/03-install-prompt.mjs` + `.test.mjs`: install UI state machine for Android/Chromium (`beforeinstallprompt`, `navigator.install`) and iOS instructions.

## How examples were verified (2026-12-11)
- **01 + 02:** `cd examples/02-service-worker && NODE_PATH=/opt/node-tools/node_modules node verify.mjs` gave **10 checks passed**. It uses Playwright 1.63 with headless Chromium against a Node static server on 127.0.0.1, and covers: SW registration and control; precache contents under a versioned name; `/api/me` reaching the network twice and never appearing in any cache; manifest criteria, including real PNG pixel sizes; Chromium parsing the manifest with no errors; offline reload served from cache, with the server stopped; `/?source=pwa` served offline (`ignoreSearch`); an uncached page falling back to `offline.html`; offline `/api` returning `503 {"offline":true}`; and the update flow (new SW waits, Reload banner, click activates it, old cache deleted). A broken manifest copy fails the criteria check. CDP `getInstallabilityErrors` is not trusted, because it returned `[]` for a broken manifest in headless mode.
- 2026-12-12 round three: the example's offline body changed to the D-44 shape and `offline.html` now loads `offline.css` and `offline.js` (no inline CSS or JS, so the CSP needs no `'unsafe-inline'`); `verify.mjs` also checks there is no inline code. Re-ran: **10 checks passed**.
- **03:** `node --test examples/03-install-prompt.test.mjs` gave **6 passed**. Logic only, with fakes.
- 2026-12-11 round two: `sw.js` already treats `/api/*` (and `/.netlify/functions/*`) as network-only with an offline `503` JSON reply, which is exactly D-26; no code change. Re-ran `verify.mjs` the same day: **10 checks passed** (including "/api/* responses are fetched from network and never cached" and "offline: /api/* returns 503").
- Not verified here: a real Android install dialog, iOS Add to Home Screen, and WebKit behavior. The owner tests on a real iPhone; Android is covered by emulator tests (D-44).
