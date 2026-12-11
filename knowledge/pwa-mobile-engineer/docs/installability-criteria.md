# Installability criteria (Chromium, other browsers, iOS)
Source: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
https://web.dev/articles/install-criteria
https://web.dev/learn/pwa/installation
Retrieved: 2026-12-11

## Hard requirements (MDN + web.dev)
1. Served over **HTTPS**, or from `localhost` / `127.0.0.1` (any port) in development. `file://` does **not** qualify, even though it counts as a secure context.
2. A manifest linked from **every page** of a multi-page app.
3. Chromium (Chrome, Samsung Internet, Edge) manifest members:
   - `name` or `short_name`
   - `icons` containing a **192px** and a **512px** icon
   - `start_url`
   - `display` and/or `display_override`; web.dev lists the accepted `display` values as `fullscreen`, `standalone`, `minimal-ui` or `window-controls-overlay`
   - `prefer_related_applications` absent or `false`
4. Recommended, not required: `id` (MDN "Always include an id").
5. A service worker is **not** an installability requirement (MDN note). It is for offline use.

## Chrome's extra conditions for `beforeinstallprompt` / mini-infobar (web.dev)
- The app is not already installed.
- Engagement heuristic: the user clicked or tapped the page at least once (at any time, even on an earlier load), **and** spent at least **30 seconds** viewing it (at any time).
- web.dev "Installation": the installability check can take several seconds after the response arrives.

## Platform behavior
- Android: only **Chrome on devices with Google Mobile Services** and **Samsung Internet on Samsung devices** mint a WebAPK (real launcher entry, appears in Settings > Apps, can't be installed twice, metadata can update). Firefox, Edge, Opera, Brave and non-GMS Chrome create a **browser-badged shortcut** instead, with no install-only capabilities.
- iOS/iPadOS: no install prompt and no `beforeinstallprompt`. The user adds the app manually via the Share menu > **Add to Home Screen**. Since iOS 16.4 this works from Safari, Chrome, Edge, Firefox and Orion (MDN). See `ios-install-and-standalone.md`.
- Desktop: Chromium browsers install manifest apps; Safari 17+ on macOS Sonoma has File > Add to Dock for any site; Firefox desktop doesn't install manifest PWAs (MDN).
- `description` and `screenshots` enrich the install dialog **on Android only** (MDN).

## Newer install triggers (MDN)
MDN now documents a declarative `<install>` element and `Navigator.install()`, and describes `beforeinstallprompt` as an older mechanism to use only as a fallback. Support is limited, so feature-detect them (see `install-prompt-android.md`).

## Checklist for review
- [ ] Production origin is HTTPS (Netlify gives this by default).
- [ ] `<link rel="manifest">` in every HTML file, including `offline.html` and the sample report page.
- [ ] Manifest has `name`, `short_name`, `start_url`, `display`, 192 and 512 icons, and no `prefer_related_applications: true`.
- [ ] Chrome DevTools > Application > Manifest shows no installability errors.

## What this means for LumenAI
- Netlify's HTTPS plus the manifest is enough to install. The SW serves offline use (the D-15 sample report), not installability.
- Install UI must stay hidden by default: it only appears after `beforeinstallprompt` (Chromium) or on detected iOS Safari in a browser tab.
- Because of the 30-second and one-tap heuristic, don't expect the prompt on the first second of the landing page. Offer install after the visitor has read the sample report.
