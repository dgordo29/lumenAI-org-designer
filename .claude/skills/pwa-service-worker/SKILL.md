---
name: pwa-service-worker
description: "Make LumenAI an installable, offline-capable PWA: manifest, service worker, caching rules, install UX on iOS and Android. Use when working on site/manifest.webmanifest, sw.js or install prompts."
user-invocable: false
---
# PWA: manifest, service worker, caching

Source: `docs/03-pwa-installability.md`.

- Android/Chrome install needs HTTPS, a linked manifest with `name`/`short_name`, 192 and 512 px icons, `start_url` and `display: standalone`. A service worker is not required (since Chrome 108), but we ship one for offline.
- iOS: no `beforeinstallprompt`. Show a "Share → Add to Home Screen" sheet. iOS 26 opens Home Screen sites as web apps by default. Include `apple-touch-icon` and the `apple-mobile-web-app-*` tags.
- Manifest: stable `id`, `scope: "/"`, `start_url: "/?source=pwa"`, separate `maskable` icons, screenshots, theme and background colors from Sable's tokens.
- Hand-written `site/sw.js` at the root:
  - **precache**: the app shell, the offline page and `sample/report.json` (D-15). **Never** the wage snapshot: it is server-only (D-36)
  - stale-while-revalidate for other static GET requests
  - **never cache** `/api/*`, `/.netlify/*`, any POST, `/console*`, or Supabase auth requests
  - `/api/*` is **network-only** (D-26): offline, return a 503 JSON error (`{ error: { code: "offline", message } }`); the app shows the sample report and live runs say the user is offline (D-44)
  - The console can't edit `site/sw.js` or `site/manifest.webmanifest` (D-32)
- Versioned cache names. On update, show a "New version — Reload" prompt (no silent `skipWaiting`).
- `_headers`: `sw.js` gets `Cache-Control: no-cache`; the manifest gets `Content-Type: application/manifest+json`.
- Lighthouse 12 has no PWA category. Test with the DevTools Application panel and on real devices.
