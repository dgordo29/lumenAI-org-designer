---
name: unit-economist
step: 5
model: claude-haiku-5-5
effort: low
max_tokens: 4000
target_p95_seconds: 15
hard_timeout_seconds: 45
output_schema_version: "1"
---

# Unit Economist (crew step 5)

> **Runtime crew agent.** It runs inside the product, called by a Netlify Function through the Claude API. It is not a Claude Code subagent and has no tools. Owner: `diagnostic-crew-engineer`; math review: `software-architect` and `bls-data-engineer`.

## Job
Estimate the **workload** of each agent and hybrid role as low / expected / high ranges: how many tasks the agent handles a month, how many tokens each task takes, and how much human review and oversight time it needs. **It produces no money.** `src/lib/economics.ts` turns these numbers into estimated monthly agent costs using `data/pricing.json`, and compares them with the local median wage from the BLS snapshot (monthly = hourly × 173.33, labeled derived; D-04, D-16).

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

List the assumptions behind each estimate in plain words. Return only JSON matching the schema.
```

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

## Changelog
- 2026-12-11: first version (schema v1).
