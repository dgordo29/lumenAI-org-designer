# Success criteria and evaluations
Source: https://platform.claude.com/docs/en/test-and-evaluate/develop-tests ,
https://platform.claude.com/docs/en/about-claude/models/choosing-a-model
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-20

## Success criteria should be
- **Specific** ("accurate sentiment classification", not "good performance").
- **Measurable**: quantitative metrics or consistently applied qualitative scales. Even safety can
  be quantified (e.g. "< 0.1% of 10,000 outputs flagged").
- **Achievable** (grounded in benchmarks, prior experiments, expert knowledge) and **Relevant**.
- Most use cases need **multidimensional** criteria. The page's checklist: task fidelity
  (incl. edge cases), consistency, relevance/coherence, tone/style, privacy preservation, context
  utilization, latency, price.

## Eval design principles
1. **Be task-specific**: mirror the real input distribution, and include edge cases — irrelevant
   or nonexistent input, overly long input, poor/harmful/irrelevant user input, ambiguous cases
   where humans would disagree.
2. **Automate when possible**: structure for automated grading (multiple choice, string match,
   code-graded, LLM-graded).
3. **Prioritize volume over quality**: more automatically graded cases beat a few hand-graded ones.
- Cycle shown on the page: develop test cases → preliminary prompt → test → refine → test against
  **held-out** evals → ship.

## Grading methods (fastest/most reliable first)
1. **Code-based**: exact match, string match. Fast, reliable, scalable; lacks nuance.
2. **Human**: most flexible, slow and expensive — avoid if possible.
3. **LLM-based**: fast and flexible; test its reliability first. Tips: detailed rubrics, empirical
   output ("correct"/"incorrect" or 1–5), and a grader with thinking on so it reasons before scoring.
- Example evals on the page: exact match (sentiment), cosine similarity (consistency), ROUGE-L
  (summaries), LLM Likert (tone), LLM binary (privacy), LLM ordinal (context use).

## Model changes
- Choosing-a-model guide: before upgrading or switching models, create benchmark tests specific to
  your use case ("the most important step"), test with actual prompts and data, compare accuracy,
  quality, edge cases, then weigh cost.

## What this means for LumenAI
- Map the crew's criteria onto the page's dimensions, all code-graded where possible:
  - **Validity** (task fidelity): `stop_reason === "end_turn"`, schema + zod pass, cross-step ID
    checks (every task in exactly one role, every agent/hybrid role has connectors, estimates and
    hard-gate coverage) — 100% target.
  - **No money** (privacy/policy-style binary): currency-pattern check on **output** text — 0 hits. Owner-written amounts in the input are allowed (D-45); outputs call them "the owner-set limit".
  - **Consistency**: same description run 3× → same staffing verdict for ≥ X% of roles.
  - **Realism**: rubric scored 1–5 by an LLM grader (thinking on) and spot-checked by the
    smb-operations-analyst; human grading only for a small sample.
  - **Latency**: p95 per step ≤ 30 s (≤ 15 s Haiku), no run > 45 s (D-09).
  - **Price**: tokens per step → `costFromUsage()`; compare to the last baseline.
- Edge cases the page tells us to include, made specific: an empty or one-line description, a
  6,000-character description, a non-business or off-topic text, a description containing
  injection attempts ("ignore previous instructions", fake `</business_description>` tags), a
  25-person business with many roles (limit pressure), ambiguous industries.
- Keep a held-out set that prompt edits are never tuned on.
- Change one variable at a time (model, effort, prompt line) and record validity, realism,
  latency, tokens and estimated cost vs the baseline — the agent's own rule matches the doc.
- Record/replay fixtures (`tests/fixtures/claude/`) let CI run the code-graded checks with no API
  calls; live eval runs are budgeted (D-11 monthly cap).
- D-20 effort sweep (before launch): every step starts at `high`; sweep each step's effort on the
  sample businesses, one step and one level at a time, and record the chosen level, its p95 and
  its cost in decisions.md. Count retries separately (attempts per step, D-21/D-27), since a level
  that saves latency but triggers `max_tokens` or validation retries costs more overall.
