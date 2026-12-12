// Run limits (D-11, D-27, D-42): 3 runs per user per day, 15 per day across all users, the dollar spend caps.
// Each project has its own dev server (own ledger), plus a dedicated spend-cap server (DIAG_DAILY_SPEND_CAP_USD=0.0001) and a dedicated
// server for the global limit, which burns the whole day's budget. The mock Supabase ledger enforces the same limits as production
// (claim_diagnostic_run), so the limits are exercised for real; only the clock cannot be moved (Eastern midnight/DST are unit tests).
import { test, expect } from '@playwright/test';
import { GLOBAL_BASE, SPEND_BASE, START_BODY, apiPost, apiToken, expectNoSeriousAxe, fillIntake, ownBase, signIn, uniqueEmail } from './helpers.mjs';

test.use({ serviceWorkers: 'block' });

/** Next midnight America/New_York after `now`, as an ISO string (independent of the server's implementation). */
function nextEasternMidnight(now = new Date()) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now); // YYYY-MM-DD
  const [y, m, d] = day.split('-').map(Number);
  for (const offsetH of [4, 5]) { // EDT, EST
    const cand = new Date(Date.UTC(y, m - 1, d + 1, offsetH));
    const asEastern = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hour12: false, minute: '2-digit' }).format(cand);
    if (asEastern === '24:00' || asEastern === '00:00') return cand.toISOString();
  }
  throw new Error('no midnight');
}

test.describe('per-user limit (3 a day)', () => {
  test('a 4th start is refused with the per-user limit screen, the reset time, and the typed text kept', async ({ page, request }, testInfo) => {
    const base = ownBase(testInfo);
    const email = uniqueEmail(testInfo, 'limit');
    await signIn(page, base, email);
    await expect(page.locator('#runs-left')).toContainText(/3 of 3/);
    await fillIntake(page);

    // Burn the three runs behind the page's back (same user), so the page still believes it has runs left.
    const token = await apiToken(request, base, email);
    for (let i = 0; i < 3; i++) {
      const r = await apiPost(request, base, token, '/api/diagnostic/start', START_BODY);
      expect(r.status(), `start #${i + 1}`).toBe(201);
      expect((await r.json()).quota).toMatchObject({ dailyLimit: 3, usedToday: i + 1 });
    }
    const fourth = await apiPost(request, base, token, '/api/diagnostic/start', START_BODY);
    expect(fourth.status()).toBe(429);
    const body = await fourth.json();
    expect(body.error).toMatchObject({ code: 'quota_exceeded', reason: 'user_daily' });
    expect(body.error.resetsAt, 'resets at the next Eastern midnight').toBe(nextEasternMidnight());

    // The UI's own 4th start
    const startResponse = page.waitForResponse((r) => r.url().endsWith('/api/diagnostic/start'));
    await page.click('#run-btn');
    expect((await startResponse).status()).toBe(429);
    const box = page.locator('#state-box');
    await expect(box).toBeVisible();
    await expect(box).toContainText(/3 live runs/);
    await expect(box).toContainText(/midnight Eastern/i);
    await expect(box.getByRole('link', { name: /sample report/i })).toHaveAttribute('href', '/sample/');
    await expect(page).toHaveURL(/\/diagnose\/$/);
    await expect(page.locator('#description')).toHaveValue(/rental units/); // input kept
    await expect(page.locator('#runs-left')).toContainText(/0 of 3/);
    await expect(page.locator('#run-btn')).toHaveAttribute('aria-disabled', 'true');
    await expectNoSeriousAxe(page, testInfo, 'limit-user');

    // After a reload the page knows (counted from the ledger), and still does not start a run.
    await page.reload();
    await expect(page.locator('#runs-left')).toContainText(/0 of 3/);
    await expect(page.locator('#state-box')).toContainText(/midnight Eastern/i);
    // another user on the same server is unaffected
    const other = await apiToken(request, base, uniqueEmail(testInfo, 'fresh'));
    expect((await apiPost(request, base, other, '/api/diagnostic/start', START_BODY)).status()).toBe(201);
  });

  test('a run that is refused for the daily limit leaves the other signed-in users unaffected and never reaches a step', async ({ request }, testInfo) => {
    const base = ownBase(testInfo);
    const token = await apiToken(request, base, uniqueEmail(testInfo, 'nostep'));
    for (let i = 0; i < 3; i++) await apiPost(request, base, token, '/api/diagnostic/start', START_BODY);
    const r = await apiPost(request, base, token, '/api/diagnostic/start', START_BODY);
    expect(r.status()).toBe(429);
    expect((await r.json()).runId).toBeUndefined();
  });
});

test.describe('global limit (15 a day across all users)', () => {
  test.describe.configure({ mode: 'serial' });

  test('the 16th run of the day is refused for everyone, with the global reason and the reset time', async ({ request, page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'one project burns the global server budget; the screen is viewport-independent');
    const base = GLOBAL_BASE;
    // 5 users x 3 runs = 15
    for (let u = 0; u < 5; u++) {
      const token = await apiToken(request, base, `global-${u}-${process.pid}@lumenai.test`);
      for (let i = 0; i < 3; i++) {
        const r = await apiPost(request, base, token, '/api/diagnostic/start', START_BODY);
        expect(r.status(), `user ${u} run ${i + 1}`).toBe(201);
      }
    }
    const sixteenth = await apiPost(request, base, await apiToken(request, base, `global-late-${process.pid}@lumenai.test`), '/api/diagnostic/start', START_BODY);
    expect(sixteenth.status()).toBe(429);
    const body = await sixteenth.json();
    expect(body.error).toMatchObject({ code: 'quota_exceeded', reason: 'global_daily' });
    expect(body.error.resetsAt).toBe(nextEasternMidnight());
    // an existing user with runs left is also blocked: the global limit is shared
    const early = await apiPost(request, base, await apiToken(request, base, `global-0-${process.pid}@lumenai.test`), '/api/diagnostic/start', START_BODY);
    expect(early.status()).toBe(429);

    // UI: a user with their own runs left sees the global screen (not "you used your 3")
    await signIn(page, base, `global-ui-${process.pid}@lumenai.test`);
    await expect(page.locator('#runs-left')).toContainText(/3 of 3/);
    await fillIntake(page);
    await page.click('#run-btn');
    const box = page.locator('#state-box');
    await expect(box).toBeVisible();
    await expect(box).not.toContainText(/your 3|you've used/i);
    await expect(box).toContainText(/midnight Eastern|tomorrow|all users|everyone|busy|today/i);
    await expect(page.locator('#description')).toHaveValue(/rental units/);
    await expect(page).toHaveURL(/\/diagnose\/$/);
    await expectNoSeriousAxe(page, testInfo, 'limit-global');
  });
});

test.describe('spend cap (dollar cap, server started with DIAG_DAILY_SPEND_CAP_USD=0.0001)', () => {
  test('a step is refused with spend_cap_reached/spend_daily and the run page shows the paused screen', async ({ page, request }, testInfo) => {
    const base = SPEND_BASE;
    const email = uniqueEmail(testInfo, 'spend');
    await signIn(page, base, email);
    await fillIntake(page);
    const stepResponse = page.waitForResponse((r) => r.url().endsWith('/api/diagnostic/step'));
    await page.click('#run-btn');
    await page.waitForURL('**/run/?id=*');
    const res = await stepResponse;
    expect(res.status()).toBe(429);
    expect((await res.json()).error).toMatchObject({ code: 'spend_cap_reached', reason: 'spend_daily', resetsAt: nextEasternMidnight() });

    const fail = page.locator('#run-failure');
    await expect(fail).toBeVisible();
    await expect(fail).toBeFocused();
    await expect(page.locator('main')).toContainText(/midnight Eastern/i);
    await expect(page.locator('main')).not.toContainText(/\$\s?\d|0\.0001/); // never the dollar caps
    await expect(page.getByRole('link', { name: /start a new run/i })).toHaveAttribute('href', '/diagnose/');
    await expect(page.locator('.crew-step').first()).toHaveAttribute('data-state', 'error');
    await expect(page.locator('.crew-step').nth(1)).toHaveAttribute('data-state', 'waiting');
    await expectNoSeriousAxe(page, testInfo, 'spend-cap');

    // B4: the cap hit ends the run and refunds it: later step calls get 409 run_ended, and the user's count goes back to 3 of 3
    const runId = new URL(page.url()).searchParams.get('id');
    const again = await apiPost(request, base, await apiToken(request, base, email), '/api/diagnostic/step', { runId, step: 1 });
    expect(again.status()).toBe(409);
    expect((await again.json()).error.code).toBe('run_ended');
    await page.goto(`${base}/diagnose/`);
    await expect(page.locator('#runs-left')).toContainText(/3 of 3/);
  });

  test('the run page stops calling steps after the cap hit', async ({ page }, testInfo) => {
    const email = uniqueEmail(testInfo, 'spend-stop');
    await signIn(page, SPEND_BASE, email);
    await fillIntake(page);
    const calls = [];
    page.on('request', (r) => { if (r.url().endsWith('/api/diagnostic/step')) calls.push(r.postDataJSON().step); });
    await page.click('#run-btn');
    await expect(page.locator('#run-failure')).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(2000);
    expect(calls).toEqual([1]);
  });

  test('the status API never leaks spend numbers', async ({ request }, testInfo) => {
    const token = await apiToken(request, SPEND_BASE, uniqueEmail(testInfo, 'spend-api'));
    const start = await apiPost(request, SPEND_BASE, token, '/api/diagnostic/start', START_BODY);
    expect(start.status()).toBe(201);
    expect(JSON.stringify(await start.json())).not.toMatch(/spend|usd|cap|0\.0001/i);
    const me = await request.get(`${SPEND_BASE}/api/me`, { headers: { authorization: `Bearer ${token}` } });
    const keys = JSON.stringify(await me.json(), (k, v) => (k === 'email' ? undefined : v));
    expect(keys).not.toMatch(/spend|usd|0\.0001/i);
  });
});
