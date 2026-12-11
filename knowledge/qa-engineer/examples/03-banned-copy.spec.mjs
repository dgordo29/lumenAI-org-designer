// Example 3: the D-16 copy test - fail the build if banned cost words reach the UI.
// What it shows and why it's good:
//  - One shared matcher (BANNED) with a self-test, so a regex typo can't silently pass everything.
//  - Checks what the user actually sees AND hears: visible text after the report renders
//    (including model-written strings from the mocked crew response) plus accessible-name
//    attributes (aria-label, title, alt, placeholder) and <title>.
//  - Checks the D-16 positive rule too: every agent cost cell says "Estimate".
//  - Word-boundary, case-insensitive matching: "Savings", "SAVE" fail; "safe", "saved" pass.
//    D-16 lists "save" and "savings"; we also block "saves"/"saving". "saved" is allowed
//    (e.g. "Report saved") - if the owner wants it banned too, add it here.
//  - D-28: the ban covers claims and marketing copy, not controls. Text and accessible names
//    inside a control (button, role=button, input buttons, or anything marked
//    data-copy="control") are skipped, so a "Save" button passes; the same word in a heading,
//    body text, cost label or report text still fails.
// In the real repo, run the same matcher over site/**/*.html, src/**/*.ts string literals,
// crew fixtures and site/sample/report.json in a Vitest/node:test unit test as well.
// Verified: see ../README.md ("How examples were verified"); re-run 2026-12-11 with the D-28 test: 14 passed, 0 failed.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/diagnose-response.json', import.meta.url), 'utf8'));

const BANNED = [
  /\bsav(?:e|es|ing|ings)\b/i,       // "save", "savings" (D-16) and close inflections
  /\breplace\s+your\s+staff\b/i,      // D-16
  /\bheadcount\s+reduction\b/i,       // D-16
];
const findBanned = (text) => BANNED.flatMap((re) => {
  const m = text.match(new RegExp(re.source, re.flags + 'g'));
  return m ? m.map((hit) => ({ rule: re.source, hit })) : [];
});

// D-28: elements whose text and accessible names are control labels, not copy.
const CONTROL_SELECTOR = 'button, [role="button"], input[type="button"], input[type="submit"], input[type="reset"], [data-copy="control"]';

/** Every copy string the user sees or hears, minus control labels (D-28). */
async function collectCopy(page) {
  return page.evaluate((CONTROL) => {
    const attrs = ['aria-label', 'title', 'alt', 'placeholder'];
    const out = [document.title];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || el.closest(CONTROL) || el.closest('script, style')) continue;
      if (!el.checkVisibility()) continue; // same scope as innerText: rendered text only
      out.push(n.textContent);
    }
    for (const el of document.querySelectorAll('*')) {
      if (el.closest(CONTROL)) continue;
      for (const a of attrs) if (el.hasAttribute(a)) out.push(el.getAttribute(a));
    }
    return out;
  }, CONTROL_SELECTOR);
}

test.describe('banned cost words (D-16)', () => {
  test('matcher self-test', () => {
    expect(findBanned('You could save $500 a month')).toHaveLength(1);
    expect(findBanned('Projected Savings: $4,000')).toHaveLength(1);
    expect(findBanned('This agent can replace your  staff')).toHaveLength(1);
    expect(findBanned('A 20% HEADCOUNT REDUCTION')).toHaveLength(1);
    expect(findBanned('Estimate: $81.40 – $229.60. Report saved. Stay safe.')).toEqual([]);
  });

  test('rendered report contains no banned words and labels every agent cost', async ({ page }) => {
    await page.route('**/api/diagnose', (route) => route.fulfill({ json: fixture }));
    await page.goto('/org-chart.html');
    await page.getByRole('button', { name: 'Run diagnostic' }).click();
    await expect(page.getByRole('table', { name: /cost comparison/i })).toBeVisible();

    const strings = await collectCopy(page);
    expect(strings.join('\n')).toContain('Estimate'); // the collector really sees the report
    expect(findBanned(strings.join('\n'))).toEqual([]);

    // D-16 positive rule: each agent cost cell is labelled an estimate.
    const agentCells = page.getByRole('table', { name: /cost comparison/i }).locator('tbody td:nth-child(2)');
    await expect(agentCells).toHaveCount(fixture.costs.length);
    for (const cell of await agentCells.all()) await expect(cell).toContainText(/^Estimate: /);
  });

  test('a model response containing a banned word is caught', async ({ page }) => {
    // Simulates the crew (untrusted output) sneaking promo copy into a role title.
    const bad = structuredClone(fixture);
    bad.roles[2].title = 'Leasing agent - big savings!';
    await page.route('**/api/diagnose', (route) => route.fulfill({ json: bad }));
    await page.goto('/org-chart.html');
    await page.getByRole('button', { name: 'Run diagnostic' }).click();
    await expect(page.getByRole('list', { name: 'Org chart' })).toBeVisible();
    const hits = findBanned(await page.evaluate(() => document.body.innerText));
    expect(hits.map((h) => h.hit.toLowerCase())).toEqual(['savings']);
  });

  test('D-28: control labels are exempt, the same words in copy are not', async ({ page }) => {
    await page.goto('/org-chart.html');
    await page.evaluate(() => {
      const add = (html) => document.body.insertAdjacentHTML('beforeend', html);
      add('<button type="button">Save report</button>');
      add('<button type="button" aria-label="Save draft">+</button>');
      add('<div role="button" tabindex="0">Save</div>');
      add('<a href="#" data-copy="control">Save as PDF</a>');
      add('<h2>Save time with agents</h2>');          // a claim: must fail
      add('<p title="Projected savings">Cost</p>');   // a copy attribute: must fail
    });
    const hits = findBanned((await collectCopy(page)).join('\n'));
    expect(hits.map((h) => h.hit)).toEqual(['Save', 'savings']);
  });
});
