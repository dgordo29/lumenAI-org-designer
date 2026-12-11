# Playwright projects and mobile device emulation (iPhone, Pixel)
Source: https://playwright.dev/docs/test-projects ; https://playwright.dev/docs/emulation
Retrieved: 2026-12-11

## Projects
- A project is a group of tests run with the same config: browser/device, timeouts, retries,
  `baseURL`, `testMatch`/`testIgnore`. All projects run by default; pick one with
  `npx playwright test --project=pixel`.
- Use projects to split suites (e.g. a `pwa` project matching `/pwa\..*spec/`), or to run the same
  tests against different environments (staging vs production with different `retries`).
- `dependencies: ['setup']` runs a setup project first; if a dependency fails, dependents don't run.
  `teardown` on the setup project runs after dependents. `--no-deps` ignores dependencies.

## Device registry
- `import { devices } from '@playwright/test'`; spread a descriptor into `use`:
  `{ name: 'iphone', use: { ...devices['iPhone 15'] } }`.
- A descriptor sets `userAgent`, `viewport`, `screen`, `deviceScaleFactor`, `isMobile`, `hasTouch`
  and `defaultBrowserType`. iPhone entries default to **WebKit**, Pixel entries to **Chromium**.
- Override after the spread (order matters): `{ ...devices['Desktop Chrome'], viewport: {...} }`.
- Pre-configured devices assume a platform (e.g. "Desktop Chrome" sends a Windows UA). Set
  `userAgent: undefined` to use the host's.
- In @playwright/test 1.63.0 (installed in scratch for these notes) the registry includes
  `iPhone 15` (393×659, webkit) through `iPhone 17`, and `Pixel 7` (412×839, chromium) through
  `Pixel 10` (checked with `node -e "require('@playwright/test').devices"`).

## Emulation options (all usable in `use`, `test.use()` or `browser.newContext()`)
| Option | Values / notes |
|---|---|
| `viewport` | `{ width, height }`; `page.setViewportSize()` changes it mid-test |
| `deviceScaleFactor` | high-DPI emulation |
| `isMobile` | honour `<meta viewport>` and enable touch events |
| `locale`, `timezoneId` | browser only; test-runner TZ needs the `TZ` env var |
| `permissions`, `geolocation` | `context.grantPermissions()`, `clearPermissions()`, `setGeolocation()` |
| `colorScheme` | `'light'`, `'dark'`, `'no-preference'`; `page.emulateMedia()` per page |
| `reducedMotion` | `'reduce'` / `'no-preference'` (prefers-reduced-motion) |
| `forcedColors` | `'active'` / `'none'` |
| `contrast` | `'more'` / `'no-preference'` (prefers-contrast) |
| `offline` | `true` emulates no network (see offline note) |
| `javaScriptEnabled` | `false` to test the no-JS state |

## What this means for LumenAI
- Two required projects: `iphone` (`devices['iPhone 15']`, WebKit) and `pixel` (`devices['Pixel 7']`,
  Chromium), matching docs/07 §5. Service-worker/offline specs run only in a Chromium project.
- Emulation is not a real device. Mobile Safari quirks, installed-PWA behaviour and VoiceOver /
  TalkBack still need the manual real-device checks in docs/07 §6.4 before sign-off.
- Add a `reducedMotion: 'reduce'` run of the report screen and a `viewport: { width: 320, height: 640 }`
  reflow check (WCAG 1.4.10), and set `timezoneId: 'America/New_York'` where the UI shows the
  "Resets at midnight Eastern" quota copy (D-11).
- In this sandbox only Chromium is installed, so the example config forces the iPhone project onto
  Chromium; CI must install WebKit (`npx playwright install --with-deps webkit`) and drop the override.
