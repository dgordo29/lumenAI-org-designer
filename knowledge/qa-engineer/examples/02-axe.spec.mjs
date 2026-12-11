// Example 2: automated accessibility scan with @axe-core/playwright.
// What it shows and why it's good:
//  - Scans twice: the initial screen AND the state after the report renders (axe only sees
//    the DOM as it is when analyze() runs - https://playwright.dev/docs/accessibility-testing).
//  - Restricts to WCAG A/AA tags incl. 2.2 AA (docs/07 section 6.3), so best-practice-only
//    rules don't block the build.
//  - Gate = zero serious/critical violations (the qa-engineer sign-off bar), but the full
//    result is attached to the report for debugging, and minor issues are printed.
//  - Uses the mocked crew response, so no network or API key is needed.
// axe covers only part of WCAG; VoiceOver/TalkBack/keyboard checks stay manual.
// Verified: see ../README.md ("How examples were verified").
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/diagnose-response.json', import.meta.url), 'utf8'));
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function scan(page, testInfo, name) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  await testInfo.attach(`axe-${name}`, { body: JSON.stringify(results, null, 2), contentType: 'application/json' });
  const blocking = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  // A compact fingerprint (rule + targets) reads well in CI logs and is stable across markup tweaks.
  const fingerprint = (vs) => vs.map((v) => ({ rule: v.id, impact: v.impact, targets: v.nodes.map((n) => n.target) }));
  if (results.violations.length) console.log(`[${name}] axe violations (any impact):`, JSON.stringify(fingerprint(results.violations)));
  expect(fingerprint(blocking), `${name}: serious/critical axe violations`).toEqual([]);
  return results;
}

test('no serious or critical WCAG violations before and after the report renders', async ({ page }, testInfo) => {
  await page.route('**/api/diagnose', (route) => route.fulfill({ json: fixture }));
  await page.goto('/org-chart.html');
  await scan(page, testInfo, 'initial');

  await page.getByRole('button', { name: 'Run diagnostic' }).click();
  await expect(page.getByRole('table', { name: /cost comparison/i })).toBeVisible(); // wait for state first
  const after = await scan(page, testInfo, 'report');
  expect(after.passes.length).toBeGreaterThan(0); // sanity: axe actually ran rules
});
