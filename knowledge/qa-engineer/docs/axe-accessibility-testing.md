# Accessibility testing with @axe-core/playwright
Source: https://playwright.dev/docs/accessibility-testing
Retrieved: 2026-12-11

## Setup
`npm i -D @axe-core/playwright` (adds the axe engine to Playwright tests). Versions installed in
scratch for these notes: @axe-core/playwright 4.14.1 with axe-core 4.14.1.

```js
import AxeBuilder from '@axe-core/playwright';          // CJS: require(...).default
const results = await new AxeBuilder({ page }).analyze();
expect(results.violations).toEqual([]);
```

## Scoping and configuration (builder pattern)
- `.include(selector)` / `.exclude(selector)` – limit or skip regions. `exclude` removes the element
  **and all descendants** from **all** rules; avoid it on large containers.
- `.withTags([...])` – only rules tagged for given WCAG levels. The page's example uses
  `['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']` (matches Accessibility Insights FastPass).
  Without tags, axe also runs best-practice rules not required by WCAG.
- `.disableRules(['duplicate-id'])` – temporary suppression of a known rule (IDs come from
  `violation.id`).
- `analyze()` scans the page **in its current state**. For content revealed by interaction, act
  first and wait for it (`locator.waitFor()` / a web-first assertion) before `analyze()`.

## Known issues without fragile snapshots
- Don't snapshot the whole `violations` array (it includes HTML snippets that change).
- Snapshot a **fingerprint** instead: `violations.map(v => ({ rule: v.id, targets: v.nodes.map(n => n.target) }))`.

## Reporting
- Attach full results: `testInfo.attach('accessibility-scan-results', { body: JSON.stringify(results, null, 2), contentType: 'application/json' })`.
  Results also contain `passes` and `incomplete`, useful when a scan finds less than expected.

## Shared fixture
Extend `test` with a `makeAxeBuilder` fixture that pre-applies tags and shared excludes, so every
spec scans the same way: `base.extend({ makeAxeBuilder: async ({ page }, use) => use(() => new AxeBuilder({ page }).withTags([...])) })`.

## Limits (from the page)
Automated checks catch some issues (contrast, missing labels, duplicate IDs). Many problems need
manual testing; the page recommends combining automated scans, manual assessment (e.g.
Accessibility Insights for Web) and inclusive user testing.

## What this means for LumenAI
- Tags: docs/07 §6.3 targets WCAG 2.2 AA, so add `'wcag22aa'` to the four tags above.
- The qa-engineer gate is **zero serious/critical violations**: filter `v.impact` for `serious` and
  `critical` and fail on those; log the rest. (docs/07 §6.3's sketch uses `toEqual([])` on all
  violations, which is stricter; pick one and state it in the test.)
- Scan every state, not just page load: initial screen, sample report, table view, tree expanded,
  error/refusal state, quota-exhausted message (D-11), console login and proposal view.
- Verified in example 02: dropping body text contrast to `#bbb` produced a serious `color-contrast`
  violation and failed the test, so the gate is live.
- axe can't judge focus order, live-region wording or whether the org chart makes sense spoken;
  VoiceOver/TalkBack/keyboard checks stay on the manual checklist before sign-off.
