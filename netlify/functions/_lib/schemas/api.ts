// Request/response contracts for every /api/* route (owner: software-architect).
// Requests are strict (unknown keys rejected); handlers parse with http.ts `readJson(req, Schema)`.
// Errors on every route: ApiError {"error":{"code","message"}} (common.ts).
import * as z from 'zod';
import { IsoDateTime, MetroAreaCode, RunId, StepNumber, Uuid } from './common.ts';
import { Report } from './report.ts';
import { RunStatus, StepProgress, StepStatus } from './run.ts';

// ---------- GET /api/config (public) ----------
export const ConfigResponse = z.strictObject({
  supabaseUrl: z.url(),
  supabasePublishableKey: z.string().startsWith('sb_publishable_'), // never a secret key (doc 08 §2)
});
export type ConfigResponse = z.infer<typeof ConfigResponse>;

// ---------- GET /api/me ----------
export const MeResponse = z.strictObject({ // implemented by netlify/functions/me.mts (supabase-auth-engineer)
  id: Uuid,
  email: z.string().max(320).nullable(),
  role: z.enum(['user', 'super_admin']),
  runs: z.strictObject({
    used: z.number().int().min(0).nullable(),       // null when the ledger can't be read
    limit: z.number().int().min(0).nullable(),
    remaining: z.number().int().min(0).nullable(),
    globalLimit: z.number().int().min(0).nullable(),
    resetsAt: IsoDateTime,                           // next midnight America/New_York
  }),
});
export type MeResponse = z.infer<typeof MeResponse>;

// ---------- POST /api/diagnostic/start ----------
/** NFC-normalize, then strip control characters except tab/newline, before length checks (doc 06 input caps). */
const cleanText = (s: string) => s.normalize('NFC').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
export const DiagnosticStartRequest = z.strictObject({
  industry: z.string().transform(cleanText).pipe(z.string().min(2).max(80)),
  headcount: z.number().int().min(1).max(500),
  // The dropdown choice wins over the model's guess; null = "Not sure", step 1 decides (crew/01, D-45, D-46).
  metroAreaCode: z.preprocess((v) => (v === '' || v === undefined ? null : v), MetroAreaCode.nullable()),
  // 80-6,000 characters (D-48). Owner-written dollar amounts are valid input (D-45).
  description: z.string().transform(cleanText).pipe(z.string().min(80).max(6000)),
  consent: z.literal(true), // "I understand this is an estimate and won't connect to my systems"
});
export type DiagnosticStartRequest = z.input<typeof DiagnosticStartRequest>;

export const DiagnosticStartResponse = z.strictObject({
  runId: RunId,
  progress: z.array(StepProgress).length(5),
  quota: z.strictObject({ usedToday: z.number().int().min(0), dailyLimit: z.number().int().min(0), resetsAt: IsoDateTime }),
}); // HTTP 201
export type DiagnosticStartResponse = z.infer<typeof DiagnosticStartResponse>;

// ---------- POST /api/diagnostic/step ----------
export const DiagnosticStepRequest = z.strictObject({ runId: RunId, step: StepNumber });
export type DiagnosticStepRequest = z.infer<typeof DiagnosticStepRequest>;

export const DiagnosticStepResponse = z.strictObject({
  runId: RunId,
  step: StepNumber,
  // stopped = input flags ended the run (crew/01), not charged further. continue = step 1's first call (the task
  // list) is done; call the same step again for its second call (D-49). Each call is its own function invocation.
  status: z.enum(['done', 'stopped', 'continue']),
  cached: z.boolean(), // true when the step was already stored (idempotent replay)
  progress: z.array(StepProgress).length(5),
  reportReady: z.boolean(), // true after step 5: GET /api/diagnostic/report
  counts: z.record(z.string(), z.number().int().min(0)), // hand-off line placeholders (no money)
});
export type DiagnosticStepResponse = z.infer<typeof DiagnosticStepResponse>;
// Step errors: 404 not_found (not your run), 409 prior_step_missing | attempts_exhausted,
// 422 refused | input_stopped, 429 spend_cap_reached, 503 upstream_unavailable {retryable:true, retryAfterSeconds}.

// ---------- GET /api/diagnostic/report?id=<runId> ----------
export const DiagnosticReportQuery = z.strictObject({ id: RunId });
export const DiagnosticReportResponse = z.strictObject({
  runId: RunId,
  status: RunStatus,
  progress: z.array(StepProgress).length(5),
  report: Report.nullable(), // null until step 5 is done (also the poll target for a background step, D-09)
});
export type DiagnosticReportResponse = z.infer<typeof DiagnosticReportResponse>;
