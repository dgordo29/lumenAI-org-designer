---
name: llm-evaluation
description: "Evaluate crew and agent outputs: eval sets, rubrics, record/replay fixtures, latency and cost tracking, budgeted live runs. Use when testing prompts or models, or before changing a crew step."
user-invocable: false
---
# LLM evaluation

- Eval set: `tests/evals/businesses/*.json`, about 20 business descriptions of 5–50 people across industries (property management, dental, HVAC, salon, law office, e-commerce, restaurant, landscaping, accounting firm, nonprofit…). Include messy, vague and injection-laced cases. The smb-operations-analyst owns realism.
- Rubric per run (scored 0/1 or 1–5):
  - schema-valid
  - IDs consistent
  - roles plausible for the size
  - SOC codes valid and in the snapshot
  - approval gates on money movement, external messages, legal/tax, hiring and refunds
  - connectors realistic, MCP status from the catalog
  - no dollar figures from the model
  - assumptions stated
- Record p50/p95 latency, input/output tokens and estimated cost per step. Fail if p95 > 30 s or any run > 45 s (D-09).
- Effort sweep (D-20): before launch, test each step's effort on the sample businesses, one variable at a time, starting from `high`; re-measure latency and cost (higher effort uses more output tokens) and record the chosen level and p95 in `docs/decisions.md`. Target cost per run: $0.11–$0.28.
- CI never calls the real API. It replays recorded fixtures (`tests/fixtures/claude/`). Live evals run nightly or on demand within a fixed budget.
- Compare against the previous baseline before accepting any prompt or model change; keep results in `tests/evals/results/`.
