// Shared building blocks for every contract (owner: software-architect; D-23, D-31).
// zod is the single source of truth: types come from z.infer, JSON Schema (where needed) from z.toJSONSchema.
// These schemas validate API bodies, Blobs records and the Report. They never go to Claude as-is
// (crew wire schemas live with the crew step schemas and carry no bounds, D-23).
import * as z from 'zod';

/** Every API error body: {"error":{"code","message"}} (team convention). */
export const ApiErrorCode = z.enum([
  'bad_request', 'invalid_body', 'payload_too_large', 'unsupported_media_type', 'method_not_allowed',
  'bad_origin', 'unauthenticated', 'forbidden', 'reauth_required', 'session_expired', 'not_found',
  'conflict', 'prior_step_missing', 'attempts_exhausted', 'step_failed', 'refused', 'input_stopped',
  'quota_exceeded', 'spend_cap_reached', 'rate_limited', 'upstream_unavailable', 'output_truncated', 'ledger_unavailable',
  'run_ended', 'bad_config', 'console_disabled', 'stale_proposal', 'hash_mismatch', 'path_denied', 'offline', 'internal',
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCode>;

/** Why a limit refused a request: sent as `error.reason` with quota_exceeded / spend_cap_reached (match on this, not the message). */
export const LimitReason = z.enum(['user_daily', 'global_daily', 'spend_daily', 'spend_monthly']);
export type LimitReason = z.infer<typeof LimitReason>;

/**
 * `error.reason` values: the limit reasons, plus `step_timeout` on upstream_unavailable / step_failed when our own
 * per-call timeout fired (D-49), and `output_truncated` on output_truncated / step_failed when the answer hit max_tokens (D-51).
 */
export const ErrorReason = z.enum([...LimitReason.options, 'step_timeout', 'output_truncated']);
export type ErrorReason = z.infer<typeof ErrorReason>;

export const ApiError = z.strictObject({
  error: z.strictObject({
    code: z.string().min(1).max(64), // ApiErrorCode values; open string so new codes don't break old clients
    message: z.string().max(500),
    retryable: z.boolean().optional(),
    retryAfterSeconds: z.number().int().min(0).max(86_400).optional(),
    resetsAt: z.iso.datetime({ offset: true }).optional(), // quota errors: next midnight America/New_York
    reason: ErrorReason.optional(),
  }),
});
export type ApiError = z.infer<typeof ApiError>;

export const IsoDateTime = z.iso.datetime({ offset: true });
export const Uuid = z.uuid();

/** Run IDs: `${YYYY-MM-DD}_${ULID}` (Eastern date prefix lets the retention sweep delete by prefix; doc 04 §3.1). */
export const RunId = z.string().regex(/^\d{4}-\d{2}-\d{2}_[0-9A-HJKMNP-TV-Z]{26}$/, 'invalid run id');
export type RunId = z.infer<typeof RunId>;

/** Crew cross-step IDs (crew/*.md): processes P#, tasks T#, roles R#, gates G#, assumptions A#. */
export const ProcessId = z.string().regex(/^P[1-9]\d{0,2}$/);
export const TaskId = z.string().regex(/^T[1-9]\d{0,2}$/);
export const RoleId = z.string().regex(/^R[1-9]\d{0,2}$/);
export const GateId = z.string().regex(/^G[1-9]\d{0,2}$/);
export const AssumptionId = z.string().regex(/^A[1-9]\d{0,2}$/);
/** reportsTo / approverRoleId: "owner" (the org-chart root, not a role) or a role ID. */
export const OwnerOrRoleId = z.union([z.literal('owner'), RoleId]);

export const Soc = z.string().regex(/^\d{2}-\d{4}$/, 'SOC must look like 43-3031');

/** The 10 Florida metros (OEWS area codes) plus Florida statewide (D-45); national is wage fallback only. */
export const METRO_AREAS = {
  '0033100': 'Miami-Fort Lauderdale-West Palm Beach, FL',
  '0045300': 'Tampa-St. Petersburg-Clearwater, FL',
  '0036740': 'Orlando-Kissimmee-Sanford, FL',
  '0027260': 'Jacksonville, FL',
  '0035840': 'North Port-Bradenton-Sarasota, FL',
  '0015980': 'Cape Coral-Fort Myers, FL',
  '0029460': 'Lakeland-Winter Haven, FL',
  '0019660': 'Deltona-Daytona Beach-Ormond Beach, FL',
  '0037340': 'Palm Bay-Melbourne-Titusville, FL',
  '0038940': 'Port St. Lucie, FL',
  '1200000': 'Florida (statewide)',
} as const;
export type MetroAreaCode = keyof typeof METRO_AREAS;
export const MetroAreaCode = z.enum(Object.keys(METRO_AREAS) as [MetroAreaCode, ...MetroAreaCode[]]);
/** Any wage area, including the national benchmark (D-06 fallback order: metro → Florida → national). */
export const WageAreaCode = z.union([MetroAreaCode, z.literal('0000000')]);

/** BLS OEWS series ID, e.g. OEUM003310000000043303108 (25 characters). */
export const BlsSeriesId = z.string().regex(/^OEU[MNS]\d{21}$/, 'invalid OEWS series id');

export const StaffingVerdict = z.enum(['agent', 'hybrid', 'human']);
export type StaffingVerdict = z.infer<typeof StaffingVerdict>;

export const StepNumber = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]);
export type StepNumber = z.infer<typeof StepNumber>;

/** Public crew identities (Meet the Crew page; never part of a system prompt, D-30). */
export const CREW = {
  1: { agent: 'process-archaeologist', displayName: 'Margo', role: 'Process Archaeologist' },
  2: { agent: 'org-designer', displayName: 'Felix', role: 'Org Designer' },
  3: { agent: 'connector-architect', displayName: 'Bridget', role: 'Connector Architect' },
  4: { agent: 'approval-officer', displayName: 'Grace', role: 'Approval Officer' },
  5: { agent: 'unit-economist', displayName: 'Penny', role: 'Unit Economist' },
} as const satisfies Record<StepNumber, { agent: string; displayName: string; role: string }>;
export const CrewAgentName = z.enum(['process-archaeologist', 'org-designer', 'connector-architect', 'approval-officer', 'unit-economist']);

/** A non-negative low/expected/high range (crew workload ranges and code-computed money ranges). */
export const Range3 = z.strictObject({
  low: z.number().finite().min(0),
  expected: z.number().finite().min(0),
  high: z.number().finite().min(0),
}).refine((r) => r.low <= r.expected && r.expected <= r.high, { message: 'expected low <= expected <= high' });
export type Range3 = z.infer<typeof Range3>;

/** A low/high price range in USD with its source (connector subscriptions, data/connectors.json, D-48). */
export const SourcedUsdRange = z.strictObject({
  low: z.number().finite().min(0),
  high: z.number().finite().min(0),
  source: z.url({ protocol: /^https$/ }), // W3-13: rendered as a link; never javascript:/data:/http:
  checked: z.iso.date(),
}).refine((r) => r.low <= r.high, { message: 'expected low <= high' });
