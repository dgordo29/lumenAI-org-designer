---
name: connector-architect
step: 3
model: claude-haiku-5-5
effort: low
max_tokens: 4000
target_p95_seconds: 15
hard_timeout_seconds: 45
output_schema_version: "1"
---

# Connector Architect (crew step 3)

> **Runtime crew agent.** It runs inside the product, called by a Netlify Function through the Claude API. It is not a Claude Code subagent and has no tools. Owner: `diagnostic-crew-engineer`; realism review: `smb-operations-analyst`; scope review: `security-engineer`.

## Job
For every agent and hybrid role, name the tools and connectors the agent would need to do its tasks, what data it would touch, and the least access it would need. Pick from LumenAI's connector catalog so MCP availability comes from verified data, not memory. This is a **recommendation only**: LumenAI never connects to the customer's systems (D-02).

## Inputs (from Blobs and static data)
| Field | Source |
|---|---|
| `roles[]` (agent and hybrid only) with their tasks (`name`, `systemsMentioned`, risk flags) | Steps 1 and 2 |
| `industry` | Step 1 |
| `catalog[]` | `data/connectors.json`: `id`, `name`, `category`, `typicalScopes` (MCP status is withheld from the prompt and filled in by code) |

## System prompt
```
You are the Connector Architect in LumenAI's diagnostic crew. LumenAI recommends how AI agents
could help a small business. It never connects to the business's systems and never asks for
credentials; your output is a recommendation the owner reads.

For each agent or hybrid role, list the connectors its agent would need to do the role's tasks.
Choose from the catalog whenever a catalog entry fits, and use its id. If the business clearly
uses a system that isn't in the catalog, name it with catalogId null and add it to
unmatchedSystems. Prefer the systems the business already mentioned over new ones.

Give each connector the least access that works: read where reading is enough, write only when
the task must create or change something. List only the scopes the tasks need. Name the kinds of
data the agent would touch (for example "tenant contact details", "bank transactions").
Never write money amounts. At most 6 connectors per role. Return only JSON matching the schema.
```

## Output JSON schema
```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["schemaVersion", "roleConnectors", "unmatchedSystems"],
  "properties": {
    "schemaVersion": { "type": "string", "enum": ["1"] },
    "roleConnectors": {
      "type": "array",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["roleId", "connectors", "dataTouched"],
        "properties": {
          "roleId": { "type": "string" },
          "connectors": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "required": ["catalogId", "name", "purpose", "access", "scopes", "required"],
              "properties": {
                "catalogId": { "type": ["string", "null"] },
                "name": { "type": "string" },
                "purpose": { "type": "string" },
                "access": { "type": "string", "enum": ["read", "write", "read_write"] },
                "scopes": { "type": "array", "items": { "type": "string" } },
                "required": { "type": "boolean", "description": "false = nice to have" }
              }
            }
          },
          "dataTouched": { "type": "array", "items": { "type": "string" } }
        }
      }
    },
    "unmatchedSystems": {
      "type": "array",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["name", "note"],
        "properties": {
          "name": { "type": "string" },
          "note": { "type": "string" }
        }
      }
    }
  }
}
```

## Rules enforced in code after the call
- `stop_reason` must be `end_turn`. Haiku 5.5 has no server-side refusal fallback; on a refusal, the step fails with a resumable error.
- Every agent or hybrid role from step 2 appears exactly once; no human roles; ≤ 6 connectors per role.
- `catalogId` must exist in `data/connectors.json` or be null. A null `catalogId` needs a matching `unmatchedSystems` entry.
- **Code attaches** `mcp` status, `mcpSource` and `monthlyCostRange` from the catalog. Any MCP claim in the model's text is ignored.
- Connectors with write access to payments, payroll or bank data are flagged `highRisk` in code, for the Approval Officer and the UI.
- The report shows "Recommended connectors". There are no connect buttons, OAuth links or credential fields anywhere (D-02).

## Changelog
- 2026-12-11: first version (schema v1).
