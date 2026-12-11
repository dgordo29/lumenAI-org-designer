# Effort parameter and thinking (Sonnet 5.5, Haiku 5.5)
Source: https://platform.claude.com/docs/en/build-with-claude/effort ,
https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-sonnet-5-5
Retrieved: 2026-12-11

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
  treat `max_tokens` as failed and retry.

**Haiku 5.5**
- Start with `medium` for most work. `low` is cheapest/fastest for chat, short tool tasks and
  simple high-volume requests. "In long agent prompts, the model is more likely to skip a search,
  stop early, or skip a check at `low`." Use `high` for knowledge work and strict instruction following.
- `thinking: {"type": "disabled"}` is allowed at `high` or below (400 at `xhigh`/`max`).

## What this means for LumenAI
- D-08 sets steps 1/3/5 to `low` and steps 2/4 to `medium`. Those are allowed values and match the
  docs' advice for latency-sensitive work, and they help the p95 ≤ 30 s target (D-09). They are
  **below the documented starting points** (Sonnet 5.5 `high`, Haiku 5.5 `medium`), so the
  diagnostic-crew-engineer must confirm quality with an effort sweep on the eval set — change one
  variable at a time.
- Steps 2 and 4 apply rules (staffing rules, hard-gate coverage) and return structured JSON:
  exactly the "reasoning tasks with JSON output" case. Try appending "Think the problem through
  before you answer." to those system prompts and measure accuracy vs latency.
- Haiku steps 3 and 5 at `low`: the "skips a check at low" warning applies to long prompts; the
  crew prompts are short, but the eval set should include rule-following checks (≤ 6 connectors,
  every role covered, cheapest model) and compare `low` vs `medium`.
- Keep `max_tokens` (8,000 / 4,000) as the per-attempt spend ceiling; it also caps thinking.
  `examples/03-cost-per-run.mjs` computes the resulting ceiling per run.
- Don't send `thinking: {type: "disabled"}` to Sonnet 5.5 (400).
