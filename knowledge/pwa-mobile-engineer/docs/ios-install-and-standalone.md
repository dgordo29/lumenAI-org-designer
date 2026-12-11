# Installing on iOS / iPadOS and detecting standalone mode
Source: https://web.dev/learn/pwa/installation
https://web.dev/learn/pwa/detection
https://web.dev/articles/customize-install
https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/display-mode
Retrieved: 2026-12-11

## How users install (web.dev "Installation")
- There is **no browser install prompt** on iOS/iPadOS. PWAs are "home screen web apps", added manually:
  1. Open the **Share** menu (bottom or top of the browser).
  2. Tap **Add to Home Screen**.
  3. Confirm or edit the name (the user can change it).
  4. Tap **Add**.
- MDN: on iOS 16.3 and earlier only Safari can do this. On **iOS 16.4+** it works from the Share menu in Safari, Chrome, Edge, Firefox and Orion.
- No `beforeinstallprompt` and no `appinstalled` on iOS. Install UI there is instructions only.

## Icon
- web.dev recommends `<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">` in `<head>`. Without an Apple-specific icon, the home-screen icon may be a **screenshot of the page**.
- Repo doc 03 recommends 180×180, opaque. Apple applies its own mask.

## Display mode on iOS (web.dev, updated 2024-09)
- Only `standalone` is supported: `minimal-ui` falls back to a **browser shortcut**, and `fullscreen` falls back to `standalone`.
- iOS home-screen apps appear in Spotlight, Siri Suggestions and App Library search. They **lack badging and app shortcuts**.
- Note: repo doc 03 cites the WebKit Safari 26 release notes saying every site added to the Home Screen opens as a web app by default on iOS 26. I could not fetch the WebKit blog (host blocked in this session), so I can't verify it here. Keep `display: "standalone"` either way: it works on every iOS version.

## Storage isolation (web.dev "Detection")
- No URL or navigation transfer between Safari and the installed icon. Each installed icon has **its own storage**, isolated from Safari tabs and from other icons. A user who signed in in Safari must sign in again in the installed app.
- Repo doc 03 adds (citing WebKit, not verified here) that Safari 17+ copies cookies at install time. Supabase JS keeps its session in localStorage by default, so expect a **fresh sign-in** in the installed app.

## Detecting standalone
- CSS: `@media (display-mode: standalone) { ... }`. The media feature reflects the mode actually in use (MDN).
- JS (web.dev `getPWADisplayMode`): `matchMedia('(display-mode: standalone)').matches || navigator.standalone`. `navigator.standalone` is Apple's non-standard boolean, `true` when launched from the Home Screen. Use it as a fallback alongside the media query.
- Detecting "iOS Safari in a tab" to show instructions requires user-agent sniffing (iPhone/iPad/iPod, or "Macintosh" plus touch for iPadOS). Keep it narrow and fail closed: show nothing if unsure.

## Push and badging (brief)
- web.dev: iOS home-screen apps lack badging. LumenAI has no push or badging requirement, so neither is planned. If one is added, it needs an owner decision, plus a review by the security-engineer.

## What this means for LumenAI
- `<head>` on every page: manifest link, `theme-color`, `apple-touch-icon` (180×180 opaque), viewport with `viewport-fit=cover`, and safe-area padding via `env(safe-area-inset-*)`.
- iOS Safari in a tab (not standalone, not dismissed): show a small, dismissible sheet: "Tap Share, then Add to Home Screen." Use Apple's Share glyph described in text, and an accessible name for the button.
- After install the user signs in again (Supabase Auth, D-07). The D-15 sample report works without sign-in, so first launch is still useful offline.
- Test on a real iPhone before release (agent role). Playwright WebKit doesn't emulate the Home Screen.
