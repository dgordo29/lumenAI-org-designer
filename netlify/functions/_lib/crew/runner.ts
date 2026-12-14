// runStep(runId, step): one crew step = one Claude call (D-08, D-09, D-21).
//
// Order: load the run input and earlier step outputs from the store (never from the client; each
// is re-validated on read) → build prompts → one messages.create with structured output →
// stop_reason checks → JSON parse → zod (bounds, D-23) → output guard (money, URLs, HTML, keys,
// canary, D-16 wording) → cross-step rules (./rules.ts) → typed result.
//
// What this module does NOT do (the /api/diagnostic/step handler does, D-35): auth and ownership,
// claiming the attempt in Blobs before the call, spend caps, writing the result, refunds. It
// never retries: each retry is a new /step request. decideRetry() tells the handler whether one is
// allowed. Errors carry `usage` when a response came back, because every call counts toward the
// spend caps (D-27, D-42).
import Anthropic from '@anthropic-ai/sdk';
import { randomBytes } from 'node:crypto';
import { assertModelAllowed, CrewConfigError, MAX_RETRIES_PER_STEP, pinFor } from './config.ts';
import type { MessagesClient } from './client.ts';
import { scanOutput, type GuardIssue } from './guard.ts';
import { buildSystemPrompt, buildUserContent, type PriorOutputs, type SpecPrompts, type StaticData } from './prompts.ts';
import {
  CrewRuleError, processStep1, processStep2, processStep3, processStep4, processStep5, shouldStopAfterStep1, stepCounts,
  type Annotations, type Processed, type StepCounts,
} from './rules.ts';
import { RunInput, STEP_SCHEMAS, StoredStep, wireSchemaFor, type StepNumber, type StepOutputs } from './schemas.ts';

export { createCrewClient, type MessagesClient } from './client.ts';

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

export type CrewErrorCode =
  | 'timeout' | 'api_error' | 'refusal' | 'max_tokens' | 'unexpected_stop' | 'invalid_json'
  | 'schema_violation' | 'rule_violation' | 'unsafe_output' | 'prompt_leak'
  | 'prior_step_missing' | 'input_invalid' | 'config';

/** Who caused a failure, for D-27 refunds: only `ours` is refunded to the user. */
export type FailureCause = 'ours' | 'input' | 'refusal';

export interface CrewErrorDetails {
  status?: number;
  apiErrorType?: string;
  refusalCategory?: string | null;
  issues?: string[];
  guardIssues?: GuardIssue[];
  usage?: Anthropic.Usage;
  model?: string;
  requestId?: string | null;
  elapsedMs?: number;
}

const RETRYABLE: ReadonlySet<CrewErrorCode> = new Set(['timeout', 'max_tokens', 'invalid_json', 'schema_violation', 'rule_violation', 'unsafe_output']);
const RETRY_STATUSES: ReadonlySet<number> = new Set([408, 429, 500, 502, 503, 504, 529]);

export class CrewStepError extends Error {
  override name = 'CrewStepError';
  readonly code: CrewErrorCode;
  readonly details: CrewErrorDetails;
  readonly retryable: boolean;
  readonly failureCause: FailureCause;
  constructor(code: CrewErrorCode, message: string, details: CrewErrorDetails = {}) {
    super(message);
    this.code = code;
    this.details = details;
    this.retryable = code === 'api_error'
      ? details.status === undefined || RETRY_STATUSES.has(details.status) // undefined = network error
      : RETRYABLE.has(code);
    this.failureCause = code === 'refusal' ? 'refusal' : code === 'prompt_leak' || code === 'input_invalid' ? 'input' : 'ours';
  }
  /**
   * One short line saying why the step was rejected, safe for the function log: error code facts, zod paths and
   * limits, guard paths and kinds, rule messages built from IDs. Never the model's text, the description or a key.
   */
  reason(): string {
    const d = this.details;
    const parts: string[] = [];
    if (d.issues?.length) parts.push(...d.issues.slice(0, 6));
    if (d.guardIssues?.length) parts.push(...d.guardIssues.slice(0, 6).map((g) => `${g.path}: ${g.kind}`));
    const more = (d.issues?.length ?? 0) + (d.guardIssues?.length ?? 0) - parts.length;
    if (more > 0) parts.push(`+${more} more`);
    if (!parts.length) parts.push(this.message);
    if (d.status !== undefined) parts.push(`status ${d.status}${d.apiErrorType ? ` ${d.apiErrorType}` : ''}`);
    if (d.refusalCategory) parts.push(`refusal category ${d.refusalCategory}`);
    return safeLogText(parts.join('; '));
  }
  /** Safe for logs and API responses: no model text, no description (doc 04 §5). */
  toLog() {
    const { usage, model, requestId, elapsedMs, status, apiErrorType, refusalCategory } = this.details;
    return { code: this.code, retryable: this.retryable, cause: this.failureCause, status, apiErrorType, refusalCategory, model, requestId, elapsedMs, usage,
      issueCount: (this.details.issues?.length ?? 0) + (this.details.guardIssues?.length ?? 0) };
  }
}

/** Keep a log reason short and plain: printable ASCII only, capped (a zod key name is model text, so cap it). */
export function safeLogText(text: string, max = 600): string {
  const clean = text.replace(/[^\x20-\x7e]/g, '?').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 3)}...` : clean;
}

/**
 * Retry policy (D-21, D-27, D-35). `attemptsSoFar` counts attempts already made for this step,
 * including the one that just failed. Refusals are never retried.
 */
export function decideRetry(err: unknown, attemptsSoFar: number): { retry: boolean; reason: string } {
  if (!(err instanceof CrewStepError)) return { retry: false, reason: 'not_retryable' };
  if (err.code === 'refusal') return { retry: false, reason: 'refusal_not_retried' };
  if (!err.retryable) return { retry: false, reason: 'not_retryable' };
  if (attemptsSoFar > MAX_RETRIES_PER_STEP) return { retry: false, reason: 'retries_exhausted' };
  return { retry: true, reason: err.code };
}

// ---------------------------------------------------------------------------------------------
// Store interface (implemented over Netlify Blobs by the step handler)
// ---------------------------------------------------------------------------------------------

export interface RunStore {
  /** The validated input written by /api/diagnostic/start. */
  getInput(runId: string): Promise<unknown | null>;
  /** The stored record of a finished step ({ output, codeNotes, annotations }), or null. */
  getStep(runId: string, step: StepNumber): Promise<unknown | null>;
}

export interface StoredStepRecord<N extends StepNumber = StepNumber> {
  output: StepOutputs[N];
  codeNotes: string[];
  annotations: Annotations;
}

async function loadPrior(store: RunStore, runId: string, upTo: StepNumber): Promise<PriorOutputs> {
  const prior: PriorOutputs = {};
  for (let s = 1 as StepNumber; s < upTo; s = (s + 1) as StepNumber) {
    const raw = await store.getStep(runId, s);
    if (raw === null || raw === undefined) throw new CrewStepError('prior_step_missing', `step ${s} has no stored output`);
    const rec = StoredStep.safeParse(raw);
    const parsed = rec.success ? STEP_SCHEMAS[s].safeParse(rec.data.output) : undefined;
    if (!parsed?.success) throw new CrewStepError('prior_step_missing', `stored output of step ${s} failed validation`);
    (prior as Record<number, unknown>)[s] = parsed.data;
  }
  return prior;
}

// ---------------------------------------------------------------------------------------------
// runStep
// ---------------------------------------------------------------------------------------------

export interface CrewDeps {
  client: MessagesClient;
  store: RunStore;
  prompts: SpecPrompts;
  data: StaticData;
  /** Per-call canary; defaults to a random marker. */
  makeCanary?: () => string;
  /** Hard deadline per attempt; defaults to the pin (45 s). Tests shorten it. */
  timeoutMs?: number;
  now?: () => number;
}

export interface StepResult<N extends StepNumber = StepNumber> extends StoredStepRecord<N> {
  step: N;
  /** True after step 1 when the input is not a business (crew/01): later steps must not run. */
  stopRun: boolean;
  model: string;
  usage: Anthropic.Usage;
  requestId: string | null;
  elapsedMs: number;
  stopReason: string;
  /** Counts for the live view's hand-off line (copy.json run.steps[n].handoff). */
  counts: StepCounts;
}

export async function runStep<N extends StepNumber>(runId: string, step: N, deps: CrewDeps): Promise<StepResult<N>> {
  const pin = pinFor(step);
  assertModelAllowed(pin.model, deps.data.pricingModels);

  const inputParsed = RunInput.safeParse(await deps.store.getInput(runId));
  if (!inputParsed.success) throw new CrewStepError('input_invalid', 'run input missing or invalid');
  const input = inputParsed.data;
  const prior = await loadPrior(deps.store, runId, step);

  const canary = (deps.makeCanary ?? (() => `LMN-${randomBytes(6).toString('hex')}`))();
  const system = buildSystemPrompt(step, deps.prompts[step], canary);
  const userContent = buildUserContent(step, input, prior, deps.data);

  const body: Anthropic.MessageCreateParamsNonStreaming = {
    model: pin.model,
    max_tokens: pin.maxTokens,
    system,
    messages: [{ role: 'user', content: userContent }],
    output_config: {
      effort: pin.effort,
      format: { type: 'json_schema', schema: wireSchemaFor(step) as Record<string, unknown> },
    },
    ...(pin.thinking === 'adaptive' ? { thinking: { type: 'adaptive' as const } } : {}),
  };

  const timeoutMs = deps.timeoutMs ?? pin.hardTimeoutMs;
  const now = deps.now ?? Date.now;
  const started = now();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new CrewStepError('timeout', `step ${step} exceeded ${timeoutMs} ms`)); }, timeoutMs);
  });

  let res: Anthropic.Message;
  try {
    res = await Promise.race([
      deps.client.messages.create(body, { timeout: timeoutMs, maxRetries: 0, signal: controller.signal }),
      deadline,
    ]);
  } catch (e) {
    throw toCrewError(e, step, timeoutMs, controller.signal.aborted);
  } finally {
    clearTimeout(timer);
  }

  const meta: CrewErrorDetails = {
    usage: res.usage, model: res.model, elapsedMs: now() - started,
    requestId: (res as { _request_id?: string | null })._request_id ?? null,
  };

  switch (res.stop_reason) {
    case 'end_turn': break;
    case 'refusal':
      throw new CrewStepError('refusal', 'The model declined this request', { ...meta, refusalCategory: res.stop_details?.category ?? null });
    case 'max_tokens':
    case 'model_context_window_exceeded':
      throw new CrewStepError('max_tokens', `output truncated (${res.stop_reason}) at ${res.usage?.output_tokens ?? '?'} of ${pin.maxTokens} output tokens`, meta);
    default:
      throw new CrewStepError('unexpected_stop', `unexpected stop_reason ${String(res.stop_reason)}`, meta);
  }

  const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('');
  if (text.includes(canary)) throw new CrewStepError('prompt_leak', 'output contained the prompt canary', meta);
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new CrewStepError('invalid_json', 'response text was not valid JSON', meta); }

  const repaired = step === 1 ? repairStep1Bounds(normalizeEnums(json)) : { value: normalizeEnums(json), notes: [] as string[] };
  const parsed = STEP_SCHEMAS[step].safeParse(repaired.value);
  if (!parsed.success) {
    throw new CrewStepError('schema_violation', 'output failed schema validation', { ...meta, issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) });
  }
  const guardIssues = scanOutput(parsed.data, { canary });
  if (guardIssues.some((i) => i.kind === 'canary')) throw new CrewStepError('prompt_leak', 'output contained the prompt canary', { ...meta, guardIssues });
  if (guardIssues.length) throw new CrewStepError('unsafe_output', 'output failed the content guard', { ...meta, guardIssues });

  let processed: Processed<StepOutputs[N]>;
  try {
    processed = applyRules(step, parsed.data as StepOutputs[N], input, prior, deps.data);
    if (repaired.notes.length) processed = { ...processed, codeNotes: [...repaired.notes, ...processed.codeNotes] };
  } catch (e) {
    if (e instanceof CrewRuleError) throw new CrewStepError('rule_violation', e.message, { ...meta, issues: e.issues });
    throw e;
  }

  return {
    step,
    output: processed.output,
    codeNotes: processed.codeNotes,
    annotations: processed.annotations,
    stopRun: step === 1 && shouldStopAfterStep1(processed.output as StepOutputs[1]),
    model: res.model,
    usage: res.usage,
    requestId: meta.requestId ?? null,
    elapsedMs: meta.elapsedMs ?? 0,
    stopReason: res.stop_reason,
    counts: stepCounts(step, processed.output),
  };
}

function applyRules<N extends StepNumber>(step: N, out: StepOutputs[N], input: RunInput, prior: PriorOutputs, data: StaticData): Processed<StepOutputs[N]> {
  const p = prior as Required<PriorOutputs>;
  switch (step) {
    case 1: return processStep1(out as StepOutputs[1], { input, placeHints: data.placeHints }) as Processed<StepOutputs[N]>;
    case 2: return processStep2(out as StepOutputs[2], { step1: p[1], occupations: data.occupations }) as Processed<StepOutputs[N]>;
    case 3: return processStep3(out as StepOutputs[3], { step2: p[2], catalog: data.catalog }) as Processed<StepOutputs[N]>;
    case 4: return processStep4(out as StepOutputs[4], { step1: p[1], step2: p[2], step3: p[3], catalog: data.catalog, defaultReviewMinutes: data.defaultReviewMinutes }) as Processed<StepOutputs[N]>;
    case 5: return processStep5(out as StepOutputs[5], { step1: p[1], step2: p[2] }) as Processed<StepOutputs[N]>;
    default: throw new CrewConfigError(`unknown step ${String(step)}`);
  }
}

/** Step 1 limits from crew/01 that are size or range limits, not safety rules (D-23 strips them from the wire schema). */
export const STEP1_LIMITS = { minutesMax: 480, occurrencesMax: 20_000, gapsMax: 6, assumptionsMax: 15 } as const;

/**
 * Bring step 1's numbers and list lengths inside the zod limits instead of failing the whole step, because a retry
 * repeats the same estimate (a brokerage's "coordinate one deal to closing" really is more than 8 hours). Each change
 * is recorded as a code note shown with the report. Safety rules (money, URLs, HTML, secrets, the canary, banned
 * wording) are never repaired: the output guard still rejects them. Too many processes or tasks still fail (zod).
 */
export function repairStep1Bounds(value: unknown): { value: unknown; notes: string[] } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { value, notes: [] };
  const out = structuredClone(value) as Record<string, unknown>;
  const notes: string[] = [];
  let longTasks = 0, shortTasks = 0, busyTasks = 0, scores = 0;
  const processes = Array.isArray(out.processes) ? out.processes : [];
  for (const p of processes) {
    const tasks = p && typeof p === 'object' && Array.isArray((p as { tasks?: unknown }).tasks) ? (p as { tasks: unknown[] }).tasks : [];
    for (const t of tasks) {
      if (!t || typeof t !== 'object') continue;
      const task = t as Record<string, unknown>;
      const m = task.minutesPerOccurrence;
      if (typeof m === 'number' && Number.isFinite(m)) {
        if (m > STEP1_LIMITS.minutesMax) {
          // Same total time a month, in 8-hour blocks: 15 deals x 720 min = 22.5 blocks x 480 min.
          const o = task.occurrencesPerMonth;
          if (typeof o === 'number' && Number.isFinite(o) && o >= 0) task.occurrencesPerMonth = Math.round((o * m / STEP1_LIMITS.minutesMax) * 100) / 100;
          task.minutesPerOccurrence = STEP1_LIMITS.minutesMax;
          longTasks++;
        }
        else if (m <= 0) { task.minutesPerOccurrence = 1; shortTasks++; }
      }
      const o = task.occurrencesPerMonth;
      if (typeof o === 'number' && Number.isFinite(o)) {
        if (o > STEP1_LIMITS.occurrencesMax) { task.occurrencesPerMonth = STEP1_LIMITS.occurrencesMax; busyTasks++; }
        else if (o < 0) { task.occurrencesPerMonth = 0; busyTasks++; }
      }
      const r = task.readiness;
      if (r && typeof r === 'object') {
        for (const [k, v] of Object.entries(r as Record<string, unknown>)) {
          if (typeof v !== 'number' || !Number.isFinite(v)) continue;
          const fixed = Math.min(5, Math.max(1, Math.round(v)));
          if (fixed !== v) { (r as Record<string, unknown>)[k] = fixed; scores++; }
        }
      }
    }
  }
  if (longTasks) notes.push(`${longTasks} task${longTasks === 1 ? ' takes' : 's take'} more than 8 hours each time; counted in 8-hour blocks (480 minutes each) with the same total hours a month.`);
  if (shortTasks) notes.push(`${shortTasks} task${shortTasks === 1 ? ' had' : 's had'} no time per occurrence; counted as 1 minute.`);
  if (busyTasks) notes.push(`${busyTasks} task volume${busyTasks === 1 ? ' was' : 's were'} outside 0 to 20,000 a month and ${busyTasks === 1 ? 'was' : 'were'} capped.`);
  if (scores) notes.push(`${scores} readiness score${scores === 1 ? ' was' : 's were'} outside the 1 to 5 scale and ${scores === 1 ? 'was' : 'were'} moved onto it.`);
  if (Array.isArray(out.gaps) && out.gaps.length > STEP1_LIMITS.gapsMax) {
    notes.push(`Only the first ${STEP1_LIMITS.gapsMax} of ${out.gaps.length} open questions are shown.`);
    out.gaps = out.gaps.slice(0, STEP1_LIMITS.gapsMax);
  }
  if (Array.isArray(out.assumptions) && out.assumptions.length > STEP1_LIMITS.assumptionsMax) {
    notes.push(`Only the first ${STEP1_LIMITS.assumptionsMax} of ${out.assumptions.length} assumptions are shown.`);
    out.assumptions = out.assumptions.slice(0, STEP1_LIMITS.assumptionsMax);
  }
  return { value: out, notes };
}

/** Enum casing can drift on structured outputs (knowledge: structured-outputs.md); lower-case known enum fields. */
const ENUM_KEYS = new Set(['frequency', 'staffing', 'access', 'gateType', 'hardGate', 'reversibility', 'severity', 'inputFlags']);
export function normalizeEnums(v: unknown, key?: string): unknown {
  if (typeof v === 'string') return key && ENUM_KEYS.has(key) ? v.toLowerCase() : v;
  if (Array.isArray(v)) return v.map((x) => normalizeEnums(x, key));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, normalizeEnums(x, k)]));
  return v;
}

function toCrewError(e: unknown, step: number, timeoutMs: number, aborted: boolean): CrewStepError {
  if (e instanceof CrewStepError) return e;
  if (aborted || e instanceof Anthropic.APIConnectionTimeoutError || e instanceof Anthropic.APIUserAbortError) {
    return new CrewStepError('timeout', `step ${step} exceeded ${timeoutMs} ms`);
  }
  if (e instanceof Anthropic.APIConnectionError) return new CrewStepError('api_error', 'network error');
  if (e instanceof Anthropic.APIError) {
    const type = (e.error as { error?: { type?: string } } | undefined)?.error?.type;
    return new CrewStepError('api_error', `Claude API error ${String(e.status)}`, { status: e.status, apiErrorType: type });
  }
  const status = typeof (e as { status?: unknown })?.status === 'number' ? (e as { status: number }).status : undefined;
  return new CrewStepError('api_error', 'Claude API call failed', { status });
}
