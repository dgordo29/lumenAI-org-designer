// 03-cost-per-run.mjs
//
// What it shows: estimating what ONE diagnostic run (5 crew steps) costs LumenAI in Claude API
// usage, from token counts and the official per-MTok prices. Its numbers are the source of the
// D-20 estimate in docs/decisions.md: $0.11–$0.28 per run (ceiling ~$0.31). The D-42 caps
// (2026-12-12) are dollar caps: diagnostics $5/day and $20/month, 15 runs/day; no monthly run cap.
//
// Two functions:
//   costFromUsage(model, usage, opts)  → USD for one response, from the API's `usage` object
//                                        (input, output, cache write, cache read tokens). Use this
//                                        for the D-42 spend ledger with REAL usage after each call.
//   estimateRun(scenarios)             → low/high per run from assumed token ranges per step,
//                                        plus a ceiling where every step uses its full max_tokens.
//
// Prices: https://platform.claude.com/docs/en/about-claude/pricing (retrieved 2026-12-11), USD/MTok.
//   Sonnet 5.5  $2 in / $10 out; 5-min cache write $2.50, 1-h write $4, cache hit $0.10
//   Haiku 5.5   prompts ≤100K tokens: $0.10 / $0.50, write $0.125 / $0.20, hit $0.01
//               prompts >100K tokens: $0.50 / $2.50, write $0.625 / $1, hit $0.05
//   Opus 5.5    $4 / $20, write $5 / $8, hit $0.20
//   Batch API: 50% off input and output. inference_geo "us": 1.1x on everything.
// Thinking tokens are billed as output tokens and count toward max_tokens.
//
// This is an ESTIMATE tool (D-16). Token ranges below are assumptions, not measurements; replace
// them with p50/p95 usage from the eval set before launch.
//
// Run:  node knowledge/diagnostic-crew-engineer/examples/03-cost-per-run.mjs   (prints the table)
// Verified: node --test 03-cost-per-run.test.mjs → 8 passed, 0 failed; CLI run → low $0.111,
//   high $0.283, ceiling $0.314 per run (D-20: $0.11–$0.28, ~$0.31); D-42: $20/month allows
//   63 runs at the ceiling and 71 at $0.28; 15 × $0.314 = $4.71 <= $5/day. Re-run 2026-12-12
//   (Node 22.23.5) after the D-42 caps. No dependencies.
// Retries (D-27) add whole extra calls to the spend ledger; the per-run range assumes none.

import { fileURLToPath } from 'node:url';

export const PRICES = {
  'claude-sonnet-5-5': { in: 2, out: 10, cw5m: 2.5, cw1h: 4, hit: 0.1 },
  'claude-opus-5-5': { in: 4, out: 20, cw5m: 5, cw1h: 8, hit: 0.2 },
  'claude-haiku-5-5': {
    in: 0.1, out: 0.5, cw5m: 0.125, cw1h: 0.2, hit: 0.01,
    longContext: { thresholdTokens: 100_000, in: 0.5, out: 2.5, cw5m: 0.625, cw1h: 1, hit: 0.05 },
  },
};

/** USD for one Messages API response. `usage` uses the API field names. */
export function costFromUsage(model, usage, { batch = false, usOnly = false } = {}) {
  if (/fable|mythos/i.test(model)) throw new Error('Fable/Mythos models are not allowed (D-10)');
  const base = PRICES[model];
  if (!base) throw new Error(`No price for model ${model}`);
  const input = usage.input_tokens ?? 0;
  const output = usage.output_tokens ?? 0;
  const read = usage.cache_read_input_tokens ?? 0;
  const write1h = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const write5m = (usage.cache_creation_input_tokens ?? 0) - write1h;
  // Haiku 5.5 is priced by prompt length: all input tokens incl. cache reads and writes.
  const promptTokens = input + read + write5m + write1h;
  const p = base.longContext && promptTokens > base.longContext.thresholdTokens ? base.longContext : base;
  let usd = (input * p.in + output * p.out + write5m * p.cw5m + write1h * p.cw1h + read * p.hit) / 1e6;
  if (batch) usd *= 0.5;
  if (usOnly) usd *= 1.1;
  return usd;
}

// Assumed token ranges per step (ESTIMATES). Input = system prompt + schema + the structured-
// outputs system prompt the API injects + inputs from earlier steps. Output = thinking + JSON.
export const CREW_SCENARIOS = [
  { step: 1, name: 'Process Archaeologist', model: 'claude-sonnet-5-5', maxTokens: 8000, input: [3000, 6000], output: [2500, 7000] },
  { step: 2, name: 'Org Designer', model: 'claude-sonnet-5-5', maxTokens: 8000, input: [6000, 12000], output: [2500, 7000] },
  { step: 3, name: 'Connector Architect', model: 'claude-haiku-5-5', maxTokens: 4000, input: [4000, 9000], output: [1200, 3000] },
  { step: 4, name: 'Approval Officer', model: 'claude-sonnet-5-5', maxTokens: 8000, input: [8000, 16000], output: [2500, 7000] },
  { step: 5, name: 'Unit Economist', model: 'claude-haiku-5-5', maxTokens: 4000, input: [6000, 14000], output: [1200, 3000] },
];

export function estimateRun(scenarios = CREW_SCENARIOS) {
  const rows = scenarios.map((s) => ({
    ...s,
    low: costFromUsage(s.model, { input_tokens: s.input[0], output_tokens: s.output[0] }),
    high: costFromUsage(s.model, { input_tokens: s.input[1], output_tokens: s.output[1] }),
    // Single attempt, output capped by max_tokens: the most one call can cost at the high input.
    ceiling: costFromUsage(s.model, { input_tokens: s.input[1], output_tokens: s.maxTokens }),
  }));
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  return { rows, low: sum('low'), high: sum('high'), ceiling: sum('ceiling') };
}

/** D-42 caps (2026-12-12): dollar caps bind; returns how many runs each cap allows at a per-run cost. */
export const PER_RUN_ESTIMATE_USD = { low: 0.11, high: 0.28 };
export const DIAG_CAPS = { dailyUsd: 5, monthlyUsd: 20, globalDailyRuns: 15, userDailyRuns: 3 };
export function runsAllowed(perRunUsd, caps = DIAG_CAPS) {
  return { perMonth: Math.floor(caps.monthlyUsd / perRunUsd), perDayBySpend: Math.floor(caps.dailyUsd / perRunUsd),
           dailyRunsFitSpend: caps.globalDailyRuns * perRunUsd <= caps.dailyUsd };
}

/** Break-even for caching a prefix of `tokens` on `model` with a 5-minute write. */
export function cacheBreakEven(model, tokens, reads) {
  const p = PRICES[model];
  const uncached = (reads + 1) * tokens * p.in / 1e6;
  const cached = (tokens * p.cw5m + reads * tokens * p.hit) / 1e6;
  return { uncached, cached, saves: cached < uncached };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = estimateRun();
  const f = (n) => `$${n.toFixed(4)}`;
  console.log('ESTIMATE: Claude API cost of one diagnostic run (assumed token ranges, official prices 2026-12-11)\n');
  console.log('step  model              in tokens      out tokens     low       high      ceiling(max_tokens)');
  for (const x of r.rows) {
    console.log(`${x.step}     ${x.model.padEnd(18)} ${`${x.input[0]}-${x.input[1]}`.padEnd(14)} ${`${x.output[0]}-${x.output[1]}`.padEnd(14)} ${f(x.low)}   ${f(x.high)}   ${f(x.ceiling)}`);
  }
  console.log(`\nper run: low ${f(r.low)}  high ${f(r.high)}  single-attempt ceiling ${f(r.ceiling)}`);
  console.log('decisions.md (D-20) estimate: $0.11–$0.28 per run; at 15 runs/day (D-42): $1.65–$4.20');
  for (const [label, usd] of [['low', r.low], ['high', r.high], ['ceiling', r.ceiling]]) {
    const a = runsAllowed(usd);
    console.log(`D-42 at ${label} ${f(usd)}: $20/month allows ${a.perMonth} runs; 15/day fits $5/day: ${a.dailyRunsFitSpend}`);
  }
  const c = cacheBreakEven('claude-sonnet-5-5', 1500, 0);
  console.log(`caching a 1,500-token Sonnet prefix with no reuse inside 5 min: ${f(c.cached)} vs ${f(c.uncached)} uncached (costs more)`);
}
