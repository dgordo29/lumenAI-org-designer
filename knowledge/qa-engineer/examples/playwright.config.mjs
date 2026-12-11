// Playwright config for the qa-engineer examples.
// Shows: two mobile projects (iPhone 15, Pixel 7) from the built-in device registry,
// a webServer that boots the static fixture server, CI-only retries, forbidOnly on CI,
// trace on first retry, and serviceWorkers: 'block' so page.route() mocks are never
// bypassed by a service worker (https://playwright.dev/docs/service-workers).
//
// Honest caveat: devices['iPhone 15'] defaults to WebKit. This sandbox only has Chromium,
// so the iPhone project overrides browserName to 'chromium' (iPhone viewport, UA, touch,
// DPR, but Blink rendering). In real CI, drop the override and run
// `npx playwright install --with-deps webkit` so iPhone runs on WebKit.
import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: '.',
  testMatch: /\d\d-.*\.spec\.mjs$/,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',          // CLI `--trace off` overrides this for local runs
    serviceWorkers: 'block',          // offline/PWA specs opt back in with test.use({ serviceWorkers: 'allow' })
  },
  projects: [
    { name: 'iphone', use: { ...devices['iPhone 15'], browserName: 'chromium' } },
    { name: 'pixel', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: `node fixtures/serve.mjs`,
    url: `${BASE_URL}/org-chart.html`,
    env: { PORT: String(PORT) },
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
