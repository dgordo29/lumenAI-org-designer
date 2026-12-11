// Example 1: E2E on emulated iPhone + Pixel with the crew function mocked.
// What it shows and why it's good:
//  - page.route() fulfils POST /api/diagnose from a committed fixture, so CI never calls
//    Claude (docs/07 ground rule 1). An unmocked /api/* would 404 and fail the test.
//  - The test asserts the request the page sent (method + body), not just the render.
//  - Locators are role/name based (getByRole), the same tree a screen reader gets.
//  - Web-first assertions (toBeVisible, toHaveCount, toContainText) auto-retry; no sleeps.
//  - Checks the D-16/D-04 labels ("Estimate", "derived") and no horizontal scroll at phone width.
//  - A second test mocks a 503 and checks the error copy is announced in the live region.
// Verified: see ../README.md ("How examples were verified").
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/diagnose-response.json', import.meta.url), 'utf8'));

test.describe('org chart from a mocked crew step', () => {
  test('renders roles, badges and labelled costs', async ({ page }) => {
    const calls = [];
    await page.route('**/api/diagnose', async (route) => {
      calls.push({ method: route.request().method(), body: route.request().postDataJSON() });
      await route.fulfill({ json: fixture });
    });

    await page.goto('/org-chart.html');
    await page.getByRole('button', { name: 'Run diagnostic' }).click();

    // Org chart: a nested list with one item per role, nesting = reporting line.
    const chart = page.getByRole('list', { name: 'Org chart' });
    await expect(chart).toBeVisible();
    await expect(chart.getByRole('listitem')).toHaveCount(fixture.roles.length);
    // Nested lists: hasText also matches every ANCESTOR <li>, so a plain filter resolves to
    // 3 items and trips Playwright's strictness check. Narrow to the leaf (no nested list).
    const leasing = chart.getByRole('listitem')
      .filter({ hasText: 'Leasing inquiry agent' })
      .filter({ hasNot: page.getByRole('list') });
    await expect(leasing).toHaveCount(1);
    await expect(leasing).toContainText('Agent');              // text badge, not colour alone
    // Reporting line: the agent sits inside the Property Manager's item.
    const pm = chart.getByRole('listitem').filter({ has: page.getByText('Property Manager', { exact: true }) }).last();
    await expect(pm.getByRole('listitem')).toContainText(['Leasing inquiry agent']);
    await expect(page.getByRole('heading', { name: 'Proposed roles' })).toBeFocused();
    await expect(page.getByRole('status')).toHaveText('Report ready.');

    // Cost table: agent ranges are estimates, wages are derived.
    const table = page.getByRole('table', { name: /cost comparison/i });
    await expect(table.getByRole('row')).toHaveCount(1 + fixture.costs.length);
    await expect(table.getByRole('row', { name: /Leasing inquiry agent/ }))
      .toContainText('Estimate: $81.40 – $229.60');
    await expect(table.getByRole('row', { name: /Leasing inquiry agent/ }))
      .toContainText('$4,064.59 (derived)');

    // Exactly one call, the right shape.
    expect(calls).toEqual([{ method: 'POST', body: { runId: 'demo', step: 2 } }]);

    // Reflow: no horizontal scroll at the emulated phone width (WCAG 1.4.10).
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('a failed step shows neutral error copy in the live region', async ({ page }) => {
    await page.route('**/api/diagnose', (route) => route.fulfill({ status: 503, json: { error: 'overloaded', retryAfter: 5 } }));
    await page.goto('/org-chart.html');
    await page.getByRole('button', { name: 'Run diagnostic' }).click();
    await expect(page.getByRole('status')).toHaveText('We could not finish this step. Try again.');
    await expect(page.getByRole('list', { name: 'Org chart' })).toBeHidden();
  });
});
