# Offline fallback page
Source: https://web.dev/articles/offline-fallback-page
https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers
Retrieved: 2026-12-11

## Pattern (web.dev)
- Precache an `offline.html` in `install`. web.dev uses `cache.add(new Request(OFFLINE_URL, { cache: 'reload' }))` so the copy comes from the network, not the HTTP cache.
- In `fetch`, handle **only navigation requests** (`event.request.mode === 'navigate'`):
  1. Use `await event.preloadResponse` if navigation preload is on.
  2. Otherwise `fetch(event.request)`; network first.
  3. In `catch` (a network error only, **not** 4xx/5xx), return the cached `offline.html`.
- Let every other request fall through (no `respondWith`), so the browser handles it normally.
- Enable navigation preload in `activate` when `'navigationPreload' in self.registration`.
- The web.dev sample calls `skipWaiting()` and `clients.claim()`. That suits a fallback-only SW, but a SW that precaches a versioned shell should prefer the user-confirmed update (see `service-worker-lifecycle.md`).

## The offline page itself (web.dev)
- Self-contained: inline CSS and JS, no external dependencies.
- Offer a manual **Reload** button.
- Reload automatically on the `online` event.
- Poll the server (web.dev polls `fetch('.')` every 2.5 s and reloads on status 200–499) to cover "device online, server down".

## Navigation preload (MDN)
- Starts the navigation request in parallel with SW startup, avoiding a delay when the SW has to boot. Read it via `event.preloadResponse`. Must be enabled in `activate`: `self.registration.navigationPreload.enable()`.

## What this means for LumenAI
- `site/offline.html`: plain-language copy (ux-writing skill): "You're offline. The sample report still works." Link to the cached sample report, plus a Reload button. Inline styles that respect `prefers-color-scheme` and `prefers-reduced-motion`. Link the manifest.
- Starting a live diagnostic needs the network and a Supabase session. When offline the app should say so, not queue the run: a queued POST would bypass the quota check order (D-11).
- Order for navigations: network -> cached copy of that page (shell) -> `offline.html`.
