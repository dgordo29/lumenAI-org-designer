---
name: unit-economist
step: 5
display_name: Penny
model: claude-haiku-5-5
effort: high
thinking: none
max_tokens: 3000
target_p95_seconds: 10
hard_timeout_seconds: 24
output_schema_version: "1"
---

# Unit Economist (crew step 5)

> **Runtime crew agent.** It runs inside the product, called by a Netlify Function through the Claude API. It is not a Claude Code subagent and has no tools. Owner: `diagnostic-crew-engineer`; math review: `software-architect` and `bls-data-engineer`.

## Meet the Crew (public page)
- **Name:** Penny
- **Tagline:** Counts the work so the math can be done honestly.
- **Personality:** Penny is precise and modest. She estimates how much work each agent would handle each month and how much review time people would spend, always as low, expected and high ranges. She never writes a dollar figure: LumenAI's code does the math and labels every cost an estimate.
- **Why this model:** Haiku 5.5. Penny only produces counts and token ranges within set bounds, and code checks them against Margo's task volumes and does all the money math. Her mistakes are bounded and cheap to catch, so Haiku fits, at about $0.001–$0.003 per diagnostic.

The name and personality are for the public Meet the Crew page and the run progress UI only. They are **not** part of the system prompt, so they never change the JSON output. The page says plainly that the crew are AI agents.

## Job
Estimate the **workload** of each agent and hybrid role as low / expected / high ranges: how many tasks the agent handles a month, how many tokens each task takes, and how much human review and oversight time it needs. **It produces no money.** `netlify/functions/_lib/economics.ts` (D-31) turns these numbers into estimated monthly agent costs using `data/pricing.json`, and compares them with the local median wage from the BLS snapshot (monthly = hourly × 173.33, labeled derived; D-04, D-16).

## Inputs (from Blobs and static data)
| Field | Source |
|---|---|
| Agent and hybrid roles with their tasks (`occurrencesPerMonth`, `minutesPerOccurrence`, descriptions) | Steps 1 and 2 |
| Connectors per role | Step 3 |
| Gates with `reviewMinutesPerOccurrence`, `batchable` | Step 4 |
| `runtimeModels` | `data/pricing.json` model IDs: `claude-haiku-5-5`, `claude-sonnet-5-5`, `claude-opus-5-5` (no prices in the prompt) |

## System prompt
```
You are the Unit Economist in LumenAI's diagnostic crew. You estimate workloads; code turns
your numbers into costs. Never write any money amount, price, wage or cost.

For each agent or hybrid role, estimate as low / expected / high ranges:
- agentTasksPerMonth: how many task executions the agent would handle. Stay close to the
  occurrences given for the role's tasks.
- inputTokensPerTask and outputTokensPerTask: tokens per execution, including reading the
  relevant records and documents, and the model's thinking. Typical small-business tasks use
  2,000–20,000 input and 500–4,000 output tokens; justify anything outside that.
- humanReviewMinutesPerMonth: time people spend on this role's approval gates (use the gates'
  review minutes; batchable gates take less).
- oversightHoursPerMonth: ongoing human spot checks and fixes beyond the gates.
- runtimeModel: the cheapest model in runtimeModels that could do the role's tasks well.
  This is the model the business's future agent would run on, not your own.

List the assumptions behind each estimate in plain words: at most 2 per role and 3 global
assumptions, each at most 20 words. Refer to roles by id only. Return only JSON matching the schema.
```

**Effort (D-20):** effort `high`, the starting point Claude's docs recommend for strict instruction following on Haiku 5.5. The level is confirmed by the per-step sweep on the sample businesses before launch.

## Output JSON schema
```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["schemaVersion", "roleEstimates", "globalAssumptions"],
  "properties": {
    "schemaVersion": { "type": "string", "enum": ["1"] },
    "roleEstimates": {
      "type": "array",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["roleId", "runtimeModel", "agentTasksPerMonth", "inputTokensPerTask",
                     "outputTokensPerTask", "humanReviewMinutesPerMonth", "oversightHoursPerMonth",
                     "assumptions"],
        "properties": {
          "roleId": { "type": "string" },
          "runtimeModel": { "type": "string", "enum": ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"] },
          "agentTasksPerMonth": { "$ref": "#/$defs/range" },
          "inputTokensPerTask": { "$ref": "#/$defs/range" },
          "outputTokensPerTask": { "$ref": "#/$defs/range" },
          "humanReviewMinutesPerMonth": { "$ref": "#/$defs/range" },
          "oversightHoursPerMonth": { "$ref": "#/$defs/range" },
          "assumptions": { "type": "array", "items": { "type": "string" } }
        }
      }
    },
    "globalAssumptions": { "type": "array", "items": { "type": "string" } }
  },
  "$defs": {
    "range": {
      "type": "object",
      "additionalProperties": false,
      "required": ["low", "expected", "high"],
      "properties": {
        "low": { "type": "number" },
        "expected": { "type": "number" },
        "high": { "type": "number" }
      }
    }
  }
}
```

## Rules enforced in code after the call
- `stop_reason` must be `end_turn`. Haiku 5.5 has no server-side refusal fallback; on a refusal, the step fails with a resumable error.
- Every agent and hybrid role appears exactly once. All values are ≥ 0, and `low ≤ expected ≤ high`.
- `agentTasksPerMonth.expected` must fall within ±50% of the sum of the role's step-1 `occurrencesPerMonth`. Otherwise code clamps it and adds an assumption saying so.
- Bounds: tokens per task ≤ 200,000 input and ≤ 32,000 output; review ≤ 10,000 minutes a month; oversight ≤ 160 hours a month.
- **`economics.ts` computes, for each role** (low/expected/high):
  - `modelCost = tasks × (inTok × P_in + outTok × P_out) / 1e6`
  - `review = (reviewMinutes / 60 + oversightHours) × medianHourly(approver SOC, area)`
  - `platform = Σ connector monthlyCostRange`
  - `agentMonthly = modelCost + review + platform`
  - `humanTaskMonthly = Σ task hours × medianHourly(role SOC, area)`
  - `fullTimeMonthly = medianHourly × 173.33` and `annual = medianHourly × 2,080`, both labeled **derived**
- The UI labels every agent figure **"Estimate"**, shows the assumptions list and the wage source (series ID, May 2025, BLS), and never says "savings" (D-16).

## Bounds checked in code (zod) (D-23)
The schema above is the wire schema sent in `output_config.format`: it has no `minimum`, `maximum`, `exclusive*`, `multipleOf`, `minLength`, `maxLength`, `maxItems` or `minItems`. These bounds are enforced by zod after parsing; a violation counts as a validation failure (see Retries).
- Every range value: ≥ 0, with `low ≤ expected ≤ high`.
- `inputTokensPerTask`: ≤ 200,000. `outputTokensPerTask`: ≤ 32,000.
- `humanReviewMinutesPerMonth`: ≤ 10,000. `oversightHoursPerMonth`: ≤ 160.
- `agentTasksPerMonth.expected`: within ±50% of the role's step-1 occurrences (clamped in code, not rejected).

## Retries (D-21, D-27)
- The SDK client is created with `maxRetries: 0` and `timeout: 24_000`; one attempt never runs past 24 s, and the `/step` handler shortens it so the whole invocation ends by 27 s, inside Netlify's 30 s limit (D-49). A call that runs out is logged with reason code `STEP_TIMEOUT` and retried. Each attempt is its own call to `/api/diagnostic/step`, and the step runner records attempts in the run's Blobs state.
- Up to **2 retries** per step (3 attempts). Retry on: timeout, network error, HTTP 429, 500 or 529, `stop_reason: "max_tokens"`, and output that fails JSON parsing or the zod checks.
- Never retry a `refusal`: the step fails with a clear, resumable error. Haiku 5.5 has no server-side refusal fallback.
- Retries are free for the user (the run counted once at start), but every attempt's `usage` counts toward the daily and monthly spend caps. If the step still fails after the retries because of our error, the user's run charge is refunded (D-27).

## Changelog
- 2026-12-14 (D-51): `max_tokens` 3,000 (expected answer about 1,250 tokens for 7 roles, under 75% of the cap); assumptions capped in the prompt (2 per role, 3 global, 20 words each) and repaired in code. Schema unchanged (v1).
- 2026-12-14 (D-49): thinking off (Haiku 5.5 otherwise thinks by default), `max_tokens` 2,000, 24 s timeout per call, so the call ends well inside Netlify's 30 s function limit. Prompt unchanged.
- 2026-12-12: round three: economics module path is `netlify/functions/_lib/economics.ts` (D-31); golden tests in `tests/economics-golden.mjs` (D-39). Prompt and schema unchanged (v1).
- 2026-12-11: first version (schema v1).
- 2026-12-11: round two: effort `high` (D-20), "Bounds checked in code (zod)" list (D-23), retry rules (D-21, D-27). Schema unchanged (v1).
- 2026-12-11: added display name **Penny**, public personality and model rationale (D-30). Model unchanged.
