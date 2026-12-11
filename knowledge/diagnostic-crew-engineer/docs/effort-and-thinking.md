# Effort parameter and thinking (Sonnet 5.5, Haiku 5.5)
Source: https://platform.claude.com/docs/en/build-with-claude/effort ,
https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-sonnet-5-5
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-20

## The parameter
- Messages API: `output_config.effort` on the request. Omitted → the model's default.
- Levels: `max`, `xhigh`, `high`, `medium`, `low`. All five exist on Sonnet 5.5, Haiku 5.5 and
  Opus 5.5. (`adaptive` is a thinking mode, not an effort value.)
- Effort affects **all** output tokens: thinking, text, tool calls. Lower effort = fewer and
  terser tokens and lower latency, with some capability loss.
- Defaults: `high` on most models, including **Sonnet 5.5**; `medium` on **Haiku 5.5** and Opus 5.5.
- Docs' best practice: set effort explicitly, use `low` for speed-sensitive or simple tasks,
  test on your own evals, keep top-level effort constant within a cached conversation (changing it
  can invalidate the prompt cache).

## Per-model guidance
**Sonnet 5.5**
- Levels are recalibrated vs Sonnet 5: run a fresh effort sweep on your evals.
- Start at `high` unless the work is agentic or latency-sensitive; for chat/latency-sensitive
  work start at `medium` or `low`.
- Thinking counts toward `max_tokens` even when not returned; size `max_tokens` for thinking + reply.
- Thinking can't be `disabled` on Sonnet 5.5 (Models API: `disabled.supported: false`). The
  lowest setting is `thinking: {"type": "between_tools"}` (accepted at `high` or below; 400 at
  `xhigh`/`max`). Without tools it means "answer without thinking first".
- Asking the model in the prompt to think less does not reliably reduce thinking; lower effort.

**Reasoning tasks with JSON output (Sonnet 5.5)** — directly relevant to the crew:
- On tasks needing a few steps of working out (applying a rule, ranking, totaling), the model
  "often answers without thinking first, particularly at `low` and `medium` effort", and with
  structured outputs it can only work things out in thinking, so accuracy can drop.
- Fixes: add "Think the problem through before you answer." to the end of the system prompt
  (with adaptive thinking); or use `xhigh`. Don't use `between_tools` for these requests.
- At `low`/`medium` with structured outputs the model occasionally thinks until `max_tokens`;
  treat `max_tokens` as failed and retry (LumenAI: up to 2 retries per step, D-21/D-27).

**Haiku 5.5**
- Start with `medium` for most work. `low` is cheapest/fastest for chat, short tool tasks and
  simple high-volume requests. "In long agent prompts, the model is more likely to skip a search,
  stop early, or skip a check at `low`." Use `high` for knowledge work and strict instruction following.
- `thinking: {"type": "disabled"}` is allowed at `high` or below (400 at `xhigh`/`max`).

## What this means for LumenAI
- Resolved by D-20: every crew step now runs at `high`, the documented starting point for
  Sonnet 5.5 and for strict instruction following on Haiku 5.5 (the earlier D-08 values `low`/`medium`
  were below it). Sonnet steps 1, 2 and 4 also use adaptive thinking and end their system prompt with
  "Think the problem through before you answer."; the crew specs carry both.
- Before launch, run an effort sweep per step on the sample businesses (eval set), one variable at a
  time, and record the chosen level and its p95 in decisions.md. Higher effort means more output
  tokens, so re-measure cost as well as latency; a step that can't hold p95 ≤ 30 s moves to a
  background function (D-09).
- Haiku steps 3 and 5: the eval set should still include rule-following checks (≤ 6 connectors,
  every role covered, cheapest model).
- Keep `max_tokens` (8,000 / 4,000) as the per-attempt spend ceiling; it also caps thinking.
  `examples/03-cost-per-run.mjs` computes the resulting ceiling per run.
- Don't send `thinking: {type: "disabled"}` to Sonnet 5.5 (400).
