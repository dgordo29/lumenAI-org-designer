# Running Playwright in GitHub Actions
Source: https://playwright.dev/docs/ci-intro ; https://playwright.dev/docs/test-configuration ; https://playwright.dev/docs/trace-viewer
Retrieved: 2026-12-11

## The generated workflow (`.github/workflows/playwright.yml`)
`npm init playwright@latest` can add this; the page shows (abridged):
```yaml
on:
  push:         { branches: [ main, master ] }
  pull_request: { branches: [ main, master ] }
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: actions/setup-node@v6
        with: { node-version: lts/* }
      - run: npm ci
      - run: npx playwright install --with-deps
      - run: npx playwright test
      - uses: actions/upload-artifact@v5
        if: ${{ !cancelled() }}
        with: { name: playwright-report, path: playwright-report/, retention-days: 30 }
```
Steps: checkout → Node → deps → browsers (with OS deps) → tests → upload the HTML report.

## Timeouts
The workflow sets no job `timeout-minutes`; instead set `globalTimeout` in the config (e.g.
`60 * 60 * 1000`) so the run stops **and still writes a report**.

## Reading results
- Logs: the "Run Playwright tests" step shows expected vs received and the call log.
- HTML report: download the `playwright-report` artifact, unzip, `npx playwright show-report <dir>`
  (it needs a web server; opening the file directly doesn't work properly). Filter by browser,
  passed, failed, skipped, flaky.
- Traces: from the served report, click the trace icon; or `npx playwright show-trace <zip|url>`.
  With `trace: 'on-first-retry'`, traces exist only for retried tests.
- Publishing the report to the web is shown with Azure static website hosting; that step can't
  read secrets in PRs from forks.

## Secrets in artifacts
Traces, HTML reports and console logs can contain credentials, tokens and source code. Upload them
only to trusted stores, or encrypt them; share via trusted channels.

## Config conventions for CI (from the configuration page)
`forbidOnly: !!process.env.CI`, `retries: process.env.CI ? 2 : 0`, `workers: process.env.CI ? 1 : undefined`
(opt out of parallelism on CI), `reporter: 'html'`, `trace: 'on-first-retry'`.

## What this means for LumenAI
- PR check job: install only the browsers the projects use
  (`npx playwright install --with-deps chromium webkit`) to keep CI fast.
- Run E2E against the Netlify deploy preview (`BASE_URL`) with `MOCK_UPSTREAMS=1`, or against a
  local `webServer`; either way no job may call real Claude, BLS, GitHub or Supabase (docs/07).
  Live evals are a separate, manually triggered, spend-capped workflow.
- Artifacts must never hold secrets: E2E needs none, so there is nothing to leak. Don't add
  `ANTHROPIC_API_KEY` or the console PAT (Netlify env var `GITHUB_TOKEN`, D-41; not the Actions built-in token) to the E2E job's env.
- Keep report retention short (the example uses 30 days); fixtures only, no real business
  descriptions, since descriptions are user data.
- Workflow files live in `.github/**`, which the Agent Console can never change (D-12 deny-list);
  CI edits go through a normal reviewed commit by the ci owner.
- Pin action major versions as shown (`checkout@v6`, `setup-node@v6`, `upload-artifact@v5`).
