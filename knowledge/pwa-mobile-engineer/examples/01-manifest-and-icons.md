# Example 1: minimal correct manifest and icon spec

File: [`01-manifest.webmanifest`](01-manifest.webmanifest). JSON has no comments, so the reasoning is here.

## Why each member is there
| Member | Value | Why (see `docs/web-app-manifest.md`, `docs/installability-criteria.md`) |
|---|---|---|
| `id` | `"/"` | Stable identity. Never change it after launch, or installed copies are orphaned. |
| `name`, `short_name` | "LumenAI Org Designer", "LumenAI" | Chromium needs one of them; `short_name` fits under a home-screen icon. |
| `description` | plain, no savings claims (D-16) | Shown in Android's richer install dialog. |
| `start_url` | `/?source=pwa` | Required by Chromium. The query string marks installed launches. The SW must match `/` with `ignoreSearch`. |
| `scope` | `/` | Ends in `/` (prefix match). `start_url` is inside it, so it's valid. |
| `display` | `standalone` | Accepted for install by Chromium. The only mode iOS supports. |
| `theme_color` | same as `<meta name="theme-color">` | Keep the two identical. These are placeholder values until Sable's tokens exist. |
| `prefer_related_applications` | `false` | Must be false or absent. There is no store app (doc 03 decision). |
| `icons` | 192 and 512 `any`, plus 192 and 512 `maskable` | Chromium needs 192 and 512. Separate maskable entries so padded art isn't shown small as `any`. |
| `shortcuts` | Sample report only | Never the Agent Console. Diagnose needs sign-in, so it's left out of v1. |

Left out on purpose: `lang`/`dir` (MDN: not implemented), `screenshots` (add once the real UI exists; Android only), `display_override` (not needed for one mode).

## Icon spec
| File | Pixels | Purpose | Art rules |
|---|---|---|---|
| `icons/icon-192.png` | 192×192 | any | Logo may use transparency |
| `icons/icon-512.png` | 512×512 | any | Same art, larger |
| `icons/maskable-192.png` | 192×192 | maskable | **Opaque** full-bleed background. Logo inside the centered circle of radius 40% of the width (≤ 153.6 px diameter at 192) |
| `icons/maskable-512.png` | 512×512 | maskable | Same; logo inside a 409.6 px diameter circle |
| `icons/apple-touch-icon.png` | 180×180 | n/a (linked from `<head>`) | Opaque; iOS rounds the corners itself |
| `favicon.svg` | vector | n/a | Browser tab |

Check the maskable art in Chrome DevTools > Application > Icons > "Show only the minimum safe area".

## Head tags that go with it
```html
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#0B1F3A">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
```
`_headers`: `/manifest.webmanifest  Content-Type: application/manifest+json`.

Verified: `NODE_PATH=/opt/node-tools/node_modules node 02-service-worker/verify.mjs` serves this manifest with generated opaque PNG icons, then in headless Chromium (Playwright 1.63) checks the documented criteria (name, start_url inside a `/`-terminated scope, display, no prefer_related_applications, id, `any` icons whose PNG headers really are 192 and 512 px) and that Chromium fetches and parses it with `errors: []` (CDP `Page.getAppManifest`). Result: PASS, 2026-12-11. A deliberately broken copy (no icons, `display: browser`) fails the criteria check. Note: CDP `Page.getInstallabilityErrors` returned `[]` even for the broken copy in headless mode, so it was not used as evidence. Real install still needs a check on a device.
