# Visual comparisons: toHaveScreenshot and snapshots
Source: https://playwright.dev/docs/test-snapshots ; https://playwright.dev/docs/test-configuration (expect options)
Retrieved: 2026-12-11

## Basics
```js
await expect(page).toHaveScreenshot();                 // or ('landing.png'), or a locator
```
- First run has no baseline: the test fails with "A snapshot doesn't exist … writing actual",
  after taking screenshots until two consecutive ones match. Commit the generated file.
- Baselines live next to the spec in `<spec>-snapshots/`. Default name pattern:
  `<test-name>-<n>-<project/browser>-<platform>.png` (e.g. `example-test-1-chromium-darwin.png`);
  with projects, the project name replaces the browser name. Change with `snapshotPathTemplate`.
- PNG by default; a `.webp` name (or `expect.toHaveScreenshot.type: 'webp'`) stores lossless WebP.
- Update baselines: `npx playwright test --update-snapshots`.

## Determinism
- Rendering varies by OS, browser version, settings, hardware, power source, headless mode.
  **Generate and compare baselines in the same environment** (in practice: the CI container).
- Move the mouse away to avoid hover effects: `await page.mouse.move(-1, -1)`.
- `stylePath` applies a stylesheet during the screenshot to hide volatile parts
  (e.g. `iframe { visibility: hidden }`); settable per call or in config.

## Tolerance options (pixelmatch)
- `threshold`: per-pixel perceived colour difference, 0 (strict) to 1 (lax), **default 0.2**.
- `maxDiffPixels`: absolute number of differing pixels allowed (unset by default).
- `maxDiffPixelRatio` (0–1) is shown for `toMatchSnapshot` in the config example.
- Set defaults in `expect: { toHaveScreenshot: { maxDiffPixels: 100, threshold: 0.1 } }`, globally
  or per project.

## Non-image snapshots
`expect(text).toMatchSnapshot('hero.txt')` compares text or binary data with a content-aware
algorithm. Snapshot folders must be committed and changes reviewed.

## What this means for LumenAI
- Visual tests are optional polish, not a release gate: the Liquid Glass look (translucency, blur)
  is GPU- and platform-sensitive and will be noisy. If used, limit them to the static sample report
  and org chart at the iPhone and Pixel project sizes, generated in CI only.
- Use `reducedMotion: 'reduce'` and a `stylePath` that hides animated or time-based elements
  before screenshots, so baselines don't churn.
- Never use a screenshot to check copy or numbers; assert text (`toContainText('Estimate')`) so a
  D-16 regression gives a readable failure. A text snapshot of the cost table
  (`toMatchSnapshot('costs.txt')`) is a cheap way to show any dollar change in a PR diff.
- Reviewers must look at every changed baseline in the PR; an `--update-snapshots` commit without
  review defeats the test.
