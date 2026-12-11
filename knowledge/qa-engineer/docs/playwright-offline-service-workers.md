# Offline and service-worker testing in Playwright
Source: https://playwright.dev/docs/service-workers ; https://playwright.dev/docs/api/class-browsercontext (setOffline, serviceWorkers, route) ; https://playwright.dev/docs/emulation#offline
Retrieved: 2026-12-11

## Hard limit
**Service workers are only supported in Chromium-based browsers.** Offline/PWA specs therefore
run in a Chromium project only; iOS Safari offline behaviour can't be automated with Playwright.

## Turning service workers on/off
- `use: { serviceWorkers: 'block' }` disables them (more predictable, faster tests). Default is
  `'allow'`. Block in mocking projects; allow in the PWA project.

## Waiting for the service worker
```js
const swPromise = context.waitForEvent('serviceworker');
await page.goto('/');
const sw = await swPromise;               // fired BEFORE it controls the page
await page.evaluate(async () => {         // implementation-agnostic activation wait from the docs
  const reg = await navigator.serviceWorker.getRegistration();
  if (reg.active?.state === 'activated') return;
  await new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r));
});
```
- `context.serviceWorkers()` lists current workers (`Worker[]`), Chromium only.

## Network events with a service worker
- Requests made **by the service worker** appear on `context.on('request' | 'response' |
  'requestfinished' | 'requestfailed')`, are routable with `context.route()`, and have
  `request.serviceWorker()` set; calling `request.frame()` on them **throws**.
- For page requests answered by the SW's fetch handler, `response.fromServiceWorker()` is `true`,
  and those page-side requests are **not routable**.
- Route only SW traffic: inside `context.route('**', …)` check `route.request().serviceWorker()`.
- Known limitation: requests for an updated SW main script can't be routed (issue #14711).

## Going offline
- `await context.setOffline(true)` (or `use: { offline: true }`) emulates no network for the
  context. It affects requests through the browser's regular network stack: navigations,
  `fetch()`, `XMLHttpRequest`. WebRTC is not affected.
- WebSocket behaviour offline differs by browser (emulation page); don't use offline emulation to
  test WebSocket loss.

## Typical offline spec shape
1. Project with Chromium device (e.g. `devices['Pixel 7']`) and `serviceWorkers: 'allow'`.
2. `page.goto('/')`, wait for activation (above), `page.reload()` so the SW controls the page.
3. `context.setOffline(true)`, navigate to the cached route.
4. Assert content renders and, where useful, that responses came `fromServiceWorker()`.
5. Assert the offline UI: banner in `role="status"`, live-run button disabled with a text reason.

## What this means for LumenAI
- The required "offline sample report" test (qa-engineer role, D-15) belongs in a `pwa` Chromium
  project: first visit online, then offline, then `/sample` must render the org chart and cost table
  from the precache with **no API call**, and the "Run live" control must be disabled.
- Assert API calls are never served from the cache: after going offline, a live-run attempt must
  fail visibly, not return stale JSON (docs/04 §6: API is network-only).
- Keep mocking specs (`page.route`) in projects with `serviceWorkers: 'block'`; mixing a live SW
  with routes makes requests silently bypass the mocks.
- Real-device offline/installed-PWA checks on iPhone remain on the manual release checklist.
