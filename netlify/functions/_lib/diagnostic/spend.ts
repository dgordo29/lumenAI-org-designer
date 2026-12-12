// Diagnostics spend ledger (owner: software-architect; D-27, D-42). Separate from the console ledger.
// Every Claude call counts, retries included. Before a call we RESERVE its worst case in the day and month
// records (compare-and-swap); after it we SETTLE: release the reservation and add the actual cost from
// `usage`. If a function dies between the two, the reservation stays counted: we fail toward spending less.
import { casUpdate, easternDate, type KV } from '../console-store.ts';

export const DIAG_SPEND_DEFAULTS = { day: 5, month: 20 } as const; // D-42

export interface SpendCaps { day: number; month: number }
export interface SpendRecord { schemaVersion: 'diag-spend/1'; spentUsd: number; reservedUsd: number; calls: number; updatedAt: string }
export interface ModelPrice { inPerM: number; outPerM: number; cacheReadPerM?: number; cacheWrite5mPerM?: number }
export interface UsageLike {
  input_tokens?: number | null; output_tokens?: number | null;
  cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null;
}

/** Reads the caps; fails closed (null) on anything that isn't a finite positive number. Unset = D-42 default. */
export function readDiagCaps(env: Record<string, string | undefined> = process.env): SpendCaps | null {
  const one = (raw: string | undefined, d: number) => {
    if (raw === undefined || raw.trim() === '') return d;
    if (!/^\d+(\.\d+)?$/.test(raw.trim())) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const day = one(env.DIAG_DAILY_SPEND_CAP_USD, DIAG_SPEND_DEFAULTS.day);
  const month = one(env.DIAG_MONTHLY_SPEND_CAP_USD, DIAG_SPEND_DEFAULTS.month);
  return day === null || month === null ? null : { day, month };
}

export function diagSpendKeys(now: Date): { day: string; month: string } {
  const e = easternDate(now);
  return { day: `diag/${e.day}`, month: `diag/month-${e.month}` };
}

/** USD for one response's usage (input, output incl. thinking, cache reads and writes). */
export function usageCostUsd(price: ModelPrice, u: UsageLike): number {
  const n = (x: number | null | undefined) => (typeof x === 'number' && x > 0 ? x : 0);
  return (n(u.input_tokens) * price.inPerM + n(u.output_tokens) * price.outPerM
    + n(u.cache_read_input_tokens) * (price.cacheReadPerM ?? price.inPerM)
    + n(u.cache_creation_input_tokens) * (price.cacheWrite5mPerM ?? price.inPerM * 1.25)) / 1e6;
}

/** Worst case for one step: max_tokens of output plus a generous input bound (crew prompts stay well under it),
 *  every input token priced at the cache-write rate (pricing.json `cacheWrite5mPerM`, else 1.25 × input). */
export const WORST_CASE_INPUT_TOKENS = 40_000;
export function worstCaseUsd(price: ModelPrice, maxTokens: number): number {
  const inRate = Math.max(price.inPerM, price.cacheWrite5mPerM ?? price.inPerM * 1.25);
  return (WORST_CASE_INPUT_TOKENS * inRate + maxTokens * price.outPerM) / 1e6;
}

const empty = (now: Date): SpendRecord => ({ schemaVersion: 'diag-spend/1', spentUsd: 0, reservedUsd: 0, calls: 0, updatedAt: now.toISOString() });
const used = (r: SpendRecord | null) => (r ? r.spentUsd + r.reservedUsd : 0);

/** Cheap read-only check: which cap (if any) is already used up? null = room left today and this month. */
export async function diagSpendBlocked(kv: KV, caps: SpendCaps, now: Date): Promise<'spend_daily' | 'spend_monthly' | null> {
  const k = diagSpendKeys(now);
  const [d, m] = await Promise.all([kv.get<SpendRecord>(k.day), kv.get<SpendRecord>(k.month)]);
  if (used(d?.value ?? null) >= caps.day) return 'spend_daily';
  if (used(m?.value ?? null) >= caps.month) return 'spend_monthly';
  return null;
}
export async function diagSpendHasRoom(kv: KV, caps: SpendCaps, now: Date): Promise<boolean> {
  return (await diagSpendBlocked(kv, caps, now)) === null;
}

/** When a spend cap opens again: next Eastern midnight (day) or the 1st of next month, Eastern (month). */
export function spendResetsAt(reason: 'spend_daily' | 'spend_monthly', now: Date, nextMidnight: (d: Date) => Date): string {
  if (reason === 'spend_daily') return nextMidnight(now).toISOString();
  let t = nextMidnight(now);
  const month = easternDate(now).month;
  for (let i = 0; i < 32 && easternDate(t).month === month; i++) t = nextMidnight(t);
  return t.toISOString();
}

export type Reservation = { ok: true; keys: { day: string; month: string }; usd: number } | { ok: false; reason: 'day' | 'month' | 'ledger_busy' };

/** Reserves `usd` in the day record, then the month record; rolls the day back if the month refuses. */
export async function reserveDiagSpend(kv: KV, caps: SpendCaps, usd: number, now: Date): Promise<Reservation> {
  const keys = diagSpendKeys(now);
  const add = (cap: number) => (cur: SpendRecord | null) => {
    const r = cur ?? empty(now);
    if (r.spentUsd + r.reservedUsd + usd > cap) return undefined;
    return { ...r, reservedUsd: r.reservedUsd + usd, updatedAt: now.toISOString() };
  };
  const d = await casUpdate<SpendRecord>(kv, keys.day, add(caps.day));
  if (!d.ok) return { ok: false, reason: d.reason === 'aborted' ? 'day' : 'ledger_busy' };
  const m = await casUpdate<SpendRecord>(kv, keys.month, add(caps.month));
  if (!m.ok) {
    await casUpdate<SpendRecord>(kv, keys.day, (cur) => (cur ? { ...cur, reservedUsd: Math.max(0, cur.reservedUsd - usd), updatedAt: now.toISOString() } : undefined));
    return { ok: false, reason: m.reason === 'aborted' ? 'month' : 'ledger_busy' };
  }
  return { ok: true, keys, usd };
}

/** Releases a reservation and records the actual cost (0 when no call was made). Best effort; never throws. */
export async function settleDiagSpend(kv: KV, res: Extract<Reservation, { ok: true }>, actualUsd: number, now: Date, called = true): Promise<void> {
  const fn = (cur: SpendRecord | null): SpendRecord => {
    const r = cur ?? empty(now);
    return { ...r, reservedUsd: Math.max(0, r.reservedUsd - res.usd), spentUsd: r.spentUsd + Math.max(0, actualUsd),
      calls: r.calls + (called ? 1 : 0), updatedAt: now.toISOString() };
  };
  try {
    await casUpdate<SpendRecord>(kv, res.keys.day, fn);
    await casUpdate<SpendRecord>(kv, res.keys.month, fn);
  } catch { /* the reservation stays counted: fail toward spending less */ }
}
