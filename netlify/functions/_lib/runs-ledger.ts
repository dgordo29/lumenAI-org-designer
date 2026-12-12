// Run ledger client (D-43, D-42, D-27): calls claim_diagnostic_run / finish_diagnostic_run /
// refund_diagnostic_run with SUPABASE_SECRET_KEY. These are the only writes the secret key makes.
// Fails closed: an error, a bad limit or an unexpected answer never counts as "allowed".
import { adminClient } from './supabase-admin.js';

export const DEFAULT_USER_DAILY_RUNS = 3;
export const DEFAULT_GLOBAL_DAILY_RUNS = 15;
export const LEDGER_TIME_ZONE = 'America/New_York';

export type ClaimReason = 'ok' | 'user_daily_limit' | 'global_daily_limit'
  | 'already_claimed' | 'ledger_refused' | 'ledger_unavailable' | 'bad_config';

export interface Limits { user: number; global: number }
export interface ClaimResult {
  allowed: boolean;
  reason: ClaimReason;
  userRuns: number | null;
  globalRuns: number | null;
  limits: Limits | null;
  runDay: string | null;       // YYYY-MM-DD, America/New_York
  resetsAt: string | null;     // ISO instant of the next Eastern midnight
}

/** Minimal RPC surface so tests can inject a fake. */
export interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
}

/** Integer env parsing, fail closed: unset uses the default; anything else must be a plain non-negative integer. */
export function parseLimit(raw: string | undefined, fallback: number): number | null {
  if (raw === undefined || raw.trim() === '') return fallback;
  const s = raw.trim();
  if (!/^\d{1,6}$/.test(s)) return null;
  return Number.parseInt(s, 10);
}

export function readLimits(env: Record<string, string | undefined> = process.env): Limits | null {
  const user = parseLimit(env.USER_DAILY_RUNS, DEFAULT_USER_DAILY_RUNS);
  const global = parseLimit(env.GLOBAL_DAILY_RUNS, DEFAULT_GLOBAL_DAILY_RUNS);
  return user === null || global === null ? null : { user, global };
}

function easternParts(d: Date) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: LEDGER_TIME_ZONE, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { y: +p.year!, m: +p.month!, d: +p.day!, h: +p.hour!, mi: +p.minute!, s: +p.second! };
}

/** Next midnight America/New_York after `now`, as a UTC instant (handles DST: 23 h and 25 h days). */
export function nextEasternMidnight(now: Date = new Date()): Date {
  const e = easternParts(now);
  // Wall-clock midnight of the next Eastern day, then find the matching UTC instant.
  const target = Date.UTC(e.y, e.m - 1, e.d + 1, 0, 0, 0);
  let guess = target + 5 * 3600_000; // EST offset first guess
  for (let i = 0; i < 3; i++) {
    const g = easternParts(new Date(guess));
    const wall = Date.UTC(g.y, g.m - 1, g.d, g.h, g.mi, g.s);
    const diff = target - wall;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

function refusal(reason: ClaimReason, limits: Limits | null, now: Date): ClaimResult {
  return { allowed: false, reason, userRuns: null, globalRuns: null, limits, runDay: null, resetsAt: nextEasternMidnight(now).toISOString() };
}

const toInt = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);

/** Claims a run slot. Never throws: every failure is a refusal with a reason. */
export async function claimRun(userId: string, runId: string,
  opts: { client?: RpcClient; env?: Record<string, string | undefined>; now?: Date } = {}): Promise<ClaimResult> {
  const now = opts.now ?? new Date();
  const limits = readLimits(opts.env);
  if (!limits) return refusal('bad_config', null, now);
  let client: RpcClient;
  try { client = opts.client ?? (adminClient() as unknown as RpcClient); } catch { return refusal('ledger_unavailable', limits, now); }
  let res: Awaited<ReturnType<RpcClient['rpc']>>;
  try {
    res = await client.rpc('claim_diagnostic_run', {
      p_user_id: userId, p_run_id: runId, p_user_limit: limits.user, p_global_limit: limits.global,
    });
  } catch { return refusal('ledger_unavailable', limits, now); }
  if (res.error) {
    const code = res.error.code;
    if (code === '23505') return refusal('already_claimed', limits, now);           // run id already in the ledger
    if (code === '22023' || code === '55000') return refusal('ledger_refused', limits, now);
    return refusal('ledger_unavailable', limits, now);
  }
  const row = Array.isArray(res.data) ? res.data[0] : res.data;
  const r = row as { allowed?: unknown; reason?: unknown; user_runs?: unknown; global_runs?: unknown; run_day?: unknown } | null;
  if (!r || typeof r.allowed !== 'boolean' || typeof r.reason !== 'string') return refusal('ledger_unavailable', limits, now);
  const reason: ClaimReason = r.reason === 'ok' || r.reason === 'user_daily_limit' || r.reason === 'global_daily_limit'
    ? r.reason : 'ledger_unavailable';
  const allowed = r.allowed === true && reason === 'ok';
  return {
    allowed, reason: allowed ? 'ok' : (reason === 'ok' ? 'ledger_unavailable' : reason),
    userRuns: toInt(r.user_runs), globalRuns: toInt(r.global_runs), limits,
    runDay: typeof r.run_day === 'string' ? r.run_day : null,
    resetsAt: nextEasternMidnight(now).toISOString(),
  };
}

/** Marks a claimed run succeeded or failed. Returns false on any error (the caller logs; it never blocks the user). */
export async function finishRun(runId: string, status: 'succeeded' | 'failed', client?: RpcClient): Promise<boolean> {
  try {
    const { data, error } = await (client ?? (adminClient() as unknown as RpcClient)).rpc('finish_diagnostic_run', { p_run_id: runId, p_status: status });
    return !error && data === true;
  } catch { return false; }
}

/** Refunds a run that failed from our error (D-27). Frees the user's slot only. Idempotent. */
export async function refundRun(runId: string, client?: RpcClient): Promise<boolean> {
  try {
    const { data, error } = await (client ?? (adminClient() as unknown as RpcClient)).rpc('refund_diagnostic_run', { p_run_id: runId });
    return !error && data === true;
  } catch { return false; }
}

/** Runs used today by a user (for /api/me), read with the caller's own token so RLS limits it to their rows. */
export async function countUserRunsToday(
  readRows: () => PromiseLike<{ data: Array<{ status?: string }> | null; error: unknown }>): Promise<number | null> {
  try {
    const { data, error } = await readRows();
    if (error || !data) return null;
    return data.filter((r) => r.status !== 'refunded').length;
  } catch { return null; }
}

export function easternDay(now: Date = new Date()): string {
  const e = easternParts(now);
  return `${e.y}-${String(e.m).padStart(2, '0')}-${String(e.d).padStart(2, '0')}`;
}
