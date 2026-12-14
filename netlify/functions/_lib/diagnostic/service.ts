// Diagnostic API core (owner: software-architect). The three handlers in netlify/functions/diagnostic-*.mts
// are one-liners over these functions; everything here takes injected deps so tests run with MemoryKV and
// fake Claude/Supabase. Handlers never throw (D-35): every path returns a Response.
//
// /start: Origin → body (≤ 16 KB, zod) → sign-in → spend room (fail closed) → claim_diagnostic_run (D-43)
//         → write input + meta (Blobs `runs`) → 201.
// /step:  Origin → body → sign-in → meta + ownership → cached output? (no call) → prior steps done?
//         → claim attempt (CAS, ≤ 3, D-35) → reserve spend → ONE Claude call (crew runner) → settle spend
//         → store output (onlyIfNew) → progress → after step 5: economics + report → finish_diagnostic_run.
//         Failures: retryable → 503 (the browser's step runner calls again); exhausted from our side →
//         run failed + refund_diagnostic_run (D-27); refusal / input → run stopped, no refund.
// /report: sign-in → meta + ownership → {runId, status, progress, report|null}.
import {
  CrewStepError, decideRetry, runStep, runStep1Assessment, runStep1Inventory, runStep4Gates, runStep4Plan, safeLogText, type CrewDeps, type RunStore, type StepResult,
} from '../crew/runner.ts';
import { assembleReport, buildEconomicsInputs, reportAreaCode, type AssembledSteps } from '../crew/assemble.ts';
import { pinFor, MAX_ATTEMPTS_PER_STEP, STEP_FUNCTION_BUDGET_MS } from '../crew/config.ts';
import { RunInput, type StepNumber as CrewStepNumber } from '../crew/schemas.ts';
import type { StaticData, SpecPrompts } from '../crew/prompts.ts';
import type { MessagesClient } from '../crew/client.ts';
import { nextEasternMidnight, type ClaimResult } from '../runs-ledger.ts';
import { casUpdate, type KV } from '../console-store.ts';
import { checkOrigin, errorResponse, error, json, readJson, readQuery, allowMethods, HttpError, logEvent } from '../http.ts';
import {
  DiagnosticReportQuery, DiagnosticStartRequest, DiagnosticStepRequest, Report, RunMeta, initialProgress, runKeys,
  type DiagnosticInputRecord, type StepAttempts, type StepNumber, type StepProgress,
} from '../contracts.ts';
import { buildLiveReportEconomics, type WageLookup } from './report-economics.ts';
import {
  diagSpendBlocked, readDiagCaps, spendResetsAt, reserveDiagSpend, settleDiagSpend, usageCostUsd, worstCaseUsd, type ModelPrice,
} from './spend.ts';
import { newRunId } from './run-id.ts';

export interface CrewRuntime {
  client: MessagesClient;
  prompts: SpecPrompts;
  data: StaticData;
  timeoutMs?: number;
}

export interface DiagnosticDeps {
  runs: KV;
  attempts: KV;
  spend: KV;
  /** requireUser from auth.ts in production. Throws AuthError (rendered by errorResponse). */
  authenticate(req: Request): Promise<{ userId: string }>;
  ledger: {
    claim(userId: string, runId: string): Promise<ClaimResult>;
    finish(runId: string, status: 'succeeded' | 'failed'): Promise<boolean>;
    refund(runId: string): Promise<boolean>;
  };
  /** Built lazily so a missing key or manifest fails inside the handler's try (and only for /step). */
  crew(): CrewRuntime;
  pricing: { version: string; models: Record<string, ModelPrice> };
  wages: WageLookup;
  connectorsVersion: string | null;
  env: Record<string, string | undefined>;
  now(): Date;
}

interface StoredStepBlob {
  output: unknown;
  codeNotes: string[];
  annotations: Record<string, unknown>;
  counts: Record<string, number>;
  model: string;
  finishedAt: string;
}

const STEPS = [1, 2, 3, 4, 5] as const;

/** 429 spend_cap_reached with reason spend_daily | spend_monthly and resetsAt. */
function spendRefusal(reason: 'spend_daily' | 'spend_monthly', now: Date, runStopped: boolean): Response {
  const when = reason === 'spend_daily' ? 'today\'s' : 'this month\'s';
  const tail = runStopped
    ? ' This run has stopped and does not count against your daily limit. Try again later, or open the sample report.'
    : ' Try again later, or open the sample report.';
  return error(429, 'spend_cap_reached', `Live diagnostics have reached ${when} limit.${tail}`,
    { reason, resetsAt: spendResetsAt(reason, now, nextEasternMidnight) });
}

// ---------------------------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------------------------

async function loadMeta(d: DiagnosticDeps, runId: string): Promise<{ meta: RunMeta; etag: string } | null> {
  const e = await d.runs.get<unknown>(runKeys(runId as never).meta);
  if (!e) return null;
  const p = RunMeta.safeParse(e.value);
  if (!p.success) throw new HttpError(500, 'internal', 'The run record is damaged.');
  return { meta: p.data, etag: e.etag };
}

async function ownedMeta(d: DiagnosticDeps, runId: string, userId: string): Promise<RunMeta> {
  const m = await loadMeta(d, runId);
  if (!m) throw new HttpError(404, 'not_found', 'No such run.');
  // D-35: someone else's run is a 404, the same as a missing one, so run IDs can't be probed (Rook W3-09).
  if (m.meta.ownerId !== userId) throw new HttpError(404, 'not_found', 'No such run.');
  return m.meta;
}

async function updateMeta(d: DiagnosticDeps, runId: string, fn: (m: RunMeta) => RunMeta): Promise<RunMeta> {
  const key = runKeys(runId as never).meta;
  const r = await casUpdate<RunMeta>(d.runs, key, (cur) => {
    if (!cur) return undefined;
    return RunMeta.parse({ ...fn(cur), updatedAt: d.now().toISOString() });
  });
  if (!r.ok) throw new HttpError(503, 'upstream_unavailable', 'Please try again.', { retryable: true, retryAfterSeconds: 2 });
  return r.value;
}

const setStep = (m: RunMeta, step: StepNumber, patch: Partial<StepProgress>): RunMeta =>
  ({ ...m, steps: m.steps.map((s) => (s.step === step ? { ...s, ...patch } : s)) });

function runStore(d: DiagnosticDeps): RunStore {
  return {
    getInput: async (runId) => (await d.runs.get(runKeys(runId as never).input))?.value ?? null,
    getStep: async (runId, step) => (await d.runs.get(runKeys(runId as never).step(step)))?.value ?? null,
  };
}

/**
 * Claims the next attempt for a step (D-35). Returns its number (1..3) or null when all 3 are used. `key` is the
 * attempts key: runKeys().attempts(step), or attemptsStep1Assessment for step 1's second call (D-49).
 */
async function claimAttempt(d: DiagnosticDeps, runId: string, step: StepNumber, key: string): Promise<number | null> {
  const at = d.now().toISOString();
  const r = await casUpdate<StepAttempts>(d.attempts, key, (cur) => {
    const used = cur?.used ?? 0;
    if (used >= MAX_ATTEMPTS_PER_STEP) return undefined;
    return { schemaVersion: 'attempts/1', runId: runId as never, step, used: used + 1,
      claims: [...(cur?.claims ?? []), { n: used + 1, at, outcome: 'pending' }] };
  });
  if (r.ok) return r.value.used;
  if (r.reason === 'aborted') return null;
  throw new HttpError(503, 'upstream_unavailable', 'Please try again.', { retryable: true, retryAfterSeconds: 2 });
}

async function recordAttemptOutcome(d: DiagnosticDeps, key: string, n: number,
  outcome: StepAttempts['claims'][number]['outcome']): Promise<void> {
  await casUpdate<StepAttempts>(d.attempts, key, (cur) =>
    cur ? { ...cur, claims: cur.claims.map((c) => (c.n === n ? { ...c, outcome } : c)) } : undefined).catch(() => {});
}

function priceFor(d: DiagnosticDeps, model: string): ModelPrice {
  const p = d.pricing.models[model];
  if (!p) throw new HttpError(500, 'internal', 'Model pricing is missing.');
  return p;
}

// ---------------------------------------------------------------------------------------------
// POST /api/diagnostic/start
// ---------------------------------------------------------------------------------------------

export async function handleStart(req: Request, d: DiagnosticDeps): Promise<Response> {
  try {
    const bad = allowMethods(req, 'POST') ?? checkOrigin(req, d.env);
    if (bad) return bad;
    const body = await readJson(req, DiagnosticStartRequest);
    const user = await d.authenticate(req);
    const now = d.now();

    const caps = readDiagCaps(d.env);
    if (!caps) return error(503, 'bad_config', 'Live diagnostics are not available right now.');
    const blockedAtStart = await diagSpendBlocked(d.spend, caps, now);
    if (blockedAtStart) return spendRefusal(blockedAtStart, now, false);

    const runId = newRunId(now);
    const claim = await d.ledger.claim(user.userId, runId);
    if (!claim.allowed) {
      if (claim.reason === 'user_daily_limit' || claim.reason === 'global_daily_limit') {
        const message = claim.reason === 'user_daily_limit'
          ? 'You have used today\'s live diagnostics. They reset at midnight Eastern.'
          : 'Today\'s live diagnostics are all in use. They reset at midnight Eastern.';
        return error(429, 'quota_exceeded', message, {
          reason: claim.reason === 'user_daily_limit' ? 'user_daily' : 'global_daily',
          ...(claim.resetsAt ? { resetsAt: claim.resetsAt } : {}) });
      }
      return error(503, 'ledger_unavailable', 'Live diagnostics are not available right now. Please try again later.');
    }

    const keys = runKeys(runId as never);
    const input: DiagnosticInputRecord = {
      schemaVersion: 'run-input/1', runId: runId as never, industry: body.industry, headcount: body.headcount,
      metroAreaCode: body.metroAreaCode, description: body.description, receivedAt: now.toISOString(),
    };
    const meta: RunMeta = RunMeta.parse({
      schemaVersion: 'run-meta/1', runId, ownerId: user.userId, createdAt: now.toISOString(), updatedAt: now.toISOString(),
      status: 'running', metroAreaCode: body.metroAreaCode, steps: initialProgress(), models: [], refunded: false,
    });
    try {
      const a = await d.runs.set(keys.input, input, { onlyIfNew: true });
      const b = await d.runs.set(keys.meta, meta, { onlyIfNew: true });
      if (!a.modified || !b.modified) throw new Error('run id collision');
    } catch {
      await d.ledger.refund(runId);
      return error(503, 'upstream_unavailable', 'We could not start the run. It was not counted. Please try again.', { retryable: true, retryAfterSeconds: 2 });
    }
    logEvent({ event: 'diag_start', runId });
    return json(201, {
      runId, progress: meta.steps,
      quota: { usedToday: claim.userRuns ?? 0, dailyLimit: claim.limits?.user ?? 0, resetsAt: claim.resetsAt ?? now.toISOString() },
    });
  } catch (e) {
    return errorResponse(e);
  }
}

// ---------------------------------------------------------------------------------------------
// POST /api/diagnostic/step
// ---------------------------------------------------------------------------------------------

function stepResponse(meta: RunMeta, step: StepNumber, cached: boolean, status: 'done' | 'stopped' | 'continue'): Response {
  const p = meta.steps.find((s) => s.step === step);
  return json(200, { runId: meta.runId, step, status, cached, progress: meta.steps,
    reportReady: meta.status === 'complete', counts: p?.counts ?? {} });
}

async function failRun(d: DiagnosticDeps, runId: string, step: StepNumber, code: string, refund: boolean): Promise<RunMeta> {
  const now = d.now().toISOString();
  const refunded = refund ? await d.ledger.refund(runId) : false;
  await d.ledger.finish(runId, 'failed');
  return updateMeta(d, runId, (m) => ({ ...setStep(m, step, { status: code === 'refused' ? 'refused' : refund ? 'failed' : 'stopped', finishedAt: now, errorCode: code }),
    status: refund ? 'failed' : 'stopped', refunded: m.refunded || refunded }));
}

/** After step 5: economics (economics.ts) + report (crew/assemble.ts), stored write-once. */
async function ensureReport(d: DiagnosticDeps, runId: string, crew: CrewRuntime): Promise<void> {
  const keys = runKeys(runId as never);
  if (await d.runs.get(keys.report)) return;
  const steps = {} as AssembledSteps;
  for (const n of STEPS) {
    const rec = (await d.runs.get<StoredStepBlob>(keys.step(n)))?.value;
    if (!rec) throw new Error(`step ${n} missing`);
    (steps as unknown as Record<number, unknown>)[n] = { output: rec.output, codeNotes: rec.codeNotes, annotations: rec.annotations };
  }
  const input = RunInput.parse((await d.runs.get(keys.input))?.value);
  const areaCode = reportAreaCode(steps, input);
  const economicsInputs = buildEconomicsInputs(steps, areaCode, crew.data.catalog);
  const economics = buildLiveReportEconomics(economicsInputs, d.wages, d.pricing as never);
  const report = assembleReport({
    kind: 'live', runId, generatedAt: d.now().toISOString(), hypothetical: false, input, steps, economics,
    catalog: crew.data.catalog, occupations: crew.data.occupations, connectorsVersion: d.connectorsVersion,
  });
  await d.runs.set(keys.report, report, { onlyIfNew: true });
}

export async function handleStep(req: Request, d: DiagnosticDeps): Promise<Response> {
  try {
    const bad = allowMethods(req, 'POST') ?? checkOrigin(req, d.env);
    if (bad) return bad;
    const startedAt = d.now().getTime(); // the invocation's own clock: Netlify ends it at 30 s (D-49)
    const { runId, step } = await readJson(req, DiagnosticStepRequest);
    const user = await d.authenticate(req);
    let meta = await ownedMeta(d, runId, user.userId);
    const keys = runKeys(runId);

    // Idempotent replay: a stored step never calls Claude again.
    const stored = await d.runs.get<StoredStepBlob>(keys.step(step));
    if (stored) {
      if (step === 5 && meta.status === 'running') { // step stored, report not yet (a crash in between)
        await ensureReport(d, runId, d.crew());
        await d.ledger.finish(runId, 'succeeded');
        meta = await updateMeta(d, runId, (m) => ({ ...m, status: 'complete' }));
      }
      const lastDone = Math.max(0, ...meta.steps.filter((s) => s.status === 'done').map((s) => s.step));
      return stepResponse(meta, step, true, meta.status === 'stopped' && step === lastDone ? 'stopped' : 'done');
    }
    if (meta.status !== 'running') return error(409, 'run_ended', 'This run has ended. Start a new diagnostic or open your report.');
    for (const s of STEPS.filter((x) => x < step)) {
      if (!(await d.runs.get(keys.step(s)))) return error(409, 'prior_step_missing', `Step ${s} has not finished yet.`);
    }

    // Step 1 runs as two calls, one invocation each (D-49): the task list first, then flags, scores and questions.
    // Step 4 too (D-51): the approval gates first, then risks and first pilot steps.
    const phase: 'inventory' | 'assessment' | 'gates' | 'plan' | null =
      step === 1 ? ((await d.runs.get(keys.step1Inventory)) ? 'assessment' : 'inventory')
      : step === 4 ? ((await d.runs.get(keys.step4Gates)) ? 'plan' : 'gates')
      : null;
    const attemptsKey = phase === 'assessment' ? keys.attemptsStep1Assessment
      : phase === 'plan' ? keys.attemptsStep4Plan
      : keys.attempts(step);

    const caps = readDiagCaps(d.env);
    if (!caps) return error(503, 'bad_config', 'Live diagnostics are not available right now.');
    const now = d.now();
    // A spend cap reached mid-run is our capacity limit, not the user's input: the run ends and its claim is
    // refunded, the same path as step_failed (D-27 clarification, orchestrator call 2026-12-12, owner to confirm).
    const capStop = async (reason: 'spend_daily' | 'spend_monthly', attempt: number | null): Promise<Response> => {
      if (attempt !== null) await recordAttemptOutcome(d, attemptsKey, attempt, 'fatal');
      await failRun(d, runId, step, `spend_cap_reached:${reason}`, true);
      logEvent({ event: 'diag_step_spend_cap', runId, step, reason });
      return spendRefusal(reason, now, true);
    };
    const blocked = await diagSpendBlocked(d.spend, caps, now);
    if (blocked) return capStop(blocked, null);

    // D-35: claim the attempt BEFORE any Claude call. A 4th claim is refused without a call.
    const n = await claimAttempt(d, runId, step, attemptsKey);
    if (n === null) return error(409, 'attempts_exhausted', 'This step has used all its tries.');

    const pin = pinFor(step);
    const price = priceFor(d, pin.model);
    const maxTokens = phase === 'assessment' ? pin.assessmentMaxTokens ?? pin.maxTokens
      : phase === 'plan' ? pin.planMaxTokens ?? pin.maxTokens
      : pin.maxTokens;
    const reservation = await reserveDiagSpend(d.spend, caps, worstCaseUsd(price, maxTokens), now);
    if (!reservation.ok) {
      if (reservation.reason === 'ledger_busy') {
        await recordAttemptOutcome(d, attemptsKey, n, 'fatal');
        return error(503, 'upstream_unavailable', 'Please try again.', { retryable: true, retryAfterSeconds: 2 });
      }
      return capStop(reservation.reason === 'day' ? 'spend_daily' : 'spend_monthly', n);
    }

    meta = await updateMeta(d, runId, (m) => setStep(m, step, { status: 'running', attempts: n, startedAt: m.steps[step - 1]?.startedAt ?? now.toISOString(), errorCode: null }));

    let crew: CrewRuntime;
    try {
      crew = d.crew();
    } catch (e) {
      await settleDiagSpend(d.spend, reservation, 0, d.now(), false);
      await recordAttemptOutcome(d, attemptsKey, n, 'fatal');
      await failRun(d, runId, step, 'config', true);
      logEvent({ event: 'diag_step_config_error', runId, step, name: e instanceof Error ? e.name : 'unknown' });
      return error(500, 'internal', 'Live diagnostics are misconfigured. Your run was not counted.');
    }

    let result: StepResult;
    // The call's deadline: 24 s (D-49), shortened so the whole invocation, Blobs work included, ends by 27 s. A call
    // that runs out fails as our own STEP_TIMEOUT (logged, retried) instead of being killed by Netlify at 30 s.
    const left = STEP_FUNCTION_BUDGET_MS - (d.now().getTime() - startedAt);
    const timeoutMs = Math.min(crew.timeoutMs ?? pin.hardTimeoutMs, Math.max(5_000, left));
    try {
      const deps: CrewDeps = { client: crew.client, prompts: crew.prompts, data: crew.data, store: runStore(d), timeoutMs };
      if (phase === 'inventory') {
        const a = await runStep1Inventory(runId, deps);
        if (a.kind === 'inventory') {
          await settleDiagSpend(d.spend, reservation, usageCostUsd(price, a.usage), d.now(), true);
          await recordAttemptOutcome(d, attemptsKey, n, 'ok');
          await d.runs.set(keys.step1Inventory, a.record, { onlyIfNew: true }); // a lost race keeps the first list
          meta = await updateMeta(d, runId, (m) => ({ ...setStep(m, step, { errorCode: null }),
            models: [...m.models, { step, model: a.model }].slice(-15) }));
          logEvent({ event: 'diag_step_part_done', runId, step, part: 'inventory', attempt: n, model: a.model, ms: a.elapsedMs,
            outputTokens: a.usage.output_tokens ?? null });
          return stepResponse(meta, step, false, 'continue');
        }
        result = a.result;
      } else if (phase === 'assessment') {
        result = await runStep1Assessment(runId, (await d.runs.get(keys.step1Inventory))?.value ?? null, deps);
      } else if (phase === 'gates') {
        const a = await runStep4Gates(runId, deps);
        await settleDiagSpend(d.spend, reservation, usageCostUsd(price, a.usage), d.now(), true);
        await recordAttemptOutcome(d, attemptsKey, n, 'ok');
        await d.runs.set(keys.step4Gates, a.record, { onlyIfNew: true }); // a lost race keeps the first gates
        meta = await updateMeta(d, runId, (m) => ({ ...setStep(m, step, { errorCode: null }),
          models: [...m.models, { step, model: a.model }].slice(-15) }));
        logEvent({ event: 'diag_step_part_done', runId, step, part: 'gates', attempt: n, model: a.model, ms: a.elapsedMs,
          outputTokens: a.usage.output_tokens ?? null });
        return stepResponse(meta, step, false, 'continue');
      } else if (phase === 'plan') {
        result = await runStep4Plan(runId, (await d.runs.get(keys.step4Gates))?.value ?? null, deps);
      } else {
        result = await runStep(runId, step as CrewStepNumber, deps);
      }
    } catch (e) {
      const err = e instanceof CrewStepError ? e : null;
      // Every call counts (D-27): actual usage if a response came back; the whole reservation on a timeout.
      // Rook W3-10: when we can't tell whether the call was billed (a timeout, a network error with no HTTP status,
      // or an exception that isn't a CrewStepError, e.g. thrown after the response arrived), keep the whole
      // reservation. Only a known API error status (the request was rejected, not billed) or a pre-call failure
      // settles at 0.
      const precall = err !== null && (err.code === 'prior_step_missing' || err.code === 'input_invalid');
      const knownApiReject = err?.code === 'api_error' && typeof err.details.status === 'number';
      const actual = err?.details.usage ? usageCostUsd(price, err.details.usage)
        : precall || knownApiReject ? 0 : reservation.usd;
      await settleDiagSpend(d.spend, reservation, actual, d.now(), err !== null && err.code !== 'prior_step_missing' && err.code !== 'input_invalid');
      // Why the step was rejected, for the function log: code, a safe reason (zod paths and limits, guard paths and
      // kinds, rule messages from IDs), token counts and timing. Never the model's output, the description or a secret.
      logEvent({
        event: 'diag_step_error', runId, step, ...(phase ? { part: phase } : {}), attempt: n,
        reasonCode: err ? err.reasonCode() : 'UNKNOWN', code: err?.code ?? 'unknown', cause: err?.failureCause ?? 'ours', timeoutMs,
        reason: err ? err.reason() : safeLogText(e instanceof Error ? e.name : 'unknown error', 80),
        outputTokens: err?.details.usage?.output_tokens ?? null, inputTokens: err?.details.usage?.input_tokens ?? null,
        ms: err?.details.elapsedMs ?? null, model: err?.details.model ?? null,
        ...(err?.code === 'max_tokens' ? { maxTokens: err.details.maxTokens ?? maxTokens, stopReason: err.details.stopReason ?? 'max_tokens' } : {}),
      });
      const decision = decideRetry(e, n);
      // Why, for the browser: our own deadline (step_timeout) or an answer cut off at max_tokens (output_truncated, D-51).
      // A cut-off answer is never reported as upstream_unavailable: the API answered, our size budget was wrong.
      const truncated = err?.code === 'max_tokens';
      const why = err?.code === 'timeout' ? { reason: 'step_timeout' } : truncated ? { reason: 'output_truncated' } : {};
      if (decision.retry) {
        await recordAttemptOutcome(d, attemptsKey, n, 'retryable_error');
        await updateMeta(d, runId, (m) => setStep(m, step, { errorCode: err?.code ?? 'error' }));
        if (truncated) return error(503, 'output_truncated', 'That step\'s answer was cut off. Trying again.', { retryable: true, retryAfterSeconds: n === 1 ? 2 : 5, ...why });
        return error(503, 'upstream_unavailable', 'That step did not finish. Trying again.', { retryable: true, retryAfterSeconds: n === 1 ? 2 : 5, ...why });
      }
      if (err?.code === 'refusal') {
        await recordAttemptOutcome(d, attemptsKey, n, 'refused');
        await failRun(d, runId, step, 'refused', false);
        return error(422, 'refused', 'We could not analyse this description. Try rephrasing it.');
      }
      if (err?.failureCause === 'input') {
        await recordAttemptOutcome(d, attemptsKey, n, 'fatal');
        await failRun(d, runId, step, 'input_stopped', false);
        return error(422, 'input_stopped', 'This description could not be analysed. Please describe a small business and who does what.');
      }
      await recordAttemptOutcome(d, attemptsKey, n, 'fatal');
      await failRun(d, runId, step, 'step_failed', true); // our side: refund the user's run (D-27)
      return error(502, 'step_failed', 'This step could not finish after several tries. Your run was not counted against your daily limit.', why);
    }

    await settleDiagSpend(d.spend, reservation, usageCostUsd(price, result.usage), d.now(), true);
    await recordAttemptOutcome(d, attemptsKey, n, 'ok');
    const blob: StoredStepBlob = { output: result.output, codeNotes: result.codeNotes, annotations: result.annotations as Record<string, unknown>,
      counts: result.counts as Record<string, number>, model: result.model, finishedAt: d.now().toISOString() };
    await d.runs.set(keys.step(step), blob, { onlyIfNew: true }); // a lost race keeps the first output
    const counts = (((await d.runs.get<StoredStepBlob>(keys.step(step)))?.value) ?? blob).counts;

    meta = await updateMeta(d, runId, (m) => ({
      ...setStep(m, step, { status: 'done', finishedAt: d.now().toISOString(), counts, errorCode: null }),
      models: [...m.models, { step, model: result.model }].slice(-15),
    }));

    if (result.stopRun) {
      await d.ledger.finish(runId, 'failed'); // stopped by the input: counted, not refunded (D-27)
      meta = await updateMeta(d, runId, (m) => ({ ...m, status: 'stopped' }));
      return stepResponse(meta, step, false, 'stopped');
    }
    if (step === 5) {
      try {
        await ensureReport(d, runId, crew);
      } catch (e) {
        logEvent({ event: 'diag_report_error', runId, name: e instanceof Error ? e.name : 'unknown' });
        await failRun(d, runId, step, 'report_failed', true);
        return error(500, 'internal', 'We could not assemble the report. Your run was not counted against your daily limit.');
      }
      await d.ledger.finish(runId, 'succeeded');
      meta = await updateMeta(d, runId, (m) => ({ ...m, status: 'complete' }));
    }
    logEvent({ event: 'diag_step_done', runId, step, ...(phase ? { part: phase } : {}), attempt: n, model: result.model, ms: result.elapsedMs,
      outputTokens: result.usage.output_tokens ?? null });
    return stepResponse(meta, step, false, 'done');
  } catch (e) {
    return errorResponse(e);
  }
}

// ---------------------------------------------------------------------------------------------
// GET /api/diagnostic/report?id=
// ---------------------------------------------------------------------------------------------

export async function handleReport(req: Request, d: DiagnosticDeps): Promise<Response> {
  try {
    const bad = allowMethods(req, 'GET');
    if (bad) return bad;
    const { id } = readQuery(req, DiagnosticReportQuery);
    const user = await d.authenticate(req);
    const meta = await ownedMeta(d, id, user.userId);
    const raw = (await d.runs.get(runKeys(id).report))?.value ?? null;
    let report = null;
    if (raw !== null) {
      const p = Report.safeParse(raw); // validate on read
      if (!p.success) throw new HttpError(500, 'internal', 'The report record is damaged.');
      report = p.data;
    }
    return json(200, { runId: meta.runId, status: meta.status, progress: meta.steps, report });
  } catch (e) {
    return errorResponse(e);
  }
}
