# Playwright Test runner: config, webServer, retries, trace
Source: https://playwright.dev/docs/test-configuration ; https://playwright.dev/docs/test-webserver ; https://playwright.dev/docs/test-retries ; https://playwright.dev/docs/trace-viewer
Retrieved: 2026-12-11

## Config file basics (`playwright.config.ts`, `defineConfig`)
- Test-runner options are **top level**; browser/context options go inside `use: {}`.
- Common top-level options: `testDir`, `testMatch` / `testIgnore` (default match is
  `**/*.@(spec|test).?(c|m)[jt]s?(x)`), `fullyParallel`, `forbidOnly` (fail if `test.only` is
  left in; set `!!process.env.CI`), `retries`, `workers` (number or `'50%'`), `globalTimeout`
  (whole run; reporters still write a report), `timeout` (per test, **30 s default**, includes
  fixtures and `beforeEach`), `reporter`, `outputDir` (default `test-results`), `globalSetup`,
  `globalTeardown`, `projects`, `webServer`.
- `expect: { timeout }` – web-first assertions have their own timeout, **5 s by default**.
  `expect.toHaveScreenshot` / `toMatchSnapshot` defaults can be set here too.
- `use.baseURL` lets tests call `page.goto('/sample')`; it also applies to `page.route()`,
  `waitForURL`, `waitForRequest`, `waitForResponse` (resolved with the `URL()` constructor).

## webServer
Starts your server before tests and stops it after.

| Property | Notes |
|---|---|
| `command` | shell command to start the server |
| `url` | ready when it returns 2xx, 3xx, 400, 401, 402 or 403 (`port` is deprecated) |
| `reuseExistingServer` | usually `!process.env.CI` |
| `timeout` | start-up wait, default **60000 ms** |
| `cwd`, `env` | env defaults to `process.env` plus `PLAYWRIGHT_TEST=1` |
| `stdout` / `stderr` | default `'ignore'` / `'pipe'` |
| `wait` | `{ stdout?: RegExp, stderr?: RegExp }`; named groups become env vars |
| `gracefulShutdown` | e.g. `{ signal: 'SIGTERM', timeout: 500 }`; default is SIGKILL of the process group |
| `name` | log prefix, default `[WebServer]` |

An array of `webServer` entries starts several processes (e.g. static site + `netlify dev`).

## Retries
- Off by default. `retries: N` in config, `--retries=N` on the CLI, or
  `test.describe.configure({ retries })` per group.
- On any failure the worker process and its browser are discarded; a new worker continues.
  `beforeAll` runs again in the new worker.
- Outcomes: **passed**, **flaky** (failed then passed on retry), **failed**.
- `testInfo.retry` tells a test it is a retry (e.g. to reset server state).
- Conditional retries: `retries: [{ count: 1 }, { count: 3, condition: /Target crashed|worker process exited unexpectedly/ }]`.
- `retryStrategy`: `'immediate'` (default), `'deferred'` (retries go to the end of the queue,
  in parallel), `'isolated'` (retries run alone after everything else).
- Serial mode (`test.describe.configure({ mode: 'serial' })`) retries the whole group together;
  the docs recommend isolated tests instead.

## Trace
- `use.trace` values: `'on-first-retry'` (recommended on CI), `'on-all-retries'`, `'off'`,
  `'on'` (heavy, not recommended), `'retain-on-failure'` (useful when retries are off).
- `--trace on` / `--trace off` on the CLI overrides the config for one run.
- Open with `npx playwright show-trace path/to/trace.zip` or at trace.playwright.dev (loads
  locally in the browser, no upload). The trace has actions, DOM snapshots (before/action/after),
  console, network (with request/response bodies), errors and attachments.

## What this means for LumenAI
- Use `forbidOnly: !!process.env.CI`, `retries: process.env.CI ? 2 : 0`, `trace: 'on-first-retry'`.
  A test marked **flaky** is a bug to fix, not a pass to ignore at sign-off.
- `webServer` should start the static `site/` (or `netlify dev` with `MOCK_UPSTREAMS=1`) so E2E
  never reaches Claude, BLS, GitHub or Supabase (docs/07 ground rule 1).
- Traces include network bodies. With mocked upstreams they contain fixture data only; never run
  E2E with real secrets or real user descriptions, or the trace leaks them (see ci-github-actions note).
- The brief for knowledge examples requires `--trace off` locally; CI keeps `on-first-retry`.
