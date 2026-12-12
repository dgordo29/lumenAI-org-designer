// Console chat spend ledger (D-27, D-42): $3 a day and $10 a month by default, Eastern dates,
// separate from the diagnostics ledger. Every Claude call counts.
//
// How it works (fail-safe): before a call we RESERVE its worst-case cost on both the day and
// month keys with compare-and-swap writes, refusing if either cap would be passed. After the
// call we SETTLE: add (actual - reserved). If the function dies in between, the reservation
// stays, so the ledger over-counts rather than under-counts.
//
// Keys (store "spend"): console/{YYYY-MM-DD}, console/month-{YYYY-MM}. Values: { usd, calls }.
// Costs are ESTIMATES from published per-token prices (D-16), not invoices. The Anthropic
// Console workspace limit just above $10 is the backstop (D-42).
import pricing from '../../../data/pricing.json' with { type: 'json' };
import { casUpdate, easternDate, type KV } from './console-store.ts';

/**
 * USD per million tokens, read from data/pricing.json (D-33: the runtime refuses any model that file
 * doesn't price). Source of those numbers: https://platform.claude.com/docs/en/about-claude/pricing
 * (retrieved 2026-12-12 per the file). Only these three IDs may ever be called from the console (D-10).
 */
const CONSOLE_MODEL_IDS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;
export type ConsoleModelId = (typeof CONSOLE_MODEL_IDS)[number];
interface Price { input: number; output: number; cacheWrite: number; cacheRead: number }

function loadPrices(): Partial<Record<ConsoleModelId, Price>> {
  const models = (pricing as { models?: Record<string, { inPerM?: unknown; outPerM?: unknown; cacheReadPerM?: unknown; cacheWrite5mPerM?: unknown }> }).models ?? {};
  const out: Partial<Record<ConsoleModelId, Price>> = {};
  for (const id of CONSOLE_MODEL_IDS) {
    const m = models[id];
    const nums = [m?.inPerM, m?.outPerM, m?.cacheReadPerM, m?.cacheWrite5mPerM];
    if (!m || !nums.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0)) continue; // unpriced -> refused
    out[id] = { input: m.inPerM as number, output: m.outPerM as number, cacheRead: m.cacheReadPerM as number, cacheWrite: m.cacheWrite5mPerM as number };
  }
  return out;
}
export const CONSOLE_PRICES: Readonly<Partial<Record<ConsoleModelId, Price>>> = Object.freeze(loadPrices());

/** Allow-listed (Opus/Sonnet/Haiku 5.5) AND priced in data/pricing.json. */
export function isConsoleModel(id: unknown): id is ConsoleModelId {
  return typeof id === 'string' && (CONSOLE_MODEL_IDS as readonly string[]).includes(id) && CONSOLE_PRICES[id as ConsoleModelId] !== undefined;
}

/** The most expensive allowed price per field: used for unknown models so estimates never run low. */
function maxPrice(): Price {
  const ps = Object.values(CONSOLE_PRICES) as Price[];
  return {
    input: Math.max(4, ...ps.map((p) => p.input)), output: Math.max(20, ...ps.map((p) => p.output)),
    cacheWrite: Math.max(5, ...ps.map((p) => p.cacheWrite)), cacheRead: Math.max(0.4, ...ps.map((p) => p.cacheRead)),
  };
}

export interface UsageLike {
  input_tokens?: number | null; output_tokens?: number | null;
  cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null;
}

const n = (x: number | null | undefined) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0);

/** Estimated USD for one response's usage. Unknown model: priced at the highest allowed rates. */
export function costUsd(model: string, usage: UsageLike): number {
  const p = isConsoleModel(model) ? CONSOLE_PRICES[model]! : maxPrice();
  return (n(usage.input_tokens) * p.input + n(usage.output_tokens) * p.output
    + n(usage.cache_creation_input_tokens) * p.cacheWrite + n(usage.cache_read_input_tokens) * p.cacheRead) / 1e6;
}

/**
 * Worst-case cost of a call before it is made: every input char counted as a token written to
 * the cache (chars/3 over-estimates tokens for English and code), plus max_tokens of output.
 */
export function worstCaseUsd(model: ConsoleModelId, inputChars: number, maxTokens: number): number {
  const p = CONSOLE_PRICES[model] ?? maxPrice();
  return (Math.ceil(inputChars / 3) * p.cacheWrite + maxTokens * p.output) / 1e6;
}

export interface Caps { dayUsd: number; monthUsd: number }

function capFromEnv(v: string | undefined, dflt: number): number {
  const x = v === undefined || v.trim() === '' ? NaN : Number(v);
  return Number.isFinite(x) && x >= 0 ? x : dflt;
}

export function consoleCaps(env: Record<string, string | undefined> = process.env): Caps {
  return {
    dayUsd: capFromEnv(env.CONSOLE_DAILY_SPEND_CAP_USD, 3),
    monthUsd: capFromEnv(env.CONSOLE_MONTHLY_SPEND_CAP_USD, 10),
  };
}

interface Ledger { usd: number; calls: number }
const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

export function spendKeys(now: Date): { day: string; month: string } {
  const d = easternDate(now);
  return { day: `console/${d.day}`, month: `console/month-${d.month}` };
}

export type ReserveResult = { ok: true; keys: { day: string; month: string } } | { ok: false; cap: 'day' | 'month' | 'ledger_busy' };

/** Reserve `usd` on today's and this month's console ledgers, or refuse if a cap would be passed. */
export async function reserveConsoleSpend(kv: KV, usd: number, caps: Caps, now: Date): Promise<ReserveResult> {
  const keys = spendKeys(now);
  const day = await casUpdate<Ledger>(kv, keys.day, (cur) => {
    const spent = cur?.usd ?? 0;
    if (spent + usd > caps.dayUsd) return undefined;
    return { usd: round6(spent + usd), calls: (cur?.calls ?? 0) + 1 };
  });
  if (!day.ok) return { ok: false, cap: day.reason === 'aborted' ? 'day' : 'ledger_busy' };
  const month = await casUpdate<Ledger>(kv, keys.month, (cur) => {
    const spent = cur?.usd ?? 0;
    if (spent + usd > caps.monthUsd) return undefined;
    return { usd: round6(spent + usd), calls: (cur?.calls ?? 0) + 1 };
  });
  if (!month.ok) {
    // Give back the day reservation; if that fails the ledger over-counts, which is safe.
    await casUpdate<Ledger>(kv, keys.day, (cur) => ({ usd: round6(Math.max(0, (cur?.usd ?? 0) - usd)), calls: Math.max(0, (cur?.calls ?? 1) - 1) }));
    return { ok: false, cap: month.reason === 'aborted' ? 'month' : 'ledger_busy' };
  }
  return { ok: true, keys };
}

/** Replace a reservation with the actual cost (never below 0). Errors are swallowed: the reservation stands. */
export async function settleConsoleSpend(kv: KV, keys: { day: string; month: string }, reservedUsd: number, actualUsd: number): Promise<void> {
  const delta = actualUsd - reservedUsd;
  for (const key of [keys.day, keys.month]) {
    try {
      await casUpdate<Ledger>(kv, key, (cur) => ({ usd: round6(Math.max(0, (cur?.usd ?? 0) + delta)), calls: cur?.calls ?? 1 }));
    } catch { /* keep the reservation: over-counting is the safe failure */ }
  }
}

export async function readConsoleSpend(kv: KV, now: Date): Promise<{ dayUsd: number; monthUsd: number }> {
  const keys = spendKeys(now);
  const [d, m] = await Promise.all([kv.get<Ledger>(keys.day), kv.get<Ledger>(keys.month)]);
  return { dayUsd: d?.value.usd ?? 0, monthUsd: m?.value.usd ?? 0 };
}
