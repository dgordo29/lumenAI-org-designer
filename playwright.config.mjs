// Playwright E2E (tests/e2e/). Uses the preinstalled browsers (PLAYWRIGHT_BROWSERS_PATH, Chromium build that matches
// @playwright/test 1.63.0); never run `playwright install` here. The web servers are the local dev server with every
// external service mocked (scripts/dev-server.mjs). qa-engineer owns the specs and may extend projects.
//
// Servers (all 127.0.0.1-bound dev servers, in-memory state):
//   main   E2E_PORT (8889)  public pages, auth, PWA, axe
//   own    E2E_PORT+1..+3   one per project: diagnostic runs, per-user limit and the console (the GitHub mock is shared state)
//   spend  E2E_PORT+4       DIAG_DAILY_SPEND_CAP_USD=0.0001 (the spend-cap screen)
//   global E2E_PORT+5       the 15-runs-a-day global limit (driven through the API; it burns the whole day's budget)
// Projects: chromium (Desktop Chrome, 1280), iphone (iPhone 13 viewport/UA/touch on the Chromium engine: WebKit is not installed here, D-44),
// pixel (Pixel 7, Android emulation). iPhone Safari itself is the owner's real-device check.
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 8889);
const server = (offset, env = {}, build = false) => ({
  command: `${build ? 'node scripts/build-agents-manifest.mjs && node scripts/build-crew-manifest.mjs && node scripts/build-web.mjs --dev && node scripts/stamp-sw.mjs && ' : ''}node scripts/dev-server.mjs --port ${PORT + offset}`,
  url: `http://localhost:${PORT + offset}/__dev`,
  reuseExistingServer: !process.env.CI,
  timeout: 90_000,
  env: { DEV_MOCK_DELAY_MS: '50', ...env },
});

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'iphone', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' }, testIgnore: /pwa\.spec/ },
    { name: 'pixel', use: { ...devices['Pixel 7'] } }, // Android emulation (D-44)
  ],
  webServer: [
    server(0, {}, true),
    server(1), server(2), server(3),
    server(4, { DIAG_DAILY_SPEND_CAP_USD: '0.0001' }),
    server(5),
  ],
});
