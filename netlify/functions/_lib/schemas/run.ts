// Run state contracts (owner: software-architect). Stored in Netlify Blobs store "runs" (strong consistency):
//   runs: {date}/{runId}/meta  -> RunMeta (this file)
//         {date}/{runId}/input -> DiagnosticInputRecord
//         {date}/{runId}/step-{n} -> the crew step output (crew step schemas, diagnostic-crew-engineer)
//         {date}/{runId}/report -> Report
//   attempts: {date}/{runId}/step-{n} -> StepAttempts, claimed with onlyIfNew / onlyIfMatch BEFORE each Claude call (D-35)
// Validate on read as well as write. Run counts live in Supabase diagnostic_runs, not here (D-43).
import * as z from 'zod';
import { CREW, IsoDateTime, MetroAreaCode, RunId, StepNumber, Uuid } from './common.ts';

export const RUN_META_SCHEMA_VERSION = 'run-meta/1' as const;
export const MAX_ATTEMPTS_PER_STEP = 3; // 1 try + 2 retries (D-27, D-35)

export const StepStatus = z.enum(['pending', 'running', 'done', 'failed', 'refused', 'stopped']);
export type StepStatus = z.infer<typeof StepStatus>;

/** One step's progress, as shown in the live view (/run/?id=). Public crew names only (D-30). */
export const StepProgress = z.strictObject({
  step: StepNumber,
  agent: z.enum(['process-archaeologist', 'org-designer', 'connector-architect', 'approval-officer', 'unit-economist']),
  displayName: z.enum(['Margo', 'Felix', 'Bridget', 'Grace', 'Penny']),
  status: StepStatus,
  attempts: z.number().int().min(0).max(MAX_ATTEMPTS_PER_STEP),
  maxAttempts: z.literal(MAX_ATTEMPTS_PER_STEP),
  startedAt: IsoDateTime.nullable(),
  finishedAt: IsoDateTime.nullable(),
  /** Short, plain-words hand-off shown when the step is done, e.g. "Found 6 processes and 23 tasks." No money. */
  handoff: z.string().max(240).nullable(),
  /** Counts for the hand-off line (copy.json run.steps[n].handoff placeholders), from crew StepResult.counts. No money. */
  counts: z.record(z.string(), z.number().int().min(0)).nullable(),
  errorCode: z.string().max(64).nullable(),
});
export type StepProgress = z.infer<typeof StepProgress>;

export const RunStatus = z.enum(['running', 'complete', 'failed', 'stopped']);

export const RunMeta = z.strictObject({
  schemaVersion: z.literal(RUN_META_SCHEMA_VERSION),
  runId: RunId,
  ownerId: Uuid, // Supabase claims.sub only, never from the request body
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  status: RunStatus,
  metroAreaCode: MetroAreaCode.nullable(), // null = "Not sure": step 1 decides from place hints (crew/01, D-45)
  steps: z.array(StepProgress).length(5),
  /** Models that actually answered (res.model), per step; recorded for audit (doc 04 §5). */
  models: z.array(z.strictObject({ step: StepNumber, model: z.string().max(60) })).max(15),
  refunded: z.boolean(), // D-27: refunded via refund_diagnostic_run when the run failed from our error
}).superRefine((m, ctx) => {
  m.steps.forEach((s, i) => {
    if (s.step !== i + 1) ctx.addIssue({ code: 'custom', path: ['steps', i, 'step'], message: 'steps must be ordered 1..5' });
  });
});
export type RunMeta = z.infer<typeof RunMeta>;

/** Stored intake (written once by /start). Contains the business description: never log it (doc 04 §5). */
export const DiagnosticInputRecord = z.strictObject({
  schemaVersion: z.literal('run-input/1'),
  runId: RunId,
  industry: z.string().min(2).max(80),
  headcount: z.number().int().min(1).max(500),
  metroAreaCode: MetroAreaCode.nullable(), // blank dropdown allowed (crew/01, D-46)
  description: z.string().min(80).max(6000),
  receivedAt: IsoDateTime,
});
export type DiagnosticInputRecord = z.infer<typeof DiagnosticInputRecord>;

/** attempts/{date}/{runId}/step-{n}: claimed before every Claude call (D-35). */
export const StepAttempts = z.strictObject({
  schemaVersion: z.literal('attempts/1'),
  runId: RunId,
  step: StepNumber,
  used: z.number().int().min(1).max(MAX_ATTEMPTS_PER_STEP),
  claims: z.array(z.strictObject({ n: z.number().int().min(1).max(MAX_ATTEMPTS_PER_STEP), at: IsoDateTime, outcome: z.enum(['pending', 'ok', 'retryable_error', 'refused', 'fatal']) })).max(MAX_ATTEMPTS_PER_STEP),
});
export type StepAttempts = z.infer<typeof StepAttempts>;

/** Fresh progress list for a new run. */
export function initialProgress(): StepProgress[] {
  return ([1, 2, 3, 4, 5] as const).map((step) => ({
    step,
    agent: CREW[step].agent,
    displayName: CREW[step].displayName,
    status: 'pending' as const,
    attempts: 0,
    maxAttempts: MAX_ATTEMPTS_PER_STEP,
    startedAt: null,
    finishedAt: null,
    handoff: null,
    counts: null,
    errorCode: null,
  }));
}

/** Blobs key helpers. The run ID already starts with its Eastern date (YYYY-MM-DD_...). */
export function runDate(runId: RunId): string { return runId.slice(0, 10); }
export const runKeys = (runId: RunId) => {
  const base = `${runDate(runId)}/${runId}`;
  return {
    meta: `${base}/meta`,
    input: `${base}/input`,
    step: (n: StepNumber) => `${base}/step-${n}`,
    report: `${base}/report`,
    attempts: (n: StepNumber) => `${base}/step-${n}`, // in the "attempts" store
    /** Step 1 runs as two calls (D-49): the task list from the first call, read by the second. */
    step1Inventory: `${base}/step-1-inventory`,
    /** Attempts of step 1's second call (the first call uses attempts(1)); in the "attempts" store. */
    attemptsStep1Assessment: `${base}/step-1-assessment`,
    /** Step 4 runs as two calls (D-51): the gates from the first call, read by the second. */
    step4Gates: `${base}/step-4-gates`,
    /** Attempts of step 4's second call (the first call uses attempts(4)); in the "attempts" store. */
    attemptsStep4Plan: `${base}/step-4-plan`,
  } as const;
};
