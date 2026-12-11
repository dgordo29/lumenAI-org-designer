# Web App Manifest: members, identity, scope and icons
Source: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest
https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/id
https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/scope
https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/start_url
https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/display
https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/icons
https://web.dev/articles/maskable-icon
Retrieved: 2026-12-11

## Basics
- A manifest is one JSON object; its top-level keys are "members". All members are optional in the spec, but installability needs some (see `installability-criteria.md`).
- Link it from the `<head>` of every page: `<link rel="manifest" href="/manifest.webmanifest">`.
- `.webmanifest` is the registered extension; serve it as `Content-Type: application/manifest+json` (browsers also accept `.json` / `application/json`).
- If fetching the manifest needs credentials, add `crossorigin="use-credentials"` (even same-origin). Ours must not need credentials.
- MDN notes `dir`, `lang` and `iarc_rating_id` are **not implemented** by browsers. Harmless to include, but don't rely on them.
- Splash screens (where shown) are generated from `name`, `background_color` and `icons`.

## `id` (app identity)
- A URL string, resolved against the **origin of `start_url`**; must be same-origin with it. Fragments are dropped, query strings kept.
- If missing or invalid, `start_url` is used as the identity.
- A manifest whose `id` matches an installed app is treated as an **update** of that app, even from a new URL; a different `id` is a **different app**.
- MDN: "always include an `id`"; use a root-relative path with a leading `/` (e.g. `"id": "/"`). It need not be inside `scope`.

## `start_url`
- URL opened at launch. Relative values resolve against the manifest URL. Must be same-origin with the page that links the manifest, else the installing page URL is used.
- It is a **hint**: browsers may ignore it or let the user edit it.
- `"start_url": "./"` reproduces default behavior. A query string (e.g. `?source=pwa`) is a common analytics marker (web.dev "Detection").

## `scope`
- URL prefix that defines which pages are "in the app". Relative values resolve against the manifest URL.
- Matching is a **plain string prefix**: `/prefix` also matches `/prefix-of/...`. End scope with `/`.
- Invalid if `start_url` is outside it; then (and if absent) scope = `start_url` minus filename, query and fragment.
- Out-of-scope pages still open, but the browser shows extra UI such as the URL bar. Scope does not block navigation.

## `display` and `display_override`
- Values: `fullscreen`, `standalone`, `minimal-ui`, `browser` (default when omitted).
- Fallback chain when unsupported: `fullscreen` -> `standalone` -> `minimal-ui` -> `browser`. `display_override` lets you define your own ordered list.
- The `display-mode` media feature reports the mode actually used, which may differ from the requested one.

## `icons`
- Array of objects; only `src` is required. `src` resolves against the manifest URL.
- `sizes`: space-separated `WxH` values (`"192x192"`), or `any` for SVG.
- `type`: MIME type (`image/png`). MDN: specifying it lets browsers skip unsupported formats without sniffing.
- `purpose`: space-separated keywords, case-sensitive: `any` (default), `maskable`, `monochrome`. Unknown keywords are ignored; an icon with only unknown purposes is ignored.
- Icon fetches are subject to the page's CSP `img-src`. Keep icons same-origin.

## Maskable icons (web.dev)
- Android 8+ shows adaptive icons; non-maskable transparent icons get a white background.
- The **safe zone** is a centered circle with radius **40% of the icon width**; the outer edge may be cropped. The image must be opaque with padding.
- Check with DevTools > Application > Icons ("Show only the minimum safe area for maskable icons") or Maskable.app.
- web.dev says you *may* list several purposes in one entry (e.g. `"any maskable"`) so the icon is also used unmasked elsewhere.

## Contradiction with repo docs
`docs/03-pwa-installability.md` §2.2 says "Do not combine `"purpose": "any maskable"` in one entry", citing the web.dev maskable article. The web.dev page I fetched does **not** say that. It explicitly allows `"any maskable"`. Separate `any` and `maskable` entries are still a sound design choice: a padded maskable image shown as `any` looks small. But the doc should cite it as a design choice, not as a web.dev rule.

## What this means for LumenAI
- `site/manifest.webmanifest`: include a stable `"id": "/"`, `"start_url": "/?source=pwa"`, `"scope": "/"`, `"display": "standalone"`, 192 and 512 PNG `any` icons plus separate 192/512 `maskable` icons, all same-origin.
- Never change `id` after launch. Changing it orphans every installed copy.
- Serve with `Content-Type: application/manifest+json` via `site/_headers`. No credentials are needed to fetch it (no Supabase cookie dependency).
- Scope `/` includes `/console*`. The SW must still exclude it from caching. Don't add console shortcuts.
