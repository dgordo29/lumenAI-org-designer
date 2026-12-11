// 03-monthly-rollup.mjs - Netlify scheduled function: monthly quota rollup and cleanup.
//
// What: runs once a month, shortly after midnight America/New_York on the 1st. It writes a
// summary of last month's global run count to `rollup/{YYYY-MM}` (onlyIfNew, so a re-run or
// "Run now" is harmless) and deletes daily quota keys older than KEEP_DAYS.
// Why the odd cron: Netlify cron is UTC. "@monthly" = 0 0 1 * * = 19:00/20:00 Eastern on the
// LAST day of the previous month. "15 5 1 * *" = 05:15 UTC = 00:15 EST / 01:15 EDT on the 1st.
// Quota resets do NOT depend on this job (keys are date-stamped, see 02-daily-quota.mjs).
// Limits respected: scheduled functions get 30 s, no streaming, only run on published deploys,
// and cannot have a `path`. No Claude calls here.
//
// Equivalent netlify.toml form (use ONE of the two, not both):
//   [functions."monthly-rollup"]
//     schedule = "15 5 1 * *"
//
// Verified: node --test 03-monthly-rollup.test.mjs -> 5 passed, 0 failed, 2026-12-11 (handler
//   called with a Request whose JSON body is { next_run } as the docs describe; fake Blobs store;
//   the netlify.toml snippet parsed with smol-toml from the scratch dir).
// Not run: on Netlify itself (needs a published deploy; test there with "Run now" in the UI or
//   `netlify functions:invoke monthly-rollup`).

import { easternDate } from "./02-daily-quota.mjs";

export const config = { schedule: "15 5 1 * *" };
export const KEEP_DAYS = 62;

export function previousMonth(now) {
  const { month } = easternDate(now);              // e.g. "2026-12" on Dec 1 Eastern
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export function createHandler({ store, now = () => new Date() }) {
  return async (req) => {
    const started = Date.now();
    let nextRun = null;
    try { nextRun = (await req.json())?.next_run ?? null; } catch { /* body is optional */ }
    const t = now();
    const prev = previousMonth(t);

    const monthCount = (await store.get(`quota/_global/${prev}`, { type: "json", consistency: "strong" }))?.count ?? 0;
    const summary = { month: prev, globalRuns: monthCount, createdAt: t.toISOString(), nextRun };
    const { modified } = await store.setJSON(`rollup/${prev}`, summary, { onlyIfNew: true });

    // Prune daily keys (quota/<anything>/YYYY-MM-DD) older than KEEP_DAYS. Month keys are kept.
    const cutoff = easternDate(new Date(t.getTime() - KEEP_DAYS * 86400000)).day;
    const { blobs } = await store.list({ prefix: "quota/" });
    let deleted = 0;
    for (const { key } of blobs) {
      const m = /\/(\d{4}-\d{2}-\d{2})$/.exec(key);
      if (m && m[1] < cutoff) { await store.delete(key); deleted++; }
      if (Date.now() - started > 20000) break;      // stay well inside the 30 s limit
    }
    console.log(JSON.stringify({ job: "monthly-rollup", month: prev, wroteSummary: modified, deleted }));
    return new Response(null, { status: 204 });
  };
}

// Real wiring (Not run here):
//   import { getStore } from "@netlify/blobs";
//   export default createHandler({ store: getStore({ name: "quota", consistency: "strong" }) });
export default async (req, context) => {
  const { getStore } = await import("@netlify/blobs");
  return createHandler({ store: getStore({ name: "quota", consistency: "strong" }) })(req, context);
};
