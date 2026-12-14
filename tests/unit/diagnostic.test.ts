// Integration tests for /api/diagnostic/{start,step,report} (owner: software-architect).
// Real service code, real crew runner, real assemble + economics; fakes for Claude, Supabase and Blobs.
import Anthropic from '@anthropic-ai/sdk';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { MemoryKV } from '../../netlify/functions/_lib/console-store.ts';
import { handleReport, handleStart, handleStep, type DiagnosticDeps } from '../../netlify/functions/_lib/diagnostic/service.ts';
import { diagSpendKeys, worstCaseUsd } from '../../netlify/functions/_lib/diagnostic/spend.ts';
import { recordedMessage, scriptedClient } from '../../netlify/functions/_lib/crew/replay.ts';
import { CREW_STEPS } from '../../netlify/functions/_lib/crew/config.ts';
import { nextEasternMidnight, type ClaimResult } from '../../netlify/functions/_lib/runs-ledger.ts';
import { createWageLookup } from '../../netlify/functions/_lib/wages.ts';
import { AuthError } from '../../netlify/functions/_lib/auth.ts';
import { DiagnosticStartResponse, DiagnosticStepResponse, Report, ApiError, runKeys } from '../../netlify/functions/_lib/contracts.ts';
import { bayside, readJson, specPrompts, staticData } from '../crew/helpers.ts';

const ORIGIN = 'https://lumenai.example';
const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-12-12T15:00:00Z');
const fx = bayside();
const usage = { input_tokens: 3000, output_tokens: 1500, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } as Anthropic.Usage;

/** Fake ledger with the same rules as claim_diagnostic_run: 3 per user, 15 overall, per Eastern day (D-42). */
function fakeLedger(limits = { user: 3, global: 15 }) {
  const runs = new Map<string, { userId: string; status: 'running' | 'succeeded' | 'failed' | 'refunded' }>();
  const counted = (pred: (r: { userId: string; status: string }) => boolean) => [...runs.values()].filter((r) => r.status !== 'refunded' && pred(r)).length;
  return {
    runs,
    async claim(userId: string, runId: string): Promise<ClaimResult> {
      const base = { limits, runDay: '2026-12-12', resetsAt: nextEasternMidnight(NOW).toISOString() };
      const userRuns = counted((r) => r.userId === userId);
      const globalRuns = counted(() => true);
      if (userRuns >= limits.user) return { allowed: false, reason: 'user_daily_limit', userRuns, globalRuns, ...base };
      if (globalRuns >= limits.global) return { allowed: false, reason: 'global_daily_limit', userRuns, globalRuns, ...base };
      runs.set(runId, { userId, status: 'running' });
      return { allowed: true, reason: 'ok', userRuns: userRuns + 1, globalRuns: globalRuns + 1, ...base };
    },
    async finish(runId: string, status: 'succeeded' | 'failed') { const r = runs.get(runId); if (r && r.status === 'running') r.status = status; return !!r; },
    async refund(runId: string) { const r = runs.get(runId); if (r) r.status = 'refunded'; return !!r; },
  };
}

type Respond = (step: number, n: number) => unknown;
const okReply: Respond = (step) => recordedMessage(CREW_STEPS[step as 1].model, fx.steps[String(step)], { usage });
const stepOf = (body: Anthropic.MessageCreateParamsNonStreaming) =>
  Number(Object.values(CREW_STEPS).find((p) => p.model === body.model && (body.max_tokens === p.maxTokens || body.max_tokens === p.assessmentMaxTokens)
    && JSON.stringify(body.system).includes(specPrompts()[p.step].slice(0, 60)))?.step ?? 0);

function makeDeps(over: { respond?: Respond; env?: Record<string, string>; ledger?: ReturnType<typeof fakeLedger>; timeoutMs?: number; now?: () => Date } = {}) {
  const respond = over.respond ?? okReply;
  const client = scriptedClient((body, _o, n) => respond(stepOf(body), n));
  const ledger = over.ledger ?? fakeLedger();
  const pricing = readJson('data/pricing.json');
  const wages = createWageLookup(readJson('data/wages-snapshot.json'));
  const deps: DiagnosticDeps = {
    runs: new MemoryKV(), attempts: new MemoryKV(), spend: new MemoryKV(),
    async authenticate(req) {
      const t = req.headers.get('authorization');
      if (t === 'Bearer a') return { userId: USER_A };
      if (t === 'Bearer b') return { userId: USER_B };
      throw new AuthError(401, 'unauthenticated', 'Sign in to continue.');
    },
    ledger,
    crew: () => ({ client, prompts: specPrompts(), data: staticData(), ...(over.timeoutMs !== undefined ? { timeoutMs: over.timeoutMs } : {}) }),
    pricing: { version: pricing.version, models: pricing.models },
    wages: { wage: wages.wage, info: wages.info },
    connectorsVersion: readJson('data/connectors.json').version,
    env: { URL: ORIGIN, ...(over.env ?? {}) },
    now: over.now ?? (() => NOW),
  };
  return { deps, client, ledger };
}

const startBody = { industry: 'Property management', headcount: 14, metroAreaCode: '0045300', description: fx.input.description, consent: true };
function post(path: string, body: unknown, { user = 'a', origin = ORIGIN as string | null, raw }: { user?: string; origin?: string | null; raw?: string } = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json', authorization: `Bearer ${user}` };
  if (origin) headers.origin = origin;
  return new Request(`${ORIGIN}${path}`, { method: 'POST', headers, body: raw ?? JSON.stringify(body) });
}
const start = (d: DiagnosticDeps, user = 'a') => handleStart(post('/api/diagnostic/start', startBody, { user }), d);
/** One /step request: one function invocation. */
const stepOnce = (d: DiagnosticDeps, runId: string, n: number, user = 'a') => handleStep(post('/api/diagnostic/step', { runId, step: n }, { user }), d);
/** Like the browser's run driver: steps 1 and 4 answer "continue" after their first call (D-49, D-51), so call again. */
async function step(d: DiagnosticDeps, runId: string, n: number, user = 'a'): Promise<Response> {
  for (let i = 0; i < 4; i++) {
    const r = await stepOnce(d, runId, n, user);
    if (r.status !== 200 || (await r.clone().json() as { status?: string }).status !== 'continue') return r;
  }
  throw new Error('step kept answering continue');
}
const errOf = async (r: Response) => ApiError.parse(await r.json()).error;

async function startedRun(d: DiagnosticDeps): Promise<string> {
  const r = await start(d);
  expect(r.status).toBe(201);
  return DiagnosticStartResponse.parse(await r.json()).runId;
}

describe('happy path', () => {
  test('start → steps 1..5 → report validates; replays are cached with no Claude call', async () => {
    const { deps, client, ledger } = makeDeps();
    const runId = await startedRun(deps);
    for (const n of [1, 2, 3, 4, 5]) {
      const r = await step(deps, runId, n);
      expect(r.status, `step ${n}`).toBe(200);
      const body = DiagnosticStepResponse.parse(await r.json());
      expect(body).toMatchObject({ step: n, status: 'done', cached: false, reportReady: n === 5 });
    }
    expect(client.calls).toHaveLength(7); // steps 1 and 4 are two calls each (D-49, D-51)
    expect(ledger.runs.get(runId)?.status).toBe('succeeded');

    const again = DiagnosticStepResponse.parse(await (await step(deps, runId, 3)).json());
    expect(again.cached).toBe(true);
    expect(client.calls).toHaveLength(7);

    const rep = await handleReport(new Request(`${ORIGIN}/api/diagnostic/report?id=${runId}`, { headers: { authorization: 'Bearer a' } }), deps);
    expect(rep.status).toBe(200);
    const body = await rep.json() as { status: string; report: unknown };
    expect(body.status).toBe('complete');
    const report = Report.parse(body.report);
    expect(report.kind).toBe('live');
    // Every call counted toward spend (D-27).
    const day = (await deps.spend.get<{ calls: number; spentUsd: number; reservedUsd: number }>(diagSpendKeys(NOW).day))?.value;
    expect(day?.calls).toBe(7);
    expect(day?.spentUsd).toBeGreaterThan(0);
    expect(day?.reservedUsd).toBeCloseTo(0, 9);
  });

  test('steps out of order → 409 prior_step_missing, no Claude call', async () => {
    const { deps, client } = makeDeps();
    const runId = await startedRun(deps);
    const r = await step(deps, runId, 3);
    expect(r.status).toBe(409);
    expect((await errOf(r)).code).toBe('prior_step_missing');
    expect(client.calls).toHaveLength(0);
  });
});

describe('quota (D-42, D-43)', () => {
  test('4th run for one user the same day → 429 quota_exceeded, reason user_daily, resetsAt', async () => {
    const { deps } = makeDeps();
    for (let i = 0; i < 3; i++) await startedRun(deps);
    const r = await start(deps);
    expect(r.status).toBe(429);
    const e = await errOf(r);
    expect(e).toMatchObject({ code: 'quota_exceeded', reason: 'user_daily' });
    expect(e.resetsAt).toBe('2026-12-13T05:00:00.000Z');
  });

  test('16th run across all users → 429 quota_exceeded, reason global_daily', async () => {
    const ledger = fakeLedger();
    const { deps } = makeDeps({ ledger });
    const users = Array.from({ length: 6 }, (_, i) => `3333333${i}-3333-4333-8333-333333333333`);
    deps.authenticate = async (req) => ({ userId: users[Number(req.headers.get('authorization')!.slice(7))]! });
    let made = 0;
    for (let u = 0; u < 5; u++) for (let i = 0; i < 3; i++) { expect((await start(deps, String(u))).status).toBe(201); made++; }
    expect(made).toBe(15);
    const r = await start(deps, '5');
    expect(r.status).toBe(429);
    expect(await errOf(r)).toMatchObject({ code: 'quota_exceeded', reason: 'global_daily' });
  });

  test('ledger unavailable → 503, nothing stored', async () => {
    const { deps } = makeDeps();
    deps.ledger.claim = async () => ({ allowed: false, reason: 'ledger_unavailable', userRuns: null, globalRuns: null, limits: null, runDay: null, resetsAt: null } as unknown as ClaimResult);
    const r = await start(deps);
    expect(r.status).toBe(503);
    expect((await errOf(r)).code).toBe('ledger_unavailable');
  });
});

describe('spend caps (D-27, D-42)', () => {
  test('day cap reached → /start refused before claiming; /step refused before any Claude call', async () => {
    const { deps, client, ledger } = makeDeps();
    const runId = await startedRun(deps);
    await deps.spend.set(diagSpendKeys(NOW).day, { schemaVersion: 'diag-spend/1', spentUsd: 5, reservedUsd: 0, calls: 99, updatedAt: NOW.toISOString() });
    const s = await start(deps);
    expect(s.status).toBe(429);
    expect(await errOf(s)).toMatchObject({ code: 'spend_cap_reached', reason: 'spend_daily' });
    expect(ledger.runs.size).toBe(1);
    const r = await step(deps, runId, 1);
    expect(r.status).toBe(429);
    expect(await errOf(r)).toMatchObject({ code: 'spend_cap_reached', reason: 'spend_daily' });
    expect(client.calls).toHaveLength(0);
    // B4: a cap reached mid-run is our capacity limit → run ended and its claim refunded (D-27 clarification).
    expect(ledger.runs.get(runId)?.status).toBe('refunded');
  });

  test('B4: a run stopped by the spend cap partway through ends, is refunded and frees the user\'s daily slot', async () => {
    const { deps, client, ledger } = makeDeps();
    const runId = await startedRun(deps);
    expect((await step(deps, runId, 1)).status).toBe(200);
    expect(ledger.runs.get(runId)?.status).toBe('running');
    await deps.spend.set(diagSpendKeys(NOW).month, { schemaVersion: 'diag-spend/1', spentUsd: 20, reservedUsd: 0, calls: 1, updatedAt: NOW.toISOString() });
    const r = await step(deps, runId, 2);
    expect(r.status).toBe(429);
    expect(await errOf(r)).toMatchObject({ code: 'spend_cap_reached', reason: 'spend_monthly' });
    expect(client.calls).toHaveLength(2); // step 1's two calls only
    expect(ledger.runs.get(runId)?.status).toBe('refunded');
    const meta = (await deps.runs.get<{ status: string; refunded: boolean; steps: { step: number; status: string; errorCode: string | null }[] }>(runKeys(runId as never).meta))?.value;
    expect(meta).toMatchObject({ status: 'failed', refunded: true });
    expect(meta?.steps[1]).toMatchObject({ step: 2, status: 'failed', errorCode: 'spend_cap_reached:spend_monthly' });
    // The run has ended: a later call gets run_ended, not another cap refusal or a Claude call.
    expect((await errOf(await step(deps, runId, 2))).code).toBe('run_ended');
    // Refunded: the user still has 3 runs today once the cap allows.
    await deps.spend.set(diagSpendKeys(NOW).month, { schemaVersion: 'diag-spend/1', spentUsd: 0, reservedUsd: 0, calls: 1, updatedAt: NOW.toISOString() });
    for (let i = 0; i < 3; i++) expect((await start(deps)).status).toBe(201);
  });

  test('month cap reached → reason spend_monthly, resetsAt is the 1st of next month (Eastern)', async () => {
    const { deps } = makeDeps();
    await deps.spend.set(diagSpendKeys(NOW).month, { schemaVersion: 'diag-spend/1', spentUsd: 20, reservedUsd: 0, calls: 1, updatedAt: NOW.toISOString() });
    const e = await errOf(await start(deps));
    expect(e).toMatchObject({ code: 'spend_cap_reached', reason: 'spend_monthly', resetsAt: '2027-01-01T05:00:00.000Z' });
  });

  test('a worst-case reservation that would cross the cap is refused before the call', async () => {
    const { deps, client, ledger } = makeDeps({ env: { DIAG_DAILY_SPEND_CAP_USD: '0.01' } });
    const runId = await startedRun(deps);
    const r = await step(deps, runId, 1);
    expect(r.status).toBe(429);
    expect(client.calls).toHaveLength(0);
    expect(ledger.runs.get(runId)?.status).toBe('refunded');
    const att = (await deps.attempts.get<{ claims: { outcome: string }[] }>(runKeys(runId as never).attempts(1)))?.value;
    expect(att?.claims.map((c) => c.outcome)).toEqual(['fatal']);
  });

  test('worst case uses pricing.json cacheWrite5mPerM when present, 1.25 × input otherwise (Dana note 3)', () => {
    expect(worstCaseUsd({ inPerM: 2, outPerM: 10, cacheWrite5mPerM: 3 }, 1000)).toBeCloseTo((40_000 * 3 + 1000 * 10) / 1e6, 12);
    expect(worstCaseUsd({ inPerM: 2, outPerM: 10 }, 1000)).toBeCloseTo((40_000 * 2.5 + 1000 * 10) / 1e6, 12);
  });

  test('bad cap config fails closed → 503 bad_config', async () => {
    const { deps, ledger } = makeDeps({ env: { DIAG_MONTHLY_SPEND_CAP_USD: 'lots' } });
    const r = await start(deps);
    expect(r.status).toBe(503);
    expect((await errOf(r)).code).toBe('bad_config');
    expect(ledger.runs.size).toBe(0);
  });
});

describe('attempts and refunds (D-27, D-35)', () => {
  const failing: Respond = (s) => (s === 2 ? recordedMessage(CREW_STEPS[2].model, '{not json', { usage }) : okReply(s, 0));

  test('a failing step: 2 retries, then run failed + refunded; 5 calls → exactly 3 Claude calls', async () => {
    const { deps, client, ledger } = makeDeps({ respond: failing });
    const runId = await startedRun(deps);
    expect((await step(deps, runId, 1)).status).toBe(200);
    const codes: Array<[number, string]> = [];
    for (let i = 0; i < 5; i++) {
      const r = await step(deps, runId, 2);
      codes.push([r.status, (await errOf(r)).code]);
    }
    expect(codes).toEqual([
      [503, 'upstream_unavailable'], [503, 'upstream_unavailable'], [502, 'step_failed'], [409, 'run_ended'], [409, 'run_ended'],
    ]);
    expect(client.calls.filter((c) => stepOf(c.body) === 2)).toHaveLength(3);
    expect(ledger.runs.get(runId)?.status).toBe('refunded');
    const meta = (await deps.runs.get<{ status: string; refunded: boolean }>(runKeys(runId as never).meta))?.value;
    expect(meta).toMatchObject({ status: 'failed', refunded: true });
    const day = (await deps.spend.get<{ calls: number }>(diagSpendKeys(NOW).day))?.value;
    expect(day?.calls).toBe(5); // every call counts, failed ones too (step 1 is two calls)
  });

  test('a rejected step logs its code and a safe reason, never the output or the description', async () => {
    const leaky = structuredClone(fx.steps['1'] as { business: { summary: string } });
    leaky.business.summary = 'Average rent collected is $2,450 per door, see www.example.com';
    const { deps } = makeDeps({ respond: (s) => (s === 1 ? recordedMessage(CREW_STEPS[1].model, leaky, { usage }) : okReply(s, 0)) });
    const runId = await startedRun(deps);
    const lines: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((line: unknown) => { lines.push(String(line)); });
    try { expect((await step(deps, runId, 1)).status).toBe(503); } finally { spy.mockRestore(); }
    const logged = lines.map((l) => JSON.parse(l) as Record<string, unknown>).find((l) => l.event === 'diag_step_error');
    expect(logged).toMatchObject({ step: 1, attempt: 1, code: 'unsafe_output', cause: 'ours', outputTokens: usage.output_tokens, inputTokens: usage.input_tokens });
    expect(logged!.reason).toBe('$.business.summary: money; $.business.summary: url');
    const all = lines.join('\n');
    for (const leak of ['2,450', 'example.com', fx.input.description.slice(0, 40)]) expect(all).not.toContain(leak);
  });

  test('W3-10: a network error or an unexpected exception keeps the whole worst-case reservation as spend', async () => {
    for (const thrown of [new Anthropic.APIConnectionError({ message: 'socket hang up' }), new TypeError('boom')]) {
      const { deps } = makeDeps({ respond: (s) => { if (s === 1) throw thrown; return okReply(s, 0); } });
      const runId = await startedRun(deps);
      const r = await step(deps, runId, 1);
      expect(r.status).toBeGreaterThanOrEqual(500);
      const day = (await deps.spend.get<{ spentUsd: number; reservedUsd: number }>(diagSpendKeys(NOW).day))?.value;
      expect(day?.reservedUsd).toBe(0);
      expect(day?.spentUsd).toBeGreaterThan(0.05); // Sonnet worst case: 40k in × $2 × 1.25 + 8k out × $10 = $0.18
    }
  });

  test('attempts are claimed before the call: a 4th claim is refused with attempts_exhausted and no call', async () => {
    const { deps, client } = makeDeps({ respond: failing });
    const runId = await startedRun(deps);
    await step(deps, runId, 1);
    // Simulate 3 attempts already claimed (e.g. by concurrent tabs) while the run is still running.
    await deps.attempts.set(runKeys(runId as never).attempts(2), { schemaVersion: 'attempts/1', runId, step: 2, used: 3, claims: [] });
    const r = await step(deps, runId, 2);
    expect(r.status).toBe(409);
    expect((await errOf(r)).code).toBe('attempts_exhausted');
    expect(client.calls.filter((c) => stepOf(c.body) === 2)).toHaveLength(0);
  });

  test('a refusal stops the run: 422 refused, no retry, no refund', async () => {
    const refusing: Respond = (s) => (s === 1 ? recordedMessage(CREW_STEPS[1].model, '', { content: [], stop_reason: 'refusal', usage } as never) : okReply(s, 0));
    const { deps, client, ledger } = makeDeps({ respond: refusing });
    const runId = await startedRun(deps);
    const r = await step(deps, runId, 1);
    expect(r.status).toBe(422);
    expect((await errOf(r)).code).toBe('refused');
    expect(client.calls).toHaveLength(1);
    expect(ledger.runs.get(runId)?.status).toBe('failed');
  });
});

describe('Netlify 30 s limit (D-49): step 1 in two invocations, our own timeout, clear reasons', () => {
  const brokerage = readJson<{ input: { description: string }; step1: unknown }>('tests/fixtures/claude/brokerage-step1.json');
  const brokerageStart = { industry: 'Residential real estate brokerage', headcount: 14, metroAreaCode: '0045300', description: brokerage.input.description, consent: true };
  const brokerageReply: Respond = (s) => (s === 1 ? recordedMessage(CREW_STEPS[1].model, brokerage.step1, { usage }) : okReply(s, 0));
  const startBrokerage = async (d: DiagnosticDeps) => {
    const r = await handleStart(post('/api/diagnostic/start', brokerageStart), d);
    expect(r.status).toBe(201);
    return DiagnosticStartResponse.parse(await r.json()).runId;
  };

  test('the 14-person Tampa brokerage: step 1 answers "continue" after the task list, then "done" after the assessment; one call each', async () => {
    const { deps, client } = makeDeps({ respond: brokerageReply });
    const runId = await startBrokerage(deps);
    const first = DiagnosticStepResponse.parse(await (await stepOnce(deps, runId, 1)).json());
    expect(first).toMatchObject({ step: 1, status: 'continue', reportReady: false });
    expect(first.progress[0]).toMatchObject({ status: 'running', attempts: 1 });
    expect(client.calls).toHaveLength(1);
    expect((await deps.runs.get(runKeys(runId as never).step1Inventory))?.value).toMatchObject({ schemaVersion: 'step1-inventory/1' });
    const second = DiagnosticStepResponse.parse(await (await stepOnce(deps, runId, 1)).json());
    expect(second).toMatchObject({ step: 1, status: 'done', counts: { processes: 6, tasks: 16 } });
    expect(client.calls).toHaveLength(2);
    for (const c of client.calls) expect((c.options as { timeout?: number }).timeout).toBeLessThanOrEqual(24_000);
  });

  test('a call that runs out of time: 503 with reason step_timeout and a logged STEP_TIMEOUT; after 3 tries 502 step_failed, refunded', async () => {
    const hang: Respond = (s) => (s === 1 ? new Promise(() => {}) : okReply(s, 0));
    const { deps, ledger } = makeDeps({ respond: hang, timeoutMs: 40 });
    const runId = await startBrokerage(deps);
    const lines: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((line: unknown) => { lines.push(String(line)); });
    const got: Array<[number, string, string | undefined]> = [];
    try {
      for (let i = 0; i < 3; i++) {
        const r = await stepOnce(deps, runId, 1);
        const e = await errOf(r);
        got.push([r.status, e.code, (e as { reason?: string }).reason]);
      }
    } finally { spy.mockRestore(); }
    expect(got).toEqual([[503, 'upstream_unavailable', 'step_timeout'], [503, 'upstream_unavailable', 'step_timeout'], [502, 'step_failed', 'step_timeout']]);
    const errors = lines.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l.event === 'diag_step_error');
    expect(errors).toHaveLength(3);
    for (const e of errors) expect(e).toMatchObject({ step: 1, part: 'inventory', reasonCode: 'STEP_TIMEOUT', code: 'timeout', timeoutMs: 40 });
    expect(errors[0]!.reason).toBe('step 1 exceeded 40 ms');
    expect(ledger.runs.get(runId)?.status).toBe('refunded');
  });

  test('the call timeout shrinks so the whole invocation ends by 27 s, whatever the Blobs work before it took', async () => {
    let t = NOW.getTime();
    // Each read of the clock moves it on 2 s, as if every Blobs round trip were very slow.
    const { deps, client } = makeDeps({ respond: brokerageReply, now: () => { const d = new Date(t); t += 2_000; return d; } });
    const runId = await startBrokerage(deps);
    t = NOW.getTime();
    await stepOnce(deps, runId, 1);
    const timeout = (client.calls[0]!.options as { timeout: number }).timeout;
    expect(timeout).toBeLessThan(24_000);
    expect(timeout).toBeGreaterThanOrEqual(5_000);
  });
});

describe('step 4 in two invocations, and cut-off answers (D-51)', () => {
  test('step 4 answers "continue" after the gates, then "done" after the risks and pilot steps; one call each, both well under 24 s', async () => {
    const { deps, client } = makeDeps();
    const runId = await startedRun(deps);
    for (const n of [1, 2, 3]) expect((await step(deps, runId, n)).status).toBe(200);
    const before = client.calls.length;
    const first = DiagnosticStepResponse.parse(await (await stepOnce(deps, runId, 4)).json());
    expect(first).toMatchObject({ step: 4, status: 'continue', reportReady: false });
    expect((await deps.runs.get(runKeys(runId as never).step4Gates))?.value).toMatchObject({ schemaVersion: 'step4-gates/1' });
    const second = DiagnosticStepResponse.parse(await (await stepOnce(deps, runId, 4)).json());
    expect(second).toMatchObject({ step: 4, status: 'done' });
    const calls = client.calls.slice(before);
    expect(calls).toHaveLength(2);
    const required = calls.map((c) => (c.body.output_config?.format as unknown as { schema: { required: string[] } }).schema.required);
    expect(required[0]).toContain('gates');
    expect(required[0]).not.toContain('roleRisks');
    expect(required[1]).toContain('roleRisks');
    expect(required[1]).not.toContain('gates');
    for (const c of calls) {
      expect(c.body.max_tokens).toBe(2500);
      expect((c.options as { timeout?: number }).timeout).toBeLessThanOrEqual(24_000);
    }
  });

  test('an answer cut off at max_tokens: 503 output_truncated (never upstream_unavailable), logged OUTPUT_TRUNCATED; after 3 tries 502 step_failed, refunded', async () => {
    // What the Anthropic Console showed for step 4: HTTP 200, stop_reason max_tokens, output tokens = max_tokens exactly.
    const truncated: Respond = (s) => (s === 4
      ? recordedMessage(CREW_STEPS[4].model, '{"schemaVersion":"2-gates","gates":[{"id":"G1","roleId":"R1","trig', { stop_reason: 'max_tokens', usage: { ...usage, output_tokens: 2500 } })
      : okReply(s, 0));
    const { deps, ledger } = makeDeps({ respond: truncated });
    const runId = await startedRun(deps);
    for (const n of [1, 2, 3]) expect((await step(deps, runId, n)).status).toBe(200);
    const lines: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((line: unknown) => { lines.push(String(line)); });
    const got: Array<[number, string, string | undefined]> = [];
    try {
      for (let i = 0; i < 3; i++) {
        const e = await stepOnce(deps, runId, 4);
        const err = await errOf(e);
        got.push([e.status, err.code, (err as { reason?: string }).reason]);
      }
    } finally { spy.mockRestore(); }
    expect(got).toEqual([[503, 'output_truncated', 'output_truncated'], [503, 'output_truncated', 'output_truncated'], [502, 'step_failed', 'output_truncated']]);
    expect(got.some(([, code]) => code === 'upstream_unavailable')).toBe(false);
    const errors = lines.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l.event === 'diag_step_error');
    expect(errors).toHaveLength(3);
    for (const e of errors) {
      expect(e).toMatchObject({ step: 4, part: 'gates', reasonCode: 'OUTPUT_TRUNCATED', code: 'max_tokens', maxTokens: 2500, stopReason: 'max_tokens', outputTokens: 2500 });
    }
    expect(String(errors[0]!.reason)).toContain('at 2500 of 2500 output tokens');
    expect(ledger.runs.get(runId)?.status).toBe('refunded');
  });
});

describe('boundary checks', () => {
  let d: ReturnType<typeof makeDeps>;
  beforeEach(() => { d = makeDeps(); });

  test('wrong owner → 404 on step and report (same as unknown, D-35, W3-09), no Claude call', async () => {
    const runId = await startedRun(d.deps);
    const r = await step(d.deps, runId, 1, 'b');
    expect(r.status).toBe(404);
    expect((await errOf(r)).code).toBe('not_found');
    const rep = await handleReport(new Request(`${ORIGIN}/api/diagnostic/report?id=${runId}`, { headers: { authorization: 'Bearer b' } }), d.deps);
    expect(rep.status).toBe(404);
    expect(d.client.calls).toHaveLength(0);
  });

  test('Origin missing → 403 bad_origin (start and step)', async () => {
    const r = await handleStart(post('/api/diagnostic/start', startBody, { origin: null }), d.deps);
    expect(r.status).toBe(403);
    expect((await errOf(r)).code).toBe('bad_origin');
    const s = await handleStep(post('/api/diagnostic/step', { runId: '2026-12-12_01JF0000000000000000000000', step: 1 }, { origin: null }), d.deps);
    expect(s.status).toBe(403);
    expect(d.ledger.runs.size).toBe(0);
  });

  test('body > 16 KB → 413', async () => {
    const r = await handleStart(post('/api/diagnostic/start', null, { raw: JSON.stringify({ ...startBody, description: 'x'.repeat(17_000) }) }), d.deps);
    expect(r.status).toBe(413);
    expect(d.ledger.runs.size).toBe(0);
  });

  test('description under 80 characters → 400 invalid_body, no claim', async () => {
    const r = await handleStart(post('/api/diagnostic/start', { ...startBody, description: 'Too short.' }), d.deps);
    expect(r.status).toBe(400);
    expect(d.ledger.runs.size).toBe(0);
  });

  test('signed out → 401 before any claim', async () => {
    const r = await handleStart(post('/api/diagnostic/start', startBody, { user: 'nobody' }), d.deps);
    expect(r.status).toBe(401);
    expect(d.ledger.runs.size).toBe(0);
  });

  test('unknown run → 404', async () => {
    const r = await step(d.deps, '2026-12-12_01JF0000000000000000000000', 1);
    expect(r.status).toBe(404);
  });
});
