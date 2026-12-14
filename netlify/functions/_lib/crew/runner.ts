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
import { z } from 'zod';
import { assertModelAllowed, CrewConfigError, MAX_RETRIES_PER_STEP, pinFor, thinkingParam } from './config.ts';
import type { MessagesClient } from './client.ts';
import { scanOutput, type GuardIssue } from './guard.ts';
import { buildStep1AssessmentContent, buildStep4PlanContent, buildSystemPrompt, buildUserContent, type PriorOutputs, type SpecPrompts, type StaticData } from './prompts.ts';
import {
  CrewRuleError, processStep1, processStep2, processStep3, processStep4, processStep5, shouldStopAfterStep1, stepCounts,
  type Annotations, type Processed, type StepCounts,
} from './rules.ts';
import {
  RunInput, STEP_SCHEMAS, STEP1_TASKS_MAX, STEP4_LIMITS, Step1Assessment, Step1Inventory, Step4Gates, Step4Plan, StoredStep,
  mergeStep1, mergeStep4, neutralAssessment, wireSchemaFor, wireSchemaForStep1Part, wireSchemaForStep4Part,
  type StepNumber, type StepOutputs,
} from './schemas.ts';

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
  /** For a truncated answer (code max_tokens): the max_tokens sent and the stop_reason that came back. */
  maxTokens?: number;
  stopReason?: string;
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
  /**
   * Upper-case code for the function log: STEP_TIMEOUT for our own deadline, OUTPUT_TRUNCATED when the answer hit
   * max_tokens (D-51; never an upstream outage), else the code (SCHEMA_VIOLATION, ...).
   */
  reasonCode(): string {
    if (this.code === 'timeout') return 'STEP_TIMEOUT';
    if (this.code === 'max_tokens') return 'OUTPUT_TRUNCATED';
    return this.code.toUpperCase();
  }
  /** Safe for logs and API responses: no model text, no description (doc 04 §5). */
  toLog() {
    const { usage, model, requestId, elapsedMs, status, apiErrorType, refusalCategory, maxTokens, stopReason } = this.details;
    return { code: this.code, retryable: this.retryable, cause: this.failureCause, status, apiErrorType, refusalCategory, model, requestId, elapsedMs, usage, maxTokens, stopReason,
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
  /** Hard deadline per call; defaults to the pin (24 s, D-49). The /step handler shrinks it to fit the invocation. */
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
  if (step === 1) {
    // Offline replay, tests and evals run both halves of step 1 here; the /step handler calls them separately,
    // one function invocation each, so neither call has to fit with the other inside Netlify's 30 s limit.
    const a = await runStep1Inventory(runId, deps);
    if (a.kind === 'done') return a.result as StepResult<N>;
    const b = await runStep1Assessment(runId, a.record, deps);
    return { ...b, usage: addUsage(a.usage, b.usage), elapsedMs: a.elapsedMs + b.elapsedMs } as StepResult<N>;
  }
  if (step === 4) {
    // Same for step 4 (D-51): gates first, then risks and pilot steps; the /step handler runs them one invocation each.
    const a = await runStep4Gates(runId, deps);
    const b = await runStep4Plan(runId, a.record, deps);
    return { ...b, usage: addUsage(a.usage, b.usage), elapsedMs: a.elapsedMs + b.elapsedMs } as StepResult<N>;
  }
  const pin = pinFor(step);
  const input = await loadInput(deps, runId);
  const prior = await loadPrior(deps.store, runId, step);
  const canary = newCanary(deps);
  const call = await callClaude(step, {
    maxTokens: pin.maxTokens, schema: wireSchemaFor(step),
    system: buildSystemPrompt(step, deps.prompts[step], canary),
    userContent: buildUserContent(step, input, prior, deps.data),
  }, deps, canary);
  const processed = finalize(step, normalizeEnums(call.json), call.meta, canary, input, prior, deps.data, []);
  return stepResult(step, processed, call);
}

// ---------------------------------------------------------------------------------------------
// Step 1 in two calls (2026-12-14, D-49)
// ---------------------------------------------------------------------------------------------

/** Part 1 as stored between the two /step invocations (Blobs `runs`, key runKeys().step1Inventory). */
export const Step1InventoryRecord = z.object({
  schemaVersion: z.literal('step1-inventory/1'),
  inventory: z.unknown(),
  notes: z.array(z.string()),
  model: z.string(),
});
export type Step1InventoryRecord = z.infer<typeof Step1InventoryRecord>;

export type Step1InventoryResult =
  | { kind: 'inventory'; record: Step1InventoryRecord; usage: Anthropic.Usage; model: string; elapsedMs: number; requestId: string | null }
  | { kind: 'done'; result: StepResult<1>; usage: Anthropic.Usage; model: string; elapsedMs: number; requestId: string | null };

/**
 * Part 1: business, processes and tasks. Checked on its own by merging it with a placeholder assessment and running
 * the full step 1 checks (repairs, zod, output guard, rules), so a problem in the task list is retried here, where a
 * retry can fix it. A description that is not a business ends step 1 here (no second call).
 */
export async function runStep1Inventory(runId: string, deps: CrewDeps): Promise<Step1InventoryResult> {
  const input = await loadInput(deps, runId);
  const canary = newCanary(deps);
  const pin = pinFor(1);
  const call = await callClaude(1, {
    maxTokens: pin.maxTokens, schema: wireSchemaForStep1Part('inventory'),
    system: buildSystemPrompt(1, deps.prompts[1], canary),
    userContent: buildUserContent(1, input, {}, deps.data),
  }, deps, canary);
  const trimmed = trimInventory(normalizeEnums(call.json));
  const parsed = Step1Inventory.safeParse(trimmed.value);
  if (!parsed.success) {
    throw new CrewStepError('schema_violation', 'task list failed schema validation', { ...call.meta, issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) });
  }
  const trial = finalize(1, mergeStep1(parsed.data, neutralAssessment(parsed.data)).value, call.meta, canary, input, {}, deps.data, trimmed.notes);
  const base = { usage: call.res.usage, model: call.res.model, elapsedMs: call.meta.elapsedMs ?? 0, requestId: call.meta.requestId ?? null };
  if (shouldStopAfterStep1(trial.output as StepOutputs[1])) return { kind: 'done', result: stepResult(1, trial, call), ...base };
  return { kind: 'inventory', record: { schemaVersion: 'step1-inventory/1', inventory: parsed.data, notes: trimmed.notes, model: call.res.model }, ...base };
}

/** Part 2: risk flags and readiness per task, assumptions and open questions; merged with part 1 into Step1Output v2. */
export async function runStep1Assessment(runId: string, recordRaw: unknown, deps: CrewDeps): Promise<StepResult<1>> {
  const rec = Step1InventoryRecord.safeParse(recordRaw);
  const inv = rec.success ? Step1Inventory.safeParse(rec.data.inventory) : undefined;
  if (!rec.success || !inv?.success) throw new CrewStepError('prior_step_missing', 'stored step 1 task list failed validation');
  const input = await loadInput(deps, runId);
  const canary = newCanary(deps);
  const pin = pinFor(1);
  const call = await callClaude(1, {
    maxTokens: pin.assessmentMaxTokens ?? pin.maxTokens, schema: wireSchemaForStep1Part('assessment'),
    system: buildSystemPrompt(1, deps.prompts.assessment1, canary),
    userContent: buildStep1AssessmentContent(input, inv.data),
  }, deps, canary);
  const json = normalizeEnums(call.json);
  const shape = Step1Assessment.safeParse(json);
  if (!shape.success) {
    throw new CrewStepError('schema_violation', 'assessment failed schema validation', { ...call.meta, issues: shape.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) });
  }
  const merged = mergeStep1(inv.data, shape.data);
  if (merged.missingTaskIds.length) {
    throw new CrewStepError('schema_violation', 'assessment skipped tasks', { ...call.meta, issues: [`no assessment for ${merged.missingTaskIds.length} task(s): ${merged.missingTaskIds.slice(0, 10).join(', ')}`] });
  }
  const processed = finalize(1, merged.value, call.meta, canary, input, {}, deps.data, rec.data.notes);
  return stepResult(1, processed, call);
}

/** Keep at most STEP1_TASKS_MAX tasks (in order) instead of failing; drops processes left empty. */
function trimInventory(value: unknown): { value: unknown; notes: string[] } {
  if (!value || typeof value !== 'object' || !Array.isArray((value as { processes?: unknown }).processes)) return { value, notes: [] };
  const out = structuredClone(value) as { processes: Array<{ tasks?: unknown }> };
  let total = 0, kept = 0;
  for (const p of out.processes) {
    if (!p || typeof p !== 'object' || !Array.isArray(p.tasks)) continue;
    total += p.tasks.length;
    const room = Math.max(0, STEP1_TASKS_MAX - kept);
    p.tasks = p.tasks.slice(0, room);
    kept += (p.tasks as unknown[]).length;
  }
  if (total <= STEP1_TASKS_MAX) return { value, notes: [] };
  out.processes = out.processes.filter((p) => !p || typeof p !== 'object' || !Array.isArray(p.tasks) || p.tasks.length > 0);
  return { value: out, notes: [`Only the first ${STEP1_TASKS_MAX} of ${total} tasks are analysed.`] };
}

// ---------------------------------------------------------------------------------------------
// Step 4 in two calls (2026-12-14, D-51)
// ---------------------------------------------------------------------------------------------

/** Part 1 as stored between the two /step invocations (Blobs `runs`, key runKeys().step4Gates). */
export const Step4GatesRecord = z.object({
  schemaVersion: z.literal('step4-gates/1'),
  gates: z.unknown(),
  notes: z.array(z.string()),
  model: z.string(),
});
export type Step4GatesRecord = z.infer<typeof Step4GatesRecord>;

export interface Step4GatesResult { record: Step4GatesRecord; usage: Anthropic.Usage; model: string; elapsedMs: number; requestId: string | null }

/**
 * Part 1: the approval gates. Checked on its own by merging it with an empty plan and running the full step 4 checks
 * (zod, output guard, rules), so a bad gate is retried here, where a retry can fix it.
 */
export async function runStep4Gates(runId: string, deps: CrewDeps): Promise<Step4GatesResult> {
  const input = await loadInput(deps, runId);
  const prior = await loadPrior(deps.store, runId, 4);
  const canary = newCanary(deps);
  const pin = pinFor(4);
  const call = await callClaude(4, {
    maxTokens: pin.maxTokens, schema: wireSchemaForStep4Part('gates'),
    system: buildSystemPrompt(4, deps.prompts[4], canary),
    userContent: buildUserContent(4, input, prior, deps.data),
  }, deps, canary);
  const repaired = repairStep4Gates(normalizeEnums(call.json));
  const parsed = Step4Gates.safeParse(repaired.value);
  if (!parsed.success) {
    throw new CrewStepError('schema_violation', 'gates failed schema validation', { ...call.meta, issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) });
  }
  finalize(4, mergeStep4(parsed.data, { roleRisks: [], pilotSuggestions: [] }), call.meta, canary, input, prior, deps.data, []);
  return {
    record: { schemaVersion: 'step4-gates/1', gates: parsed.data, notes: repaired.notes, model: call.res.model },
    usage: call.res.usage, model: call.res.model, elapsedMs: call.meta.elapsedMs ?? 0, requestId: call.meta.requestId ?? null,
  };
}

/** Part 2: risks and the first pilot step per agent or hybrid role; merged with part 1 into Step4Output v2. */
export async function runStep4Plan(runId: string, recordRaw: unknown, deps: CrewDeps): Promise<StepResult<4>> {
  const rec = Step4GatesRecord.safeParse(recordRaw);
  const gates = rec.success ? Step4Gates.safeParse(rec.data.gates) : undefined;
  if (!rec.success || !gates?.success) throw new CrewStepError('prior_step_missing', 'stored step 4 gates failed validation');
  const input = await loadInput(deps, runId);
  const prior = await loadPrior(deps.store, runId, 4);
  const canary = newCanary(deps);
  const pin = pinFor(4);
  const call = await callClaude(4, {
    maxTokens: pin.planMaxTokens ?? pin.maxTokens, schema: wireSchemaForStep4Part('plan'),
    system: buildSystemPrompt(4, deps.prompts.plan4, canary),
    userContent: buildStep4PlanContent(prior, gates.data.gates),
  }, deps, canary);
  const repaired = repairStep4Plan(normalizeEnums(call.json));
  const shape = Step4Plan.safeParse(repaired.value);
  if (!shape.success) {
    throw new CrewStepError('schema_violation', 'plan failed schema validation', { ...call.meta, issues: shape.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) });
  }
  const processed = finalize(4, mergeStep4(gates.data, shape.data), call.meta, canary, input, prior, deps.data, [...rec.data.notes, ...repaired.notes]);
  return stepResult(4, processed, call);
}

// ---------------------------------------------------------------------------------------------
// Size repairs (D-51): the prompts cap list lengths and field lengths so every answer fits well inside max_tokens
// (STEP4_LIMITS, STEP3_LIMITS, STEP5_LIMITS; tests/crew/output-budget.test.ts sizes them). Code enforces a looser
// ceiling (the *_REPAIR constants) instead of failing the step, so a slightly long sentence is kept whole and only a
// clear overshoot is cut, at a word boundary with an ellipsis. Each change is noted. Safety rules are never repaired.
// ---------------------------------------------------------------------------------------------

/** Keep the first `max` words and end with an ellipsis; true when it cut something. */
export function clipWords(text: string, max: number): { text: string; cut: boolean } {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= max) return { text, cut: false };
  return { text: `${words.slice(0, max).join(' ').replace(/[,;:.]+$/, '')}…`, cut: true };
}

/** Code ceilings for step 4 (the prompt asks for STEP4_LIMITS). */
export const STEP4_REPAIR = { gatesMax: STEP4_LIMITS.modelGatesMax, triggerWords: 30, approverSeesWords: 25, risksPerRole: 3, risksMax: 12, riskWords: 30, mitigationWords: 40 } as const;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function clipField(o: Record<string, unknown>, key: string, max: number): boolean {
  if (typeof o[key] !== 'string') return false;
  const c = clipWords(o[key] as string, max);
  if (c.cut) o[key] = c.text;
  return c.cut;
}

/** Step 4 gates: at most STEP4_LIMITS.modelGatesMax (hard gates first, then escalations, then the rest), short texts. */
export function repairStep4Gates(value: unknown): { value: unknown; notes: string[] } {
  if (!isObj(value) || !Array.isArray(value.gates)) return { value, notes: [] };
  const out = structuredClone(value) as { gates: unknown[] } & Record<string, unknown>;
  const notes: string[] = [];
  const total = out.gates.length;
  if (total > STEP4_REPAIR.gatesMax) {
    const rank = (g: unknown) => !isObj(g) ? 3 : g.hardGate ? 0 : g.gateType === 'exception_escalation' ? 1 : 2;
    const keep = new Set(out.gates.map((g, i) => ({ i, r: rank(g) })).sort((a, b) => a.r - b.r || a.i - b.i)
      
      .slice(0, STEP4_REPAIR.gatesMax).map((x) => x.i));
    out.gates = out.gates.filter((_, i) => keep.has(i));
    notes.push(`Only ${STEP4_REPAIR.gatesMax} of ${total} suggested approval gates are kept (rule-based gates first); any gate a rule requires is added back automatically.`);
  }
  let clipped = 0;
  for (const g of out.gates) {
    if (!isObj(g)) continue;
    if (clipField(g, 'trigger', STEP4_REPAIR.triggerWords)) clipped++;
    if (clipField(g, 'whatApproverSees', STEP4_REPAIR.approverSeesWords)) clipped++;
  }
  if (clipped) notes.push(`${clipped} gate description${clipped === 1 ? ' was' : 's were'} shortened.`);
  return { value: out, notes };
}

/** Step 4 plan: at most STEP4_LIMITS.risksPerRole risks per role and risksMax in all, short texts. */
export function repairStep4Plan(value: unknown): { value: unknown; notes: string[] } {
  if (!isObj(value) || !Array.isArray(value.roleRisks)) return { value, notes: [] };
  const out = structuredClone(value) as { roleRisks: unknown[] } & Record<string, unknown>;
  const notes: string[] = [];
  const total = out.roleRisks.length;
  const perRole = new Map<string, number>();
  out.roleRisks = out.roleRisks.filter((r) => {
    const id = isObj(r) && typeof r.roleId === 'string' ? r.roleId : '';
    const n = (perRole.get(id) ?? 0) + 1;
    perRole.set(id, n);
    return n <= STEP4_REPAIR.risksPerRole;
  }).slice(0, STEP4_REPAIR.risksMax);
  if (out.roleRisks.length < total) notes.push(`Only ${out.roleRisks.length} of ${total} risks are shown (at most ${STEP4_REPAIR.risksPerRole} per role).`);
  let clipped = 0;
  for (const r of out.roleRisks) {
    if (!isObj(r)) continue;
    if (clipField(r, 'risk', STEP4_REPAIR.riskWords)) clipped++;
    if (clipField(r, 'mitigation', STEP4_REPAIR.mitigationWords)) clipped++;
  }
  if (clipped) notes.push(`${clipped} risk description${clipped === 1 ? ' was' : 's were'} shortened.`);
  return { value: out, notes };
}

/** Step 3 caps stated in the prompt (crew/03), and the looser ceilings code enforces. */
export const STEP3_LIMITS = { connectorsPerRole: 3, scopesPerConnector: 3, purposeWords: 10, dataTouchedMax: 3, dataTouchedWords: 5, unmatchedMax: 4, noteWords: 12 } as const;
export const STEP3_REPAIR = { connectorsPerRole: 6, scopesPerConnector: 6, purposeWords: 25, dataTouchedMax: 6, dataTouchedWords: 12, unmatchedMax: 8, noteWords: 30 } as const;

export function repairStep3Size(value: unknown): { value: unknown; notes: string[] } {
  if (!isObj(value) || !Array.isArray(value.roleConnectors)) return { value, notes: [] };
  const out = structuredClone(value) as Record<string, unknown> & { roleConnectors: unknown[] };
  let cut = 0, clipped = 0;
  for (const rc of out.roleConnectors) {
    if (!isObj(rc)) continue;
    if (Array.isArray(rc.connectors)) {
      if (rc.connectors.length > STEP3_REPAIR.connectorsPerRole) { cut += rc.connectors.length - STEP3_REPAIR.connectorsPerRole; rc.connectors = rc.connectors.slice(0, STEP3_REPAIR.connectorsPerRole); }
      for (const c of rc.connectors as unknown[]) {
        if (!isObj(c)) continue;
        if (clipField(c, 'purpose', STEP3_REPAIR.purposeWords)) clipped++;
        if (Array.isArray(c.scopes) && c.scopes.length > STEP3_REPAIR.scopesPerConnector) { c.scopes = c.scopes.slice(0, STEP3_REPAIR.scopesPerConnector); clipped++; }
      }
    }
    if (Array.isArray(rc.dataTouched)) {
      if (rc.dataTouched.length > STEP3_REPAIR.dataTouchedMax) { rc.dataTouched = rc.dataTouched.slice(0, STEP3_REPAIR.dataTouchedMax); clipped++; }
      rc.dataTouched = (rc.dataTouched as unknown[]).map((d) => {
        if (typeof d !== 'string') return d;
        const c = clipWords(d, STEP3_REPAIR.dataTouchedWords);
        if (c.cut) clipped++;
        return c.text;
      });
    }
  }
  const notes: string[] = [];
  if (cut) notes.push(`${cut} extra connector${cut === 1 ? ' was' : 's were'} left out (at most ${STEP3_REPAIR.connectorsPerRole} per role).`);
  if (Array.isArray(out.unmatchedSystems)) {
    if (out.unmatchedSystems.length > STEP3_REPAIR.unmatchedMax) { out.unmatchedSystems = out.unmatchedSystems.slice(0, STEP3_REPAIR.unmatchedMax); clipped++; }
    for (const u of out.unmatchedSystems as unknown[]) if (isObj(u) && clipField(u, 'note', STEP3_REPAIR.noteWords)) clipped++;
  }
  if (clipped) notes.push('Some connector details were shortened.');
  return { value: out, notes };
}

/** Step 5 caps stated in the prompt (crew/05), and the looser ceilings code enforces. */
export const STEP5_LIMITS = { assumptionsPerRole: 2, assumptionWords: 20, globalAssumptionsMax: 3 } as const;
export const STEP5_REPAIR = { assumptionsPerRole: 4, assumptionWords: 40, globalAssumptionsMax: 5 } as const;

export function repairStep5Size(value: unknown): { value: unknown; notes: string[] } {
  if (!isObj(value)) return { value, notes: [] };
  const out = structuredClone(value) as Record<string, unknown>;
  let clipped = 0;
  const trim = (list: unknown, max: number): unknown => {
    if (!Array.isArray(list)) return list;
    if (list.length > max) clipped++;
    return list.slice(0, max).map((a) => {
      if (typeof a !== 'string') return a;
      const c = clipWords(a, STEP5_REPAIR.assumptionWords);
      if (c.cut) clipped++;
      return c.text;
    });
  };
  if (Array.isArray(out.roleEstimates)) for (const r of out.roleEstimates) if (isObj(r)) r.assumptions = trim(r.assumptions, STEP5_REPAIR.assumptionsPerRole);
  out.globalAssumptions = trim(out.globalAssumptions, STEP5_REPAIR.globalAssumptionsMax);
  return { value: out, notes: clipped ? ['Some workload assumptions were shortened.'] : [] };
}

// ---------------------------------------------------------------------------------------------
// One Claude call, and the checks every answer goes through
// ---------------------------------------------------------------------------------------------

interface CallSpec { maxTokens: number; schema: unknown; system: string; userContent: string }
interface CallResult { res: Anthropic.Message; meta: CrewErrorDetails; json: unknown }

async function loadInput(deps: CrewDeps, runId: string): Promise<RunInput> {
  const inputParsed = RunInput.safeParse(await deps.store.getInput(runId));
  if (!inputParsed.success) throw new CrewStepError('input_invalid', 'run input missing or invalid');
  return inputParsed.data;
}

const newCanary = (deps: CrewDeps): string => (deps.makeCanary ?? (() => `LMN-${randomBytes(6).toString('hex')}`))();

/** One messages.create with structured output and our own deadline (D-21, D-49), then stop_reason, canary and JSON checks. */
async function callClaude(step: StepNumber, spec: CallSpec, deps: CrewDeps, canary: string): Promise<CallResult> {
  const pin = pinFor(step);
  assertModelAllowed(pin.model, deps.data.pricingModels);
  const body: Anthropic.MessageCreateParamsNonStreaming = {
    model: pin.model,
    max_tokens: spec.maxTokens,
    system: spec.system,
    messages: [{ role: 'user', content: spec.userContent }],
    output_config: {
      effort: pin.effort,
      format: { type: 'json_schema', schema: spec.schema as Record<string, unknown> },
    },
    thinking: thinkingParam(pin),
  };

  const timeoutMs = deps.timeoutMs ?? pin.hardTimeoutMs;
  const now = deps.now ?? Date.now;
  const started = now();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(timeoutError(step, timeoutMs, now() - started)); }, timeoutMs);
  });

  let res: Anthropic.Message;
  try {
    res = await Promise.race([
      deps.client.messages.create(body, { timeout: timeoutMs, maxRetries: 0, signal: controller.signal }),
      deadline,
    ]);
  } catch (e) {
    throw toCrewError(e, step, timeoutMs, controller.signal.aborted, now() - started);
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
      throw new CrewStepError('max_tokens', `output truncated (${res.stop_reason}) at ${res.usage?.output_tokens ?? '?'} of ${spec.maxTokens} output tokens`,
        { ...meta, maxTokens: spec.maxTokens, stopReason: res.stop_reason });
    default:
      throw new CrewStepError('unexpected_stop', `unexpected stop_reason ${String(res.stop_reason)}`, meta);
  }

  const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('');
  if (text.includes(canary)) throw new CrewStepError('prompt_leak', 'output contained the prompt canary', meta);
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new CrewStepError('invalid_json', 'response text was not valid JSON', meta); }
  return { res, meta, json };
}

/** Repairs (step 1) → zod (bounds, D-23) → output guard → cross-step rules. `extraNotes` go first in the code notes. */
function finalize<N extends StepNumber>(step: N, value: unknown, meta: CrewErrorDetails, canary: string, input: RunInput,
  prior: PriorOutputs, data: StaticData, extraNotes: string[]): Processed<StepOutputs[N]> {
  const repaired = step === 1 ? repairStep1Bounds(value)
    : step === 3 ? repairStep3Size(value)
    : step === 5 ? repairStep5Size(value)
    : { value, notes: [] as string[] };
  const parsed = STEP_SCHEMAS[step].safeParse(repaired.value);
  if (!parsed.success) {
    throw new CrewStepError('schema_violation', 'output failed schema validation', { ...meta, issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) });
  }
  const guardIssues = scanOutput(parsed.data, { canary });
  if (guardIssues.some((i) => i.kind === 'canary')) throw new CrewStepError('prompt_leak', 'output contained the prompt canary', { ...meta, guardIssues });
  if (guardIssues.length) throw new CrewStepError('unsafe_output', 'output failed the content guard', { ...meta, guardIssues });

  let processed: Processed<StepOutputs[N]>;
  try {
    processed = applyRules(step, parsed.data as StepOutputs[N], input, prior, data);
  } catch (e) {
    if (e instanceof CrewRuleError) throw new CrewStepError('rule_violation', e.message, { ...meta, issues: e.issues });
    throw e;
  }
  const notes = [...extraNotes, ...repaired.notes];
  return notes.length ? { ...processed, codeNotes: [...notes, ...processed.codeNotes] } : processed;
}

function stepResult<N extends StepNumber>(step: N, processed: Processed<StepOutputs[N]>, call: CallResult): StepResult<N> {
  return {
    step,
    output: processed.output,
    codeNotes: processed.codeNotes,
    annotations: processed.annotations,
    stopRun: step === 1 && shouldStopAfterStep1(processed.output as StepOutputs[1]),
    model: call.res.model,
    usage: call.res.usage,
    requestId: call.meta.requestId ?? null,
    elapsedMs: call.meta.elapsedMs ?? 0,
    stopReason: call.res.stop_reason ?? 'end_turn',
    counts: stepCounts(step, processed.output),
  };
}

function addUsage(a: Anthropic.Usage, b: Anthropic.Usage): Anthropic.Usage {
  const n = (x: number | null | undefined) => x ?? 0;
  return { ...b, input_tokens: n(a.input_tokens) + n(b.input_tokens), output_tokens: n(a.output_tokens) + n(b.output_tokens),
    cache_creation_input_tokens: n(a.cache_creation_input_tokens) + n(b.cache_creation_input_tokens),
    cache_read_input_tokens: n(a.cache_read_input_tokens) + n(b.cache_read_input_tokens) };
}

/** Our own deadline (D-49). The log reason code is STEP_TIMEOUT (see CrewStepError.reasonCode). */
function timeoutError(step: number, timeoutMs: number, elapsedMs: number): CrewStepError {
  return new CrewStepError('timeout', `step ${step} exceeded ${timeoutMs} ms`, { elapsedMs });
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
const ENUM_KEYS = new Set(['flags', 'frequency', 'staffing', 'access', 'gateType', 'hardGate', 'reversibility', 'severity', 'inputFlags']);
export function normalizeEnums(v: unknown, key?: string): unknown {
  if (typeof v === 'string') return key && ENUM_KEYS.has(key) ? v.toLowerCase() : v;
  if (Array.isArray(v)) return v.map((x) => normalizeEnums(x, key));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, normalizeEnums(x, k)]));
  return v;
}

function toCrewError(e: unknown, step: number, timeoutMs: number, aborted: boolean, elapsedMs: number): CrewStepError {
  if (e instanceof CrewStepError) return e;
  if (aborted || e instanceof Anthropic.APIConnectionTimeoutError || e instanceof Anthropic.APIUserAbortError) {
    return timeoutError(step, timeoutMs, elapsedMs);
  }
  if (e instanceof Anthropic.APIConnectionError) return new CrewStepError('api_error', 'network error');
  if (e instanceof Anthropic.APIError) {
    const type = (e.error as { error?: { type?: string } } | undefined)?.error?.type;
    return new CrewStepError('api_error', `Claude API error ${String(e.status)}`, { status: e.status, apiErrorType: type });
  }
  const status = typeof (e as { status?: unknown })?.status === 'number' ? (e as { status: number }).status : undefined;
  return new CrewStepError('api_error', 'Claude API call failed', { status });
}
