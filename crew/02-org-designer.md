---
name: org-designer
step: 2
model: claude-sonnet-5-5
effort: medium
max_tokens: 8000
target_p95_seconds: 30
hard_timeout_seconds: 45
output_schema_version: "1"
---

# Org Designer (crew step 2)

> **Runtime crew agent.** It runs inside the product, called by a Netlify Function through the Claude API. It is not a Claude Code subagent and has no tools. Owner: `diagnostic-crew-engineer`; realism review: `smb-operations-analyst`.

## Job
Group the tasks from step 1 into roles and draw a synthetic org chart. Mark each role as staffed by an AI agent, as a hybrid (the agent drafts and a human approves), or as human. Explain each verdict in one sentence, and map every agent or hybrid role to a BLS SOC occupation so code can compare it with the local median wage.

## Inputs (from Blobs, never from the client)
| Field | Source |
|---|---|
| `business`, `processes`, `assumptions` | Step 1 output |
| `taskReadiness[]` | Computed in code after step 1: `{ taskId, composite, label }` |
| `occupations[]` | The 40 SOC codes and titles in `data/wages-snapshot.json` |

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

Explain each verdict in one plain sentence. Never write any money amount, wage or cost.
At most 12 roles. Return only JSON matching the schema.
```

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
- Agent and hybrid roles must have a `socCode` from the 40-occupation list; human roles must have a listed code or null.
- Staffing consistency check: an `agent` role containing a task labeled below agent-staffed, or a task with `movesMoney`, `sendsExternalMessages` or `legalOrTax`, is downgraded to `hybrid` **in code**, and a note records why.
- **Code builds the org chart** (nodes and edges) from `ownerTitle` and `reportsTo`; the model doesn't draw it.
- No money fields; currency-pattern check on text fields.

## Changelog
- 2026-12-11: first version (schema v1).
