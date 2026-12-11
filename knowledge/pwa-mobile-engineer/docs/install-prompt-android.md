# In-app install on Android/Chromium: beforeinstallprompt, appinstalled, <install>
Source: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/How_to/Trigger_install_prompt
https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeinstallprompt_event
https://web.dev/articles/customize-install
https://web.dev/learn/pwa/detection
Retrieved: 2026-12-11

## beforeinstallprompt flow
1. Hide the install button by default (`hidden`). Many browsers can't install.
2. `window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; showButton(); })`
   - `preventDefault()` stops the browser's own UI (the mobile mini-infobar).
   - The event is a `BeforeInstallPromptEvent`. MDN marks `prompt()` non-standard/experimental.
   - No guaranteed timing; it "usually happens on page load".
3. On the button **click**: `deferred.prompt()`, then read the outcome:
   - web.dev: `const { outcome } = await deferred.userChoice` -> `'accepted'` or `'dismissed'`.
   - MDN: `const result = await deferred.prompt(); result.outcome`.
   - Robust code reads `prompt()`'s resolved value and falls back to `userChoice`.
4. **`prompt()` works only once per event.** Clear the reference afterwards. If dismissed, wait for the event to fire again (web.dev: typically right after `userChoice` resolves).

The event will not fire if the app is installed, fails the criteria, or can't be installed on this device (MDN).

## Detect installation
- `appinstalled` fires on Chromium however the app was installed (your button, address bar, menu). Use it to hide the promo and clear the deferred event.
- On Android WebAPK it fires when the user **accepts the dialog**, not when the APK finishes installing, which can take a few seconds (web.dev Detection).

## Detect launch mode
```js
matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
```
web.dev's `getPWADisplayMode()` checks `document.referrer.startsWith('android-app://')` (TWA), then `browser`, `standalone` (or `navigator.standalone`), `minimal-ui`, `fullscreen`, `window-controls-overlay`. Listen for `change` on the `matchMedia` list to track switches.

## Newer mechanisms (MDN, limited support)
- `<install>` element: renders a browser install button with no JS. Fallback content inside renders where unsupported. Fires `installresult` with `e.result` = `success` | `aborted` | `invalid-data`.
- `navigator.install()`: returns a promise. Can take `{ manifest }` for other apps.
- Both find the app via the manifest `id`, so include one. MDN now recommends these, with `beforeinstallprompt` as the fallback.
- `navigator.getInstalledRelatedApps()` can tell whether the PWA is already installed (needs a `related_applications` `webapp` entry).

## UX guidance (web.dev)
Promote install to users who come back often. Removing browser toolbars gives more screen space. Don't nag: show an unobtrusive button, and hide it once installed or in standalone mode.

## What this means for LumenAI
- Feature-detect in this order: `'install' in navigator` -> use `navigator.install()`; else the stored `beforeinstallprompt` event; else, if iOS Safari in a browser tab, show Share-sheet instructions (`ios-install-and-standalone.md`); else show nothing.
- Never show install UI in standalone mode or after `appinstalled`. Remember a dismissal (localStorage) for e.g. 14 days so we don't nag.
- Copy is Wren's (Apple HIG) and the ux-writing skill's: "Install LumenAI", no promises.
- See `examples/03-install-prompt.mjs` for a tested state machine.
