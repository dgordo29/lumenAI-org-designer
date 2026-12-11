# Models, pricing and prompt caching
Source: https://platform.claude.com/docs/en/about-claude/models/overview ,
https://platform.claude.com/docs/en/about-claude/models/choosing-a-model ,
https://platform.claude.com/docs/en/about-claude/pricing ,
https://platform.claude.com/docs/en/build-with-claude/prompt-caching
Retrieved: 2026-12-11

## Current models the crew may use (D-08, D-10)
| | Sonnet 5.5 | Haiku 5.5 | Opus 5.5 |
|---|---|---|---|
| API ID | `claude-sonnet-5-5` | `claude-haiku-5-5` | `claude-opus-5-5` |
| Positioning | "best combination of speed and intelligence" | "high-volume, latency-sensitive tasks such as classification, extraction, and routing" | "long-running agentic coding and knowledge work" |
| Latency | Fast | Fastest | Moderate |
| Thinking | Adaptive | Adaptive | Adaptive (always on) |
| Default effort | `high` | `medium` | `medium` |
| Context / max output | 1M / 128K | 1M / 128K | 1M / 128K |
| Retirement | not sooner than 2027-09-28 | not sooner than 2027-10-07 | not sooner than 2027-09-22 |
The docs also list Claude Fable 5.2 / Mythos models; D-10 forbids them. Never use them.

## Choosing a model (official guidance)
- Criteria: capabilities, speed, cost, and effort ("Tuning effort is often a better lever than
  switching models").
- Efficiency-first: start with Haiku 5.5, test, upgrade only for specific gaps. Capability-first:
  start strong, then lower effort or downgrade with evals.
- Matrix: Sonnet 5.5 for "speed and capability for well-scoped … workloads"; Haiku 5.5 for "the
  lowest latency and price", "subagent tasks".
- Deciding to switch: build benchmark tests for your use case first ("the most important step").

## Prices (USD per million tokens)
| Model | Input | Output | 5-min cache write | 1-h cache write | Cache hit |
|---|---|---|---|---|---|
| Opus 5.5 | 4 | 20 | 5 | 8 | 0.20 |
| Sonnet 5.5 | 2 | 10 | 2.50 | 4 | 0.10 |
| Haiku 5.5, prompt ≤ 100K tokens | 0.10 | 0.50 | 0.125 | 0.20 | 0.01 |
| Haiku 5.5, prompt > 100K tokens | 0.50 | 2.50 | 0.625 | 1 | 0.05 |
- Haiku 5.5 is priced by prompt length per request: all input incl. cache reads/writes.
- Batch API: 50% off input and output (async, not for interactive runs).
- `inference_geo: "us"`: 1.1x on every token category (default global = standard).
- Thinking tokens are output tokens. The newer tokenizer (Claude 4.7+) yields ~30% more tokens
  for the same text than older models — relevant when reusing older token estimates.
- Structured outputs add an injected system prompt (more input tokens).

## Prompt caching
- Automatic (`cache_control` at top level) or explicit breakpoints on blocks.
- Multipliers: 5-min write 1.25x input, 1-h write 2x, hit 0.1x on most models — **0.05x on
  Sonnet 5.5** ($0.10) and Opus 5.5. Break-even: one read (5-min) or two reads (1-h).
- Minimum cacheable prompt: **512 tokens for Sonnet 5.5, Haiku 5.5, Opus 5.5**. Shorter prefixes
  are silently not cached (both cache usage fields 0).
- Usage fields: `cache_creation_input_tokens`, `cache_read_input_tokens`, `input_tokens` (after
  the last breakpoint). Changing effort or `output_config.format` can invalidate the cache.

## What this means for LumenAI
- D-08's model choice fits the docs: Sonnet 5.5 for judgment-heavy steps 1/2/4, Haiku 5.5 for the
  lighter catalog-matching and estimating steps 3/5. Haiku steps cost under 2% of a run.
- `data/pricing.json` should hold exactly these rates (incl. the Haiku >100K tier, which crew
  calls never reach) with the source URL and retrieval date; costs are labeled estimates (D-16).
- Per-run estimate (`examples/03-cost-per-run.mjs`, assumed tokens): **$0.111–$0.283**, single-
  attempt ceiling **$0.314** (every step hitting `max_tokens`). decisions.md says $0.10–$0.25:
  the low end matches; the high end is about 13% low if steps 2 and 4 read 12K–16K input tokens.
  At 30 runs/day that is up to ~$8.50 (ceiling ~$9.43), not $7.50. Use ≥ $0.32/run (plus any
  retry) as the spend-breaker reservation, then replace with measured usage.
- Caching: each crew system prompt is reused only when another run arrives within 5 minutes.
  At ≤ 30 runs/day most requests would pay the 1.25x write with no read, so caching costs more.
  Doc 04's sketch caches the system prompt; measure before keeping it.
- Spend ledger (D-11): compute spend from the response `usage` with `costFromUsage()`, not from
  estimates.
