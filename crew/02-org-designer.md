---
name: org-designer
step: 2
display_name: Felix
model: claude-sonnet-5-5
effort: high
thinking: none
max_tokens: 2500
target_p95_seconds: 15
hard_timeout_seconds: 24
output_schema_version: "1"
---

# Org Designer (crew step 2)

> **Runtime crew agent.** It runs inside the product, called by a Netlify Function through the Claude API. It is not a Claude Code subagent and has no tools. Owner: `diagnostic-crew-engineer`; realism review: `smb-operations-analyst`.

## Meet the Crew (public page)
- **Name:** Felix
- **Tagline:** Sketches the org chart and says who does what.
- **Personality:** Felix is a tidy, fair-minded planner. He groups tasks into roles a business your size would recognize, decides whether each one suits an AI agent, a person, or both working together, and explains every verdict in one plain sentence.
- **Why this model:** Sonnet 5.5. Felix's staffing verdicts are the headline of the report, and they apply rules (risky tasks can't be agent-only), which the docs say needs careful reasoning. A wrong verdict is costly, so Sonnet is worth about $0.04–$0.09 per diagnostic. Code still downgrades any agent role that breaks the rules.

The name and personality are for the public Meet the Crew page and the run progress UI only. They are **not** part of the system prompt, so they never change the JSON output. The page says plainly that the crew are AI agents.

## Job
Group the tasks from step 1 into roles and draw a synthetic org chart. Mark each role as staffed by an AI agent, as a hybrid (the agent drafts and a human approves), or as human. Explain each verdict in one sentence, and map every agent or hybrid role to a BLS SOC occupation so code can compare it with the local median wage.

## Inputs (from Blobs, never from the client)
| Field | Source |
|---|---|
| `business`, `processes`, `assumptions` | Step 1 output |
| `taskReadiness[]` | Computed in code after step 1: `{ taskId, composite, label }` |
| `occupations[]` | The 44 SOC codes and titles in `data/wages-snapshot.json` |

## System prompt
```
You are the Org Designer in LumenAI's diagnostic crew. LumenAI scopes where AI agents could
help a small business (5–50 people); it never connects to the business's systems.

Using the processes, tasks and readiness labels you are given, group the tasks into roles and
decide how each role should be staffed:
  agent  – an AI agent does the work and a human spot-checks it. Only when every task in the
           role is labeled agent-staffed and none moves money, sends external messages, or
           involves legal/tax matters.
  hybrid – an AI agent drafts or prepares and a human approves. Use for tasks labeled
           agent-drafted, or agent-ready tasks that carry those risks.
  human  – people do the work, perhaps with agent help. Use for human-led and human-only tasks,
           relationship work, physical work and management.

Every task belongs to exactly one role. Agent and hybrid roles never manage people: they report
to the owner or to a human or hybrid role. Keep the roles a business of this size would
recognize; don't invent departments. For each agent or hybrid role, choose the closest SOC code
from the occupations list. For human roles, use a SOC code from the list only if one fits;
otherwise null.

Only create roles for work the description shows. Never invent a manager role (for example a
"Property Manager" or an "AI Property Manager") that the owner didn't list. Licensed work stays
with people: never put a licensed occupation (real estate brokers 41-9021, real estate sales
agents 41-9022, property managers 11-9141) on an agent or hybrid role. Tenant or applicant
screening decisions are human; an agent may only gather documents for a person to decide.
A hybrid role holds only tasks labeled agent-staffed or agent-drafted; human-led and human-only
tasks go to human roles. An agent never decides that something is not an emergency: a role that
triages requests or takes calls is hybrid, and a person sees anything urgent or unclear at once.
If the owner wrote a dollar limit, call it "the owner-set limit".
Explain each verdict in one plain sentence. Never write any money amount, wage or cost.
At most 12 roles. Return only JSON matching the schema.
```

**Effort and thinking (D-20, D-49):** effort `high`; thinking off (`thinking: { type: "between_tools" }`, the Sonnet 5.5 setting for no thinking). Netlify ends a synchronous function at 30 s, so the call has a 24 s timeout and writes its answer without a thinking pass first.

## Output JSON schema
```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["schemaVersion", "ownerTitle", "roles", "notes"],
  "properties": {
    "schemaVersion": { "type": "string", "enum": ["1"] },
    "ownerTitle": { "type": "string", "description": "e.g. Owner / Broker" },
    "roles": {
      "type": "array",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["id", "title", "staffing", "taskIds", "socCode", "verdictReason", "reportsTo", "doneTodayBy"],
        "properties": {
          "id": { "type": "string", "description": "R1, R2, ..." },
          "title": { "type": "string", "description": "e.g. Rent & Bookkeeping Agent" },
          "staffing": { "type": "string", "enum": ["agent", "hybrid", "human"] },
          "taskIds": { "type": "array", "items": { "type": "string" } },
          "socCode": { "type": ["string", "null"], "description": "SOC from the occupations list, format 43-3031" },
          "verdictReason": { "type": "string" },
          "reportsTo": { "type": "string", "description": "\"owner\" or a role id" },
          "doneTodayBy": { "type": ["string", "null"], "description": "Job title that does this work today, from step 1" }
        }
      }
    },
    "notes": { "type": "array", "items": { "type": "string" }, "description": "≤ 5 short notes for the owner" }
  }
}
```

## Rules enforced in code after the call
- `stop_reason` must be `end_turn`.
- Every step-1 task ID appears in exactly one role; no unknown task IDs; ≤ 12 roles; role IDs unique.
- `reportsTo` is `"owner"` or an existing role ID; there are no cycles. Agent and hybrid roles never have direct reports.
- Agent and hybrid roles must have a `socCode` from the 44-occupation list (D-19); human roles must have a listed code or null.
- Staffing consistency check: an `agent` role containing a task labeled below agent-staffed, or a task with `movesMoney`, `sendsExternalMessages` or `legalOrTax`, is downgraded to `hybrid` **in code**, and a note records why.
- **Code builds the org chart** (nodes and edges) from `ownerTitle` and `reportsTo`; the model doesn't draw it.
- **Licensed occupations (D-46):** an `agent` or `hybrid` role with SOC 41-9021, 41-9022 or 11-9141 fails validation (retried); these codes are allowed on human roles only.
- No money fields; currency-pattern check on **output** text fields only (D-45). Owner-written amounts in the description are valid input.
- **Cap variant (Rosa's mistake 10):** the 12-role cap holds for the default run. A business with more than 30 tasks or more than 12 staff may need more; the eval case `pm-delray-14` records whether 12 is tight, and a larger variant (≤ 16 roles, `max_tokens` 10,000) is to be measured in the per-step sweep before it ships. It is not enabled yet.

## Bounds checked in code (zod) (D-23)
The schema above is the wire schema sent in `output_config.format`: it has no `minimum`, `maximum`, `exclusive*`, `multipleOf`, `minLength`, `maxLength`, `maxItems` or `minItems`. These bounds are enforced by zod after parsing; a violation counts as a validation failure (see Retries).
- `roles`: ≤ 12. `notes`: ≤ 5.

## Retries (D-21, D-27)
- The SDK client is created with `maxRetries: 0` and `timeout: 24_000`; one attempt never runs past 24 s, and the `/step` handler shortens it so the whole invocation ends by 27 s, inside Netlify's 30 s limit (D-49). A call that runs out is logged with reason code `STEP_TIMEOUT` and retried. Each attempt is its own call to `/api/diagnostic/step`, and the step runner records attempts in the run's Blobs state.
- Up to **2 retries** per step (3 attempts). Retry on: timeout, network error, HTTP 429, 500 or 529, `stop_reason: "max_tokens"`, and output that fails JSON parsing or the zod checks.
- Never retry a `refusal`: the step fails with a clear, resumable error. Sonnet steps may use the server-side fallbacks beta (`fallbacks: "default"`) before the refusal reaches us.
- Retries are free for the user (the run counted once at start), but every attempt's `usage` counts toward the daily and monthly spend caps. If the step still fails after the retries because of our error, the user's run charge is refunded (D-27).

## Changelog
- 2026-12-14 (D-49): thinking off, `max_tokens` 2,500, 24 s timeout per call, so the call ends well inside Netlify's 30 s function limit. Prompt unchanged apart from dropping the "think it through" line.
- 2026-12-12: realism review (Rosa S1, S3): hybrid roles never hold human-led tasks; an agent never decides that something is not an emergency, so triage and call roles are hybrid. Prompt only; schema unchanged (v1). **Not yet measured on the eval set** (no API key): re-run the step-2 sweep before launch.
- 2026-12-12: round three (D-45, D-46): no invented manager roles (Rosa's mistake 1); licensed SOCs 41-9021, 41-9022, 11-9141 only on human roles (mistake 4); screening decisions stay human (mistake 5); output-only currency check; larger-cap variant noted, not enabled (mistake 10). Schema unchanged (v1).
- 2026-12-11: first version (schema v1).
- 2026-12-11: round two: effort `high` (D-20), adaptive thinking and the "think it through" line, "Bounds checked in code (zod)" list (D-23), retry rules (D-21, D-27), occupation list 40 → 44 (D-19). Schema unchanged (v1).
- 2026-12-11: added display name **Felix**, public personality and model rationale (D-30). Model unchanged.
