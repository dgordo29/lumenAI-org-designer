// 02-daily-quota.mjs - D-11 live-run quota on Netlify Blobs with conditional writes.
//
// SUPERSEDED 2026-12-12: D-43 moved run counts to the Supabase table diagnostic_runs and D-42
// changed the numbers (15/day global, no monthly run cap). Kept as the option considered and as
// the compare-and-swap pattern the Blobs spend ledgers and step-attempt claims (D-35) still use.
// See knowledge/supabase-auth-engineer/examples/01-rls-and-run-ledger.sql for the current design.
//
// What: chargeQuota(store, userId) atomically increments three counters in order
//   user daily (3)  ->  global daily (30)  ->  global monthly (MONTHLY_RUN_CAP, default 600)
// and rolls back the earlier increments if a later one is full (D-11 charge order).
// Keys use the America/New_York calendar date, so "reset at midnight Eastern" needs no
// scheduled job (Netlify cron is UTC): a new day is simply a new key.
//   quota/{userId}/{YYYY-MM-DD}   quota/_global/{YYYY-MM-DD}   quota/_global/{YYYY-MM}
//
// How it is atomic: Blobs is last-write-wins with no locking, but setJSON supports
// onlyIfNew (create only if absent) and onlyIfMatch (replace only if ETag unchanged). Each
// increment is read -> conditional write -> retry on conflict (compare-and-swap).
// The store must be strongly consistent: getStore({ name: "quota", consistency: "strong" }).
//
// Verified: node --test 02-daily-quota.test.mjs -> 8 passed, 0 failed, 2026-12-11, against an
//   in-memory fake store that implements the documented semantics (setJSON returns
//   { modified, etag? } with etag omitted when not modified; getWithMetadata returns
//   { data, etag, metadata } or null). Includes 10 concurrent charges -> exactly 3 succeed.
// Not run: the real @netlify/blobs store (needs a deployed Netlify site / `netlify dev`;
//   none available here). The fake models documented behavior, not observed behavior.

export const LIMITS = {
  userDaily: 3,
  globalDaily: 30,
  monthly: Number(process.env.MONTHLY_RUN_CAP ?? 600),
};
const MAX_ATTEMPTS = 8;

/** Calendar date parts in America/New_York for a given instant. */
export function easternDate(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(now).map((p) => [p.type, p.value]),
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, month: `${parts.year}-${parts.month}` };
}

export function quotaKeys(userId, now = new Date()) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
    throw new Error("userId must be a UUID from the verified JWT sub"); // never raw input in keys
  }
  const { day, month } = easternDate(now);
  return { user: `quota/${userId}/${day}`, globalDay: `quota/_global/${day}`, globalMonth: `quota/_global/${month}` };
}

/** Compare-and-swap add (+1 or -1). Returns { ok, count } ; ok=false when limit reached. */
export async function casAdd(store, key, delta, limit) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const cur = await store.getWithMetadata(key, { type: "json", consistency: "strong" });
    const count = cur?.data?.count ?? 0;
    const next = count + delta;
    if (delta > 0 && next > limit) return { ok: false, count };
    if (next < 0) return { ok: true, count: 0 };
    const value = { count: next, updatedAt: new Date().toISOString() };
    const res = cur
      ? await store.setJSON(key, value, { onlyIfMatch: cur.etag })
      : await store.setJSON(key, value, { onlyIfNew: true });
    if (res.modified) return { ok: true, count: next };
    // Lost the race: someone wrote between our read and write. Back off a little and retry.
    await new Promise((r) => setTimeout(r, Math.random() * 5 * (attempt + 1)));
  }
  throw new Error(`quota_contention:${key}`); // caller must fail closed (deny the run)
}

/**
 * Charge one live run. Returns { ok: true, remainingUser } or { ok: false, scope }.
 * Throws on store errors / contention - callers respond 503 and do NOT start the run.
 */
export async function chargeQuota(store, userId, now = new Date(), limits = LIMITS) {
  const k = quotaKeys(userId, now);
  const u = await casAdd(store, k.user, +1, limits.userDaily);
  if (!u.ok) return { ok: false, scope: "user_daily" };
  const g = await casAdd(store, k.globalDay, +1, limits.globalDaily);
  if (!g.ok) { await casAdd(store, k.user, -1, Infinity); return { ok: false, scope: "global_daily" }; }
  const m = await casAdd(store, k.globalMonth, +1, limits.monthly);
  if (!m.ok) {
    await casAdd(store, k.globalDay, -1, Infinity);
    await casAdd(store, k.user, -1, Infinity);
    return { ok: false, scope: "monthly" };
  }
  return { ok: true, remainingUser: limits.userDaily - u.count };
}

// Real usage inside a function (Not run here):
//   import { getStore } from "@netlify/blobs";
//   const store = getStore({ name: "quota", consistency: "strong" });
//   const r = await chargeQuota(store, claims.sub);
