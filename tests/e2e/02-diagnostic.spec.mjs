// Live diagnostic, end to end against the mock dev server (mock Supabase, mock Claude, in-memory Blobs): intake, validation, the
// live run (5 crew steps), the report, run privacy (404 for another user, W3-09) and every failure branch of the run driver.
// The dev mocks cannot inject failures, so the failure branches mock /api/diagnostic/* with page.route (service workers blocked).
import { test, expect } from '@playwright/test';
import { DESCRIPTION, START_BODY, apiPost, apiToken, expectNoSeriousAxe, fillIntake, noHorizontalScroll, ownBase, signIn, uniqueEmail, BANNED, visibleCopyText } from './helpers.mjs';

test.use({ serviceWorkers: 'block' });

const RUN_ID = '2026-12-12_01ARZ3NDEKTSV4RRFFQ69G5FAV';
const CREW = ['Margo', 'Felix', 'Bridget', 'Grace', 'Penny'];

test.describe('intake form', () => {
  test('signed out: Run opens the sign-in gate and keeps what was typed', async ({ page }, testInfo) => {
    await page.goto(`${ownBase(testInfo)}/diagnose/`);
    await fillIntake(page);
    await page.click('#run-btn');
    const gate = page.locator('dialog[open]');
    await expect(gate).toBeVisible();
    await expect(gate.getByRole('link').first()).toHaveAttribute('href', /^\/signin\/\?next=/);
    await expect(gate.getByRole('button', { name: /google/i })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#description')).toHaveValue(DESCRIPTION);
  });

  test('validation: description minimum and maximum, headcount range, required selects; input is kept', async ({ page }, testInfo) => {
    const base = ownBase(testInfo);
    await signIn(page, base, uniqueEmail(testInfo));
    await expect(page.locator('#runs-left')).toContainText(/3 of 3/);
    const startCalls = [];
    page.on('request', (r) => { if (r.url().endsWith('/api/diagnostic/start')) startCalls.push(r.url()); });

    await page.click('#run-btn'); // everything empty
    for (const id of ['industry', 'headcount', 'metro', 'description']) await expect(page.locator(`#${id}-err`), id).toBeVisible();
    await expect(page.locator('#description')).toHaveAttribute('aria-describedby', /description-err/);

    await fillIntake(page, { headcount: '4', description: 'x'.repeat(79) });
    await page.click('#run-btn');
    await expect(page.locator('#description-err')).toContainText(/79/);
    await expect(page.locator('#headcount-err')).toBeVisible();
    await expect(page.locator('#description')).toHaveValue('x'.repeat(79)); // 3.3.7: input kept

    await page.fill('#headcount', '51');
    await page.fill('#description', 'y'.repeat(6001));
    await page.click('#run-btn');
    await expect(page.locator('#description-err')).toContainText(/1/); // over by 1
    await expect(page.locator('#headcount-err')).toBeVisible();
    await page.fill('#headcount', 'abc');
    await page.click('#run-btn');
    await expect(page.locator('#headcount-err')).toBeVisible();

    await page.fill('#headcount', '14');
    await page.fill('#description', 'z'.repeat(80));
    await page.locator('#description').blur();
    await expect(page.locator('#description-err')).toBeHidden();
    await expect(page.locator('#headcount-err')).toBeHidden();
    expect(startCalls, 'invalid input never reaches the server').toEqual([]);
  });

  test('the server enforces the same bounds (79 and 6001 characters, unknown keys, no consent)', async ({ request }, testInfo) => {
    const base = ownBase(testInfo);
    const token = await apiToken(request, base, uniqueEmail(testInfo));
    for (const [label, data] of [
      ['79 chars', { ...START_BODY, description: 'x'.repeat(79) }],
      ['6001 chars', { ...START_BODY, description: 'x'.repeat(6001) }],
      ['no consent', { ...START_BODY, consent: false }],
      ['extra key', { ...START_BODY, admin: true }],
      ['headcount 0', { ...START_BODY, headcount: 0 }],
    ]) {
      const res = await apiPost(request, base, token, '/api/diagnostic/start', data);
      expect(res.status(), label).toBe(400);
      expect((await res.json()).error.code, label).toBe('invalid_body');
    }
    const huge = await apiPost(request, base, token, '/api/diagnostic/start', { ...START_BODY, description: 'x'.repeat(20_000) });
    expect([400, 413]).toContain(huge.status());
    const noAuth = await request.post(`${base}/api/diagnostic/start`, { data: START_BODY, headers: { origin: base } });
    expect(noAuth.status()).toBe(401);
    const badOrigin = await request.post(`${base}/api/diagnostic/start`, { data: START_BODY, headers: { origin: 'https://evil.example', authorization: `Bearer ${token}` } });
    expect(badOrigin.status()).toBe(403);
    expect((await badOrigin.json()).error.code).toBe('bad_origin');
    // dollar amounts written by the owner are valid input (D-45): the body is accepted, so only the rejects above burned no quota
  });

  test('a dollar amount in the description is accepted input (D-45), and HTML in it renders as text', async ({ page }, testInfo) => {
    const base = ownBase(testInfo);
    await signIn(page, base, uniqueEmail(testInfo));
    let sent;
    await page.route('**/api/diagnostic/start', (route) => { sent = route.request().postDataJSON(); return route.abort(); });
    const evil = `${DESCRIPTION} The owner approves anything over $500. <img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>`;
    await fillIntake(page, { description: evil });
    await page.click('#run-btn');
    await expect.poll(() => sent?.description).toContain('$500');
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
    await expect(page.locator('main img[src="x"]')).toHaveCount(0);
  });

  test('axe on the signed-in intake form', async ({ page }, testInfo) => {
    await signIn(page, ownBase(testInfo), uniqueEmail(testInfo));
    await page.waitForLoadState('networkidle');
    await expectNoSeriousAxe(page, testInfo, 'diagnose-signed-in');
  });
});

test.describe('live run, real mock server', () => {
  test('sign in, intake, five crew steps hand off in order, then the report', async ({ page, request }, testInfo) => {
    const base = ownBase(testInfo);
    const email = uniqueEmail(testInfo, 'owner-of-run');
    await page.addInitScript(() => {
      // Record every state change of the five crew rows so the test can check the hand-off order without racing the UI.
      window.__trail = [];
      document.addEventListener('DOMContentLoaded', () => {
        new MutationObserver(() => {
          document.querySelectorAll('.crew-step').forEach((li, i) => {
            const s = `${i + 1}:${li.dataset.state}`;
            if (window.__trail[window.__trail.length - 1] !== s && !window.__trail.includes(s)) window.__trail.push(s);
          });
        }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-state'], childList: true });
      });
    });
    await signIn(page, base, email);
    await fillIntake(page);
    await page.click('#run-btn');
    await page.waitForURL('**/run/?id=*');
    const runId = new URL(page.url()).searchParams.get('id');
    expect(runId).toMatch(/^\d{4}-\d{2}-\d{2}_[0-9A-Z]{26}$/);

    await expect(page.locator('.crew-step')).toHaveCount(5);
    for (let i = 0; i < 5; i++) await expect(page.locator('.crew-step__name').nth(i)).toHaveText(CREW[i]);
    await expect(page.locator('#run-complete')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#run-complete')).toBeFocused();
    await expect(page.locator('progress.progress')).toHaveAttribute('value', '5');
    await expect(page.locator('#live-status')).toContainText(/ready/i);
    // every step was seen working, and each finished step hands off to the next crew member by name
    const trail = await page.evaluate(() => window.__trail);
    for (let n = 1; n <= 5; n++) expect(trail.some((t) => t.startsWith(`${n}:`) && /working|retrying/.test(t)), `step ${n} working: ${trail}`).toBe(true);
    for (let i = 0; i < 4; i++) await expect(page.locator('.crew-step__note').nth(i)).toContainText(CREW[i + 1]);
    await expect(page.locator('.crew-step[data-state="error"]')).toHaveCount(0);
    await expectNoSeriousAxe(page, testInfo, 'run-complete');
    expect(await noHorizontalScroll(page)).toBeLessThanOrEqual(0);

    await page.getByRole('link', { name: 'View report' }).click();
    await page.waitForURL('**/report/?id=*');
    await expect(page.locator('#report-title')).toBeFocused();
    for (const id of ['summary', 'chart', 'roles', 'tools', 'approvals', 'costs', 'sequence', 'scope']) await expect(page.locator(`section#${id}`), id).toHaveCount(1);
    await expect(page.locator('article.role-card').first()).toBeVisible();
    await expect(page.locator('#costs')).toContainText(/Estimate/);
    await expect(page.locator('#costs')).toContainText(/derived/i);
    expect(await visibleCopyText(page, 'main')).not.toMatch(BANNED);
    await expect(page.locator('main')).not.toContainText(/hypothetical company\./i); // a live report is not the sample
    expect.soft(await noHorizontalScroll(page), "live report overflows the phone width").toBeLessThanOrEqual(0);
    await expectNoSeriousAxe(page, testInfo, 'report-live');

    // W3-09: another user gets 404 not_found (run IDs cannot be probed), on both the report and the step endpoints
    const other = await apiToken(request, base, uniqueEmail(testInfo, 'other'));
    const rep = await request.get(`${base}/api/diagnostic/report?id=${runId}`, { headers: { authorization: `Bearer ${other}` } });
    expect(rep.status()).toBe(404);
    expect((await rep.json()).error.code).toBe('not_found');
    const stp = await apiPost(request, base, other, '/api/diagnostic/step', { runId, step: 1 });
    expect(stp.status()).toBe(404);
    expect((await stp.json()).error.code).toBe('not_found');
    // ... and the same as a run that never existed (no oracle)
    const ghost = await request.get(`${base}/api/diagnostic/report?id=2026-12-12_01ARZ3NDEKTSV4RRFFQ69G5FAV`, { headers: { authorization: `Bearer ${other}` } });
    expect(ghost.status()).toBe(404);
    // the owner still reads it
    const mine = await request.get(`${base}/api/diagnostic/report?id=${runId}`, { headers: { authorization: `Bearer ${await apiToken(request, base, email)}` } });
    expect(mine.status()).toBe(200);
    expect((await mine.json()).report).toBeTruthy();
    // signed out: 401
    expect((await request.get(`${base}/api/diagnostic/report?id=${runId}`)).status()).toBe(401);
  });

  test("another user opening the report link sees a not-found screen, not the report", async ({ browser, page }, testInfo) => {
    const base = ownBase(testInfo);
    const res = await page.request.post(`${base}/auth/v1/token?grant_type=password`, { data: { email: uniqueEmail(testInfo, 'a'), password: 'x' } });
    const token = (await res.json()).access_token;
    const start = await apiPost(page.request, base, token, '/api/diagnostic/start', START_BODY);
    expect(start.status()).toBe(201);
    const { runId } = await start.json();
    const ctx = await browser.newContext({ ...testInfo.project.use, serviceWorkers: 'block' });
    const p2 = await ctx.newPage();
    try {
      await signIn(p2, base, uniqueEmail(testInfo, 'b'), `/report/?id=${runId}`);
      await expect(p2.locator('h1')).toContainText(/not found|couldn.t find|isn.t available/i);
      await expect(p2.locator('section#costs')).toHaveCount(0);
      await p2.goto(`${base}/run/?id=${runId}`);
      await expect(p2.locator('h1')).toContainText(/not found|couldn.t find|isn.t available/i);
      await expect(p2.locator('.crew-step__name', { hasText: 'Margo' })).toHaveCount(0);
    } finally { await ctx.close(); }
  });

  test('a malformed run id shows a not-found screen', async ({ page }, testInfo) => {
    const base = ownBase(testInfo);
    await signIn(page, base, uniqueEmail(testInfo));
    await page.goto(`${base}/run/?id=../../etc/passwd`);
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.locator('.crew-step')).toHaveCount(0);
    await page.goto(`${base}/report/?id=%3Cscript%3E`);
    await expect(page.locator('section#costs')).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------------------------------------- failure branches (mocked API)
function progress(done = 0, extra = {}) {
  return CREW.map((displayName, i) => ({
    step: i + 1, agent: ['process-archaeologist', 'org-designer', 'connector-architect', 'approval-officer', 'unit-economist'][i], displayName,
    status: i < done ? 'done' : 'pending', attempts: i < done ? 1 : 0, maxAttempts: 3, startedAt: null, finishedAt: null,
    handoff: i < done ? `${displayName} handoff line.` : null, counts: null, errorCode: null, ...extra,
  }));
}
const err = (status, code, more = {}) => ({ status, json: { error: { code, message: 'x', ...more } } });

/** Mocks start/step/report. `onStep(step, callNo)` returns a fulfill spec, or undefined to answer success. */
async function mockApi(page, { onStep, report, startStatus } = {}) {
  const calls = { start: 0, steps: [], report: 0 };
  let done = 0;
  await page.route('**/api/diagnostic/start', (route) => {
    calls.start++;
    if (startStatus) return route.fulfill(startStatus);
    return route.fulfill({ status: 201, json: { runId: RUN_ID, progress: progress(0), quota: { usedToday: 1, dailyLimit: 3, resetsAt: '2026-12-13T05:00:00.000Z' } } });
  });
  await page.route('**/api/diagnostic/step', async (route) => {
    const { step } = route.request().postDataJSON();
    calls.steps.push(step);
    const callNo = calls.steps.filter((s) => s === step).length;
    const special = onStep?.(step, callNo, route);
    if (special === 'abort') return route.abort('connectionfailed');
    if (special) return route.fulfill(special);
    done = step;
    return route.fulfill({ status: 200, json: { runId: RUN_ID, step, status: 'done', cached: false, progress: progress(step), reportReady: step === 5, counts: null } });
  });
  await page.route('**/api/diagnostic/report**', (route) => {
    calls.report++;
    const r = report?.(done, calls);
    return route.fulfill(r ?? { status: 200, json: { runId: RUN_ID, status: done === 5 ? 'complete' : 'running', progress: progress(done), report: done === 5 ? {} : null } });
  });
  return calls;
}
async function startMockedRun(page, testInfo, opts) {
  const calls = await mockApi(page, opts);
  await signIn(page, ownBase(testInfo), uniqueEmail(testInfo));
  await fillIntake(page);
  await page.click('#run-btn');
  await page.waitForURL('**/run/?id=*');
  return calls;
}

test.describe('run driver failure branches (mocked API)', () => {
  test('503 upstream_unavailable (retryable): the same step is called again and the run completes', async ({ page }, testInfo) => {
    const calls = await startMockedRun(page, testInfo, { onStep: (s, n) => (s === 2 && n === 1 ? err(503, 'upstream_unavailable', { retryable: true, retryAfterSeconds: 1 }) : undefined) });
    await expect(page.locator('#run-complete')).toBeVisible({ timeout: 30_000 });
    expect(calls.steps.filter((s) => s === 2)).toHaveLength(2);
    expect(calls.steps).toEqual([1, 2, 2, 3, 4, 5]);
    await expect(page.locator('#run-failure')).toHaveCount(0);
  });

  test('503 retries are shown as a retry on that step, never as a failure', async ({ page }, testInfo) => {
    let release;
    const gate = new Promise((r) => { release = r; });
    await startMockedRun(page, testInfo, { onStep: (s, n) => (s === 1 && n === 1 ? err(503, 'upstream_unavailable', { retryable: true, retryAfterSeconds: 2 }) : undefined) });
    await expect(page.locator('.crew-step').first()).toHaveAttribute('data-state', /retrying|working/, { timeout: 10_000 });
    await expect(page.locator('#run-complete')).toBeVisible({ timeout: 30_000 });
    release(); await gate;
  });

  test('502 step_failed is final: failure screen, refunded copy, Start a new run only, no more step calls', async ({ page }, testInfo) => {
    const calls = await startMockedRun(page, testInfo, { onStep: (s) => (s === 3 ? err(502, 'step_failed') : undefined) });
    await expect(page.locator('#run-failure')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#run-failure')).toBeFocused();
    await expect(page.getByRole('link', { name: /start a new run/i })).toHaveAttribute('href', '/diagnose/');
    await expect(page.getByRole('button', { name: /resume|try again|retry/i })).toHaveCount(0);
    await expect(page.locator('.crew-step').nth(2)).toHaveAttribute('data-state', 'error');
    await expect(page.locator('.crew-step').nth(1)).not.toHaveAttribute('data-state', 'error');
    await page.waitForTimeout(2500);
    expect(calls.steps, 'no retry after a final 502, no later steps').toEqual([1, 2, 3]);
    await expect(page.locator('[role="alert"]').first()).toContainText(/\S/);
    await expectNoSeriousAxe(page, testInfo, 'run-failed');
  });

  test('409 attempts_exhausted is final too', async ({ page }, testInfo) => {
    const calls = await startMockedRun(page, testInfo, { onStep: (s) => (s === 1 ? err(409, 'attempts_exhausted') : undefined) });
    await expect(page.locator('#run-failure')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('link', { name: /start a new run/i })).toBeVisible();
    expect(calls.steps).toEqual([1]);
  });

  test('409 run_ended: the driver re-reads the run and shows the finished report', async ({ page }, testInfo) => {
    const calls = await startMockedRun(page, testInfo, {
      onStep: (s) => (s === 4 ? err(409, 'run_ended') : undefined),
      report: (d, c) => (c.steps.includes(4)
        ? { status: 200, json: { runId: RUN_ID, status: 'complete', progress: progress(5), report: {} } }
        : { status: 200, json: { runId: RUN_ID, status: 'running', progress: progress(0), report: null } }),
    });
    await expect(page.locator('#run-complete')).toBeVisible({ timeout: 20_000 });
    expect(calls.report).toBeGreaterThan(0);
    expect(calls.steps).toEqual([1, 2, 3, 4]);
  });

  test('409 run_ended with no report: failure screen with Start a new run', async ({ page }, testInfo) => {
    await startMockedRun(page, testInfo, {
      onStep: (s) => (s === 2 ? err(409, 'run_ended') : undefined),
      report: (d, c) => ({ status: 200, json: { runId: RUN_ID, status: c.steps.includes(2) ? 'failed' : 'running', progress: progress(c.steps.includes(2) ? 1 : 0), report: null } }),
    });
    await expect(page.locator('#run-failure')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('link', { name: /start a new run/i })).toBeVisible();
  });

  test('409 prior_step_missing: the driver re-syncs from the server and carries on', async ({ page }, testInfo) => {
    const calls = await startMockedRun(page, testInfo, {
      onStep: (s, n) => (s === 2 && n === 1 ? err(409, 'prior_step_missing') : undefined),
      report: (d, c) => ({ status: 200, json: { runId: RUN_ID, status: 'running', progress: progress(c.steps.includes(2) ? 1 : 0), report: null } }),
    });
    await expect(page.locator('#run-complete')).toBeVisible({ timeout: 30_000 });
    expect(calls.steps).toEqual([1, 2, 2, 3, 4, 5]);
  });

  test('422 refused: a refusal screen, never retried', async ({ page }, testInfo) => {
    const calls = await startMockedRun(page, testInfo, { onStep: (s) => (s === 1 ? err(422, 'refused') : undefined) });
    await expect(page.locator('#run-failure')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('link', { name: /start a new run/i })).toBeVisible();
    await page.waitForTimeout(1500);
    expect(calls.steps).toEqual([1]);
  });

  test('422 input_stopped: tells the owner the text was not a business description', async ({ page }, testInfo) => {
    const calls = await startMockedRun(page, testInfo, { onStep: (s) => (s === 2 ? err(422, 'input_stopped') : undefined) });
    await expect(page.locator('#run-failure')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('link', { name: /start a new run/i })).toBeVisible();
    expect(calls.steps).toEqual([1, 2]);
  });

  test('429 spend_cap_reached (daily and monthly) show the paused screen with a start-new link', async ({ page }, testInfo) => {
    await startMockedRun(page, testInfo, { onStep: (s) => (s === 2 ? err(429, 'spend_cap_reached', { reason: 'spend_daily', resetsAt: '2026-12-13T05:00:00.000Z' }) : undefined) });
    await expect(page.locator('#run-failure')).toContainText(/paused|used up|limit/i, { timeout: 20_000 });
    await expect(page.locator('main')).toContainText(/midnight Eastern/i);
    await expect(page.locator('main')).not.toContainText(/\$\d/); // never shows our dollar caps
  });

  test('429 spend_monthly names the reset date', async ({ page }, testInfo) => {
    await startMockedRun(page, testInfo, { onStep: (s) => (s === 1 ? err(429, 'spend_cap_reached', { reason: 'spend_monthly', resetsAt: '2027-01-01T05:00:00.000Z' }) : undefined) });
    await expect(page.locator('#run-failure')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('main')).toContainText(/January 1/);
  });

  test('401 mid-run: the signed-out screen with a Sign in link', async ({ page }, testInfo) => {
    await startMockedRun(page, testInfo, { onStep: (s) => (s === 2 ? err(401, 'unauthenticated') : undefined) });
    await expect(page.getByRole('link', { name: /sign in/i }).last()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.crew-step')).toHaveCount(0);
  });

  test('404 not_found mid-run: the not-found screen', async ({ page }, testInfo) => {
    await startMockedRun(page, testInfo, { onStep: (s) => (s === 1 ? err(404, 'not_found') : undefined) });
    await expect(page.locator('h1')).toContainText(/not found|couldn.t find|isn.t available/i, { timeout: 20_000 });
  });

  test('network errors with no HTTP status: bounded retries, then a Resume button', async ({ page }, testInfo) => {
    const calls = await startMockedRun(page, testInfo, { onStep: (s) => (s === 2 ? 'abort' : undefined) });
    await expect(page.locator('#run-failure')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: /resume/i })).toBeVisible();
    expect(calls.steps.filter((s) => s === 2).length, 'bounded: at most 3 fresh calls').toBeLessThanOrEqual(3);
    expect(calls.steps.filter((s) => s === 2).length).toBeGreaterThanOrEqual(2);
  });

  test('network errors while the browser is online never say "you went offline"', async ({ page }, testInfo) => {
    await startMockedRun(page, testInfo, { onStep: (s) => (s === 2 ? 'abort' : undefined) });
    await expect(page.locator('#run-failure')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#run-result')).not.toContainText(/went offline/i);
    await expect(page.locator('#run-result')).toContainText(/LumenAI didn.t answer/i);
  });

  test('step 1 answers "continue" after its first call (D-49): called once more, then the run carries on', async ({ page }, testInfo) => {
    const calls = await startMockedRun(page, testInfo, {
      onStep: (s, n) => (s === 1 && n === 1
        ? { status: 200, json: { runId: RUN_ID, step: 1, status: 'continue', cached: false, progress: progress(0, {}).map((p, i) => (i === 0 ? { ...p, status: 'running', attempts: 1 } : p)), reportReady: false, counts: null } }
        : undefined),
    });
    await expect(page.locator('#run-complete')).toBeVisible({ timeout: 30_000 });
    expect(calls.steps).toEqual([1, 1, 2, 3, 4, 5]);
    await expect(page.locator('#run-failure')).toHaveCount(0);
  });

  test('Netlify ends the function at 30 s (502/504, no JSON): "This step took too long. Try again." with Resume, never "offline"', async ({ page }, testInfo) => {
    const calls = await startMockedRun(page, testInfo, {
      onStep: (s, n) => (s === 1 ? { status: n % 2 ? 502 : 504, contentType: 'text/plain', body: 'Task timed out' } : undefined),
    });
    await expect(page.locator('#run-failure')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#run-failure').locator('..')).toContainText('This step took too long. Try again.');
    await expect(page.getByRole('button', { name: /resume/i })).toBeVisible();
    await expect(page.locator('#run-result')).not.toContainText(/offline/i);
    expect(calls.steps.filter((s) => s === 1).length, 'bounded: at most 3 fresh calls').toBeLessThanOrEqual(3);
  });

  test('our own step timeout: 503 step_timeout retries, then 502 step_failed step_timeout says too long and refunded', async ({ page }, testInfo) => {
    const calls = await startMockedRun(page, testInfo, {
      onStep: (s, n) => (s === 1
        ? (n < 3 ? err(503, 'upstream_unavailable', { retryable: true, retryAfterSeconds: 1, reason: 'step_timeout' }) : err(502, 'step_failed', { reason: 'step_timeout' }))
        : undefined),
    });
    await expect(page.locator('#run-failure')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#run-failure').locator('..')).toContainText(/took too long/i);
    await expect(page.locator('#run-failure').locator('..')).toContainText(/won.t count/i);
    await expect(page.locator('#run-result')).not.toContainText(/offline/i);
    expect(calls.steps).toEqual([1, 1, 1]);
  });

  test('a 429 from Netlify at step 4 (no JSON) waits it out: a clear notice, not a failed try, then the run completes (D-50)', async ({ page }, testInfo) => {
    const calls = await startMockedRun(page, testInfo, {
      onStep: (s, n) => (s === 4 && n <= 2 ? { status: 429, headers: { 'retry-after': '1' }, contentType: 'text/plain', body: 'Too Many Requests' } : undefined),
    });
    await expect(page.locator('#run-notice')).toContainText(/Too many requests from this connection/i, { timeout: 20_000 });
    await expect(page.locator('#run-complete')).toBeVisible({ timeout: 30_000 });
    expect(calls.steps).toEqual([1, 2, 3, 4, 4, 4, 5]);
    await expect(page.locator('#run-failure')).toHaveCount(0);
  });

  test('a 429 that never clears ends with a rate-limit screen and Resume, never "offline" or "failed after 3 tries"', async ({ page }, testInfo) => {
    const calls = await startMockedRun(page, testInfo, {
      onStep: (s) => (s === 2 ? { status: 429, headers: { 'retry-after': '1' }, contentType: 'text/plain', body: 'Too Many Requests' } : undefined),
    });
    await expect(page.locator('#run-failure')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#run-result')).toContainText(/Too many requests came from this connection/i);
    await expect(page.getByRole('button', { name: /resume/i })).toBeVisible();
    await expect(page.locator('#run-result')).not.toContainText(/offline|after 3 tries/i);
    expect(calls.steps.filter((s) => s === 2)).toHaveLength(7); // 1 call + 6 waits, none counted as a try
  });

  test('a 503 that is not retryable ends the run', async ({ page }, testInfo) => {
    await startMockedRun(page, testInfo, { onStep: (s) => (s === 1 ? err(503, 'bad_config') : undefined) });
    await expect(page.locator('#run-failure')).toBeVisible({ timeout: 30_000 });
  });

  test('start 503 ledger_unavailable shows an error and keeps the typed description', async ({ page }, testInfo) => {
    await mockApi(page, { startStatus: err(503, 'ledger_unavailable', { retryable: true }) });
    await signIn(page, ownBase(testInfo), uniqueEmail(testInfo));
    await fillIntake(page);
    await page.click('#run-btn');
    await expect(page.locator('#state-box')).toBeVisible();
    await expect(page).toHaveURL(/\/diagnose\//);
    await expect(page.locator('#description')).toHaveValue(DESCRIPTION);
  });
});
