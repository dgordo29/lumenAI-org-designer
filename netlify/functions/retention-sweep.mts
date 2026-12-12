// retention-sweep: scheduled daily (00:00 UTC, "@daily"), Netlify scheduled function, 30 s limit.
// Owner: netlify-engineer. Implements the retention table in docs/06-access-and-cost-control.md section 5.
// Deletes old Netlify Blobs records. No Claude calls, no Supabase calls, no network except Blobs.
// Site-wide Blobs stores are never cleaned up by Netlify, so this is the only thing that deletes them.
//
// What it deletes (one rule per store/prefix; the clock is "now" in UTC):
//   runs      keys start with a run date ({YYYY-MM-DD}/{runId}/... or {YYYY-MM-DD}_{ulid}/...)   after 30 days
//   attempts  keys contain the run date (the run id starts with it)                                after 30 days
//   console   sessions/{id}   JSON value's lastSeen                                                 after 7 days
//   console   proposals/{id}  JSON value's createdAt                                                after 90 days
//   console   audit/{ts}-{id} date in the key (ISO date or epoch ms)                                after 13 months
//   spend     diag/ and console/ keys with a day or month in the key                                after 13 months
// A record whose age can't be read is KEPT and counted as "unreadable": deleting on a guess is worse than
// keeping a small record one more day.
// Not here: Supabase `diagnostic_runs` (90 days). The secret key has no delete grant (doc 08 section 4.2),
// so that purge needs its own database function or pg_cron; see the handoff notes.
//
// Time budget: stops starting new deletes after 25 s so the 30 s limit is never hit; the rest is done tomorrow.
// Never throws: a failure in one rule is logged (counts only, no keys with user data) and the next rule runs.
import type { Config } from "@netlify/functions";

const DAY_MS = 86_400_000;
const BUDGET_MS = 25_000;
const BATCH = 10;

export interface BlobEntry { key: string }
export interface ListPage { blobs: BlobEntry[] }
export interface StoreLike {
  list(opts?: { prefix?: string | undefined; paginate?: boolean }): AsyncIterable<ListPage>;
  get(key: string, opts?: { type: "json" }): Promise<unknown>;
  delete(key: string): Promise<void>;
}

export type Age =
  | { by: "key" }                       // date is parsed from the key
  | { by: "value"; fields: string[] };  // date is read from a field of the JSON value

export interface Rule { store: string; prefix?: string; maxAgeDays: number; age: Age }

// Store and key names follow .claude/skills/netlify-blobs and doc 06. If a store name changes, change it here only.
export const RULES: Rule[] = [
  { store: "runs", maxAgeDays: 30, age: { by: "key" } },
  { store: "attempts", maxAgeDays: 30, age: { by: "key" } },
  { store: "console", prefix: "sessions/", maxAgeDays: 7, age: { by: "value", fields: ["lastSeen", "last_seen", "updatedAt"] } },
  { store: "console", prefix: "proposals/", maxAgeDays: 90, age: { by: "value", fields: ["createdAt", "created_at", "updatedAt"] } },
  { store: "console", prefix: "audit/", maxAgeDays: 395, age: { by: "key" } },
  { store: "spend", maxAgeDays: 395, age: { by: "key" } },
];

/** Time (ms since epoch, UTC) a key refers to, or null. Month keys count as the end of that month. */
export function keyTime(key: string): number | null {
  const epoch = /(?:^|\/)(\d{13})(?:[-_/]|$)/.exec(key);
  if (epoch) return Number(epoch[1]);
  const day = /(?:^|[^\d])(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(key);
  if (day) {
    const [y, m, d] = [Number(day[1]), Number(day[2]), Number(day[3])];
    return validDay(y, m, d) ? Date.UTC(y, m - 1, d) : null;
  }
  const month = /month-(\d{4})-(\d{2})(?!\d)/.exec(key);
  if (month) {
    const [y, m] = [Number(month[1]), Number(month[2])];
    if (m >= 1 && m <= 12) return Date.UTC(y, m, 1) - 1; // last ms of the month
  }
  return null;
}

function validDay(y: number, m: number, d: number): boolean {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** Time from a JSON value: first listed field that is an ISO string or a number (seconds or ms). */
export function valueTime(value: unknown, fields: string[]): number | null {
  if (!value || typeof value !== "object") return null;
  for (const f of fields) {
    const v = (value as Record<string, unknown>)[f];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) return v < 1e11 ? v * 1000 : v; // seconds vs ms
    if (typeof v === "string") { const t = Date.parse(v); if (!Number.isNaN(t)) return t; }
  }
  return null;
}

export interface RuleResult {
  store: string; prefix: string; seen: number; deleted: number; kept: number; unreadable: number; errors: number; stoppedEarly: boolean;
}

export interface SweepDeps {
  openStore: (name: string) => StoreLike | Promise<StoreLike>;
  now: () => number;
  rules?: Rule[];
  budgetMs?: number;
}

/** Runs every rule. Pure apart from the injected store and clock, so it is unit-tested with a fake store. */
export async function sweep(deps: SweepDeps): Promise<{ results: RuleResult[]; incomplete: boolean }> {
  const start = deps.now();
  const budget = deps.budgetMs ?? BUDGET_MS;
  const out = () => deps.now() - start >= budget;
  const results: RuleResult[] = [];
  let incomplete = false;
  for (const rule of deps.rules ?? RULES) {
    const r: RuleResult = { store: rule.store, prefix: rule.prefix ?? "", seen: 0, deleted: 0, kept: 0, unreadable: 0, errors: 0, stoppedEarly: false };
    results.push(r);
    if (out()) { r.stoppedEarly = true; incomplete = true; continue; }
    try {
      const store = await deps.openStore(rule.store);
      const cutoff = deps.now() - rule.maxAgeDays * DAY_MS;
      for await (const page of store.list({ prefix: rule.prefix, paginate: true })) {
        const old: string[] = [];
        for (const { key } of page.blobs) {
          r.seen++;
          let t: number | null;
          if (rule.age.by === "key") t = keyTime(key);
          else {
            try { t = valueTime(await store.get(key, { type: "json" }), rule.age.fields); } catch { t = null; }
          }
          if (t === null) { r.unreadable++; continue; }
          if (t < cutoff) old.push(key); else r.kept++;
        }
        for (let i = 0; i < old.length; i += BATCH) {
          if (out()) { r.stoppedEarly = true; break; }
          const batch = old.slice(i, i + BATCH);
          const settled = await Promise.allSettled(batch.map((k) => store.delete(k)));
          for (const s of settled) s.status === "fulfilled" ? r.deleted++ : r.errors++;
        }
        if (r.stoppedEarly || out()) { r.stoppedEarly = true; break; }
      }
    } catch {
      r.errors++;
    }
    if (r.stoppedEarly) incomplete = true;
  }
  return { results, incomplete };
}

export default async (_req: Request): Promise<Response> => {
  try {
    const { getStore } = await import("@netlify/blobs");
    const { results, incomplete } = await sweep({
      openStore: (name) => getStore({ name, consistency: "strong" }) as unknown as StoreLike,
      now: () => Date.now(),
    });
    // Counts only: no keys, no values, nothing a user wrote.
    console.log(JSON.stringify({ event: "retention-sweep", incomplete, results }));
    return Response.json({ ok: true, incomplete, results });
  } catch {
    console.log(JSON.stringify({ event: "retention-sweep", ok: false }));
    return Response.json({ ok: false }, { status: 200 });
  }
};

// Scheduled functions can't have a `path`, and run only on published deploys (not previews).
// "Run now" in the Netlify UI (Logs > Functions > retention-sweep) is the manual test.
export const config: Config = { schedule: "@daily" };
