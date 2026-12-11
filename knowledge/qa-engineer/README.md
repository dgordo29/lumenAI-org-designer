# Knowledge: qa-engineer

Reference notes from official Playwright, axe and Vitest docs (retrieved 2026-12-11), plus runnable examples, for whoever owns LumenAI's E2E, accessibility and copy tests. `docs/decisions.md` (D-01 to D-29) overrides anything here.

## docs/
- [docs/playwright-test-config.md](docs/playwright-test-config.md): `playwright.config` essentials: testDir/testMatch, `forbidOnly`, `retries`, `trace: 'on-first-retry'`, `webServer`, `use.baseURL`.
- [docs/playwright-projects-mobile-emulation.md](docs/playwright-projects-mobile-emulation.md): projects plus the `devices` registry (iPhone 15 defaults to WebKit, Pixel 7 to Chromium) and what emulation does and does not cover.
- [docs/playwright-locators-assertions.md](docs/playwright-locators-assertions.md): role-based locators, strictness, `filter({hasText, hasNot})`, and auto-retrying web-first assertions.
- [docs/playwright-network-mocking.md](docs/playwright-network-mocking.md): `page.route` / `route.fulfill`, checking request bodies, `routeFromHAR`, and how service workers interact with routing.
- [docs/playwright-offline-service-workers.md](docs/playwright-offline-service-workers.md): `context.setOffline`, `serviceWorkers: 'block'` vs allow, and testing the PWA's offline path.
- [docs/axe-accessibility-testing.md](docs/axe-accessibility-testing.md): `@axe-core/playwright` AxeBuilder, WCAG tags, scanning after state changes, the limits of automated checks.
- [docs/playwright-visual-comparisons.md](docs/playwright-visual-comparisons.md): `toHaveScreenshot`, how baselines are stored per OS/browser, thresholds, masking.
- [docs/playwright-ci-github-actions.md](docs/playwright-ci-github-actions.md): the official GitHub Actions workflow, installing browsers, uploading the report and traces.
- [docs/vitest-mocking.md](docs/vitest-mocking.md): `vi.fn`, `vi.spyOn`, `vi.mock` hoisting, fake timers, `vi.stubGlobal('fetch')`, restoring mocks.

## examples/
- [examples/playwright.config.mjs](examples/playwright.config.mjs): `iphone` (iPhone 15) and `pixel` (Pixel 7) projects; webServer runs `fixtures/serve.mjs`; retries 2 on CI; trace on first retry; service workers blocked.
- [examples/01-org-chart-mocked.spec.mjs](examples/01-org-chart-mocked.spec.mjs): mocks `POST /api/diagnose` with `page.route` and asserts the request body, the nested org chart, focus, the live region, "Estimate"/"derived" labels and no sideways scroll. Also tests the 503 error copy.
- [examples/02-axe.spec.mjs](examples/02-axe.spec.mjs): runs an axe scan before and after the report renders with WCAG 2.0/2.1/2.2 A/AA tags. It fails on any serious or critical violation and attaches the full results.
- [examples/03-banned-copy.spec.mjs](examples/03-banned-copy.spec.mjs): the D-16 banned-words test, run against visible text and accessible names. It includes a self-test of the matcher, a mocked model reply containing "savings" that the test must catch, and the D-28 control-label exemption (button text and control `aria-label`s skipped; the same words in headings or copy attributes still fail).
- [examples/fixtures/org-chart.html](examples/fixtures/org-chart.html), [fixtures/diagnose-response.json](examples/fixtures/diagnose-response.json), [fixtures/serve.mjs](examples/fixtures/serve.mjs): a tiny page, a mocked crew response and a static server. The server returns 404 for `/api/*`, so any call the test forgot to mock fails loudly.

## How examples were verified (2026-12-11, Node v22.23.5)
- Run from a scratch copy, with deps installed only in scratch (no package.json or node_modules in the repo). Command: `npx playwright test -c playwright.config.mjs --trace off`, using `@playwright/test` 1.63.0 and `@axe-core/playwright` 4.14.1. Result: **12 passed, 0 failed** (~3.5–4 s, 6 tests × 2 projects). Re-run 2026-12-11 after adding the D-28 test to 03: **14 passed, 0 failed** (7 tests × 2 projects, 4.1 s).
- Mutation check for 03's D-28 test: with the control selector emptied, the test failed (4 extra hits from the button labels); restored, it passed.
- **WebKit is not installed in this sandbox.** The `iphone` project therefore overrides `browserName: 'chromium'` (iPhone 15 viewport, user agent and touch, but the Chromium engine). In CI, drop the override and run `npx playwright install --with-deps webkit` so Safari's engine gets tested.
- Mutation check for 02: changing the body text color to `#bbb` made the axe test fail with a serious `color-contrast` violation. The fixture was then restored and the suite passed again.
- First-run bug in 01 (strict-mode violation: `listitem` + `hasText` matched 3 ancestor `<li>`s), fixed with `.filter({ hasNot: page.getByRole('list') })`. This is documented in the locators note.

## Contradictions with repo docs (reported to the orchestrator)
- Resolved (round-two brief, qa role): the axe gate is **zero serious or critical** violations; minor and moderate ones are reviewed, not build-breaking. Example 02 already does this; docs/07's "any violation" sketch is superseded.
- docs/07 §2.1 computed human monthly cost as annual/12 and showed a "Savings %". D-04 (hourly × 173.33) and D-16 (no savings framing) win; tests should assert hourly × 173.33 and the absence of any "Savings %" column.
- Resolved by D-28: the D-16 ban covers claims and marketing copy, not controls. Example 03 skips text and accessible names inside buttons, `role=button`, input buttons and `data-copy="control"` elements, and tests that a "Save" button passes while the same word in a heading fails.
