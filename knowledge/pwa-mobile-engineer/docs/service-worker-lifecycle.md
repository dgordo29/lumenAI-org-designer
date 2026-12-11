# Service worker lifecycle and update flow
Source: https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers
https://web.dev/articles/service-worker-lifecycle
https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerGlobalScope/skipWaiting
https://developer.mozilla.org/en-US/docs/Web/API/Clients/claim
Retrieved: 2026-12-11

## Registration
- Service workers need HTTPS; `localhost` also counts as secure (MDN).
- `navigator.serviceWorker.register('/sw.js', { scope: '/' })`. The **default scope is the directory of the script**, so put `sw.js` at the site root for scope `/`. A broader scope than the script path fails unless the server sends `Service-Worker-Allowed`.
- If the script fails to download, parse or run, the `register()` promise rejects and the worker is discarded.
- Check `navigator.serviceWorker.controller` to see whether the current page is controlled (null when it isn't).

## First install
1. `install` is the first event, and it fires once per worker version. Pass a promise to `event.waitUntil()`. If it rejects, install fails and the worker is thrown away. So precached files become a guaranteed dependency.
2. `activate` fires next (immediately for the very first worker).
3. **Pages that loaded without a SW stay uncontrolled until reloaded.** "If your page loads without a service worker, neither will its subresources" (web.dev). `clients.claim()` in `activate` takes control of open pages immediately and fires `controllerchange` in them.

## Updates (web.dev)
- Update checks run on navigation to an in-scope page, and on functional events (`push`, `sync`) unless one ran within the last **24 hours**. `register()` with a *changed* script URL also triggers one.
- Most browsers (Chrome 68+) **ignore HTTP caching headers** when checking the SW script itself. `updateViaCache` on `register()` changes this.
- A worker is "new" if it is **byte-different**. The new worker installs alongside the old one, gets its own `install`, then **waits** until the old worker controls zero clients. A refresh is not enough: clients overlap during navigation.
- A 404, parse error, thrown error or rejected install discards the new worker and keeps the old one.
- `reg.update()` triggers a manual check. For long-lived tabs, call it on an interval (web.dev suggests e.g. hourly).
- **Don't version the SW URL** (`sw-v2.js`). An old SW serving cached HTML that registers `sw-v1.js` can lock users on the old version forever.

## Activation and cleanup
- `activate` is the place to delete old caches and migrate storage. Promises passed to `waitUntil()` here **buffer** `fetch`/`push`/`sync` events until done (web.dev, MDN).
- Pattern: versioned cache names (`static-v2`) plus a keep-list; delete everything else in `activate`.

## `skipWaiting()` and `clients.claim()`: cautions
- `self.skipWaiting()` makes the waiting worker activate as soon as it is installed (it still installs). It returns a promise that can be ignored.
- MDN pairs it with `clients.claim()` so updates take effect at once for all clients.
- Cautions (web.dev):
  - The waiting phase exists so only **one version** of your site runs at a time. Skipping it means pages loaded by v1 can be served by v2's fetch handler and caches, with mismatched HTML/JS.
  - `clients.claim()` makes the SW control pages that loaded **without** it, which "can be troublesome" if the SW serves pages differently from the network.
  - Both are races, so timing-sensitive.
- web.dev suggests calling `skipWaiting()` from a `postMessage()` after a **user interaction**: the "Reload to update" pattern.

## Observing updates in the page
- `reg.installing`, `reg.waiting`, `reg.active`. `reg` fires `updatefound`; `worker.state` moves through `installing` -> `installed` -> `activating` -> `activated` (or `redundant`); listen for `statechange`.
- `navigator.serviceWorker` fires `controllerchange` when a new worker takes control. Reload once at that point.

## Dev tools
- DevTools "Update on reload" refetches and installs on every navigation and skips waiting. "Skip waiting" button promotes a waiting worker.
- Shift-reload bypasses the SW entirely (in the spec).

## What this means for LumenAI
- `site/sw.js` at the root, scope `/`, one stable URL. Bump an in-file `VERSION` constant per deploy (byte change) so the update flow starts.
- No `skipWaiting()` in `install`. On `updatefound` -> `installed` with an existing controller, show a "New version available, Reload" prompt. On click, `postMessage({type:'SKIP_WAITING'})`, then reload on `controllerchange`. This matches the agent role ("versioned update with a Reload prompt").
- `clients.claim()` in `activate` is acceptable for us because the shell is the same whether served by the network or the SW. Never use it as a substitute for the reload prompt.
- Make sure `_headers` doesn't give `sw.js` a long cache lifetime. Browsers mostly ignore it for the SW script, but not for `importScripts()`.
