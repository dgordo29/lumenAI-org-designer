---
name: connector-architect
step: 3
display_name: Bridget
model: claude-haiku-5-5
effort: high
thinking: none
max_tokens: 4500
target_p95_seconds: 12
hard_timeout_seconds: 24
output_schema_version: "1"
---

# Connector Architect (crew step 3)

> **Runtime crew agent.** It runs inside the product, called by a Netlify Function through the Claude API. It is not a Claude Code subagent and has no tools. Owner: `diagnostic-crew-engineer`; realism review: `smb-operations-analyst`; scope review: `security-engineer`.

## Meet the Crew (public page)
- **Name:** Bridget
- **Tagline:** Names the tools each agent would need, and no more.
- **Personality:** Bridget is practical and a little frugal. For each agent role she picks the tools it would need from LumenAI's catalog, asks for the least access that works, and lists what data it would touch. She recommends; she never connects anything.
- **Why this model:** Haiku 5.5. Bridget picks from a fixed catalog with clear rules, and code overwrites tool availability from the catalog and flags risky write access, so her mistakes are cheap to catch. Haiku costs about $0.001–$0.002 per diagnostic, against roughly $0.02–$0.05 on Sonnet.

The name and personality are for the public Meet the Crew page and the run progress UI only. They are **not** part of the system prompt, so they never change the JSON output. The page says plainly that the crew are AI agents.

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
Never say whether a system has an MCP server, an official API or an integration: code adds
that from the catalog, and an unverified system is shown as "unknown". An accounting system is
not a tenant ledger: name the property management system for tenant balances when one is
mentioned. Never write money amounts.
Keep it short: at most 3 connectors per role and 3 scopes per connector; purpose at most 10
words; at most 3 dataTouched items of up to 5 words; at most 4 unmatchedSystems, each note at
most 12 words. Refer to roles by id only. Return only JSON matching the schema.
```

**Effort (D-20):** effort `high`, the starting point Claude's docs recommend for strict instruction following on Haiku 5.5. The level is confirmed by the per-step sweep on the sample businesses before launch.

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
- **Code attaches** `mcp` status, `mcpSource` and `monthlyCostRange` from the catalog. Any MCP claim in the model's text is ignored (Rosa's mistake 7). A system with `catalogId: null`, or a catalog entry whose status is not verified (for example AppFolio until someone checks it), is shown with status **"unknown"** and no price.
- Connectors with write access to payments, payroll or bank data are flagged `highRisk` in code, for the Approval Officer and the UI. This includes QuickBooks scopes that create or send payments, bills, invoices or refunds, and any property-management write scope that posts tenant charges or payments (Rosa's mistake 6). Any scope listed in the catalog's `highRiskScopes` is high-risk even with read access: QuickBooks' full `com.intuit.quickbooks.accounting` scope (it can move money), Gmail `gmail.compose` and Twilio `messages:send` (they can send outside the business). Step 4 then forces the matching hard gate: `money_movement` for money scopes, `external_message` for email, messaging, phone and email-marketing systems.
- The report shows "Recommended connectors". There are no connect buttons, OAuth links or credential fields anywhere (D-02).

## Bounds checked in code (zod) (D-23)
The schema above is the wire schema sent in `output_config.format`: it has no `minimum`, `maximum`, `exclusive*`, `multipleOf`, `minLength`, `maxLength`, `maxItems` or `minItems`. These bounds are enforced by zod after parsing; a violation counts as a validation failure (see Retries).
- `connectors` per role: ≤ 6.

## Retries (D-21, D-27)
- The SDK client is created with `maxRetries: 0` and `timeout: 24_000`; one attempt never runs past 24 s, and the `/step` handler shortens it so the whole invocation ends by 27 s, inside Netlify's 30 s limit (D-49). A call that runs out is logged with reason code `STEP_TIMEOUT` and retried. Each attempt is its own call to `/api/diagnostic/step`, and the step runner records attempts in the run's Blobs state.
- Up to **2 retries** per step (3 attempts). Retry on: timeout, network error, HTTP 429, 500 or 529, `stop_reason: "max_tokens"`, and output that fails JSON parsing or the zod checks.
- Never retry a `refusal`: the step fails with a clear, resumable error. Haiku 5.5 has no server-side refusal fallback.
- Retries are free for the user (the run counted once at start), but every attempt's `usage` counts toward the daily and monthly spend caps. If the step still fails after the retries because of our error, the user's run charge is refunded (D-27).

## Changelog
- 2026-12-14 (D-51): `max_tokens` 4,500 (live answers reached about 1,600 of 2,000 tokens), target p95 12 s; size caps in the prompt (at most 3 connectors per role and 3 scopes each, purpose at most 10 words, at most 3 data items of 5 words, at most 4 unmatched systems with notes of 12 words), so the brokerage at those caps needs about 3,000 tokens, under 75% of 4,500. Code repairs only clear overshoots (6 connectors, 6 scopes, 25-word purpose). At 237 tokens a second a full 4,500 tokens still ends in about 22 s. Schema unchanged (v1).
- 2026-12-14 (D-49): thinking off (Haiku 5.5 otherwise thinks by default), `max_tokens` 2,000, 24 s timeout per call, so the call ends well inside Netlify's 30 s function limit. Prompt unchanged.
- 2026-12-12: security review W3-06: QuickBooks full accounting scope, Gmail compose and Twilio send are catalog high-risk scopes; outward-message systems map to the `external_message` hard gate. Code and catalog only; prompt and schema unchanged (v1).
- 2026-12-12: round three (D-46): MCP status always from the catalog, "unknown" when unverified; QuickBooks and property-management payment write scopes flagged `highRisk`; accounting system is not a tenant ledger. Schema unchanged (v1).
- 2026-12-11: first version (schema v1).
- 2026-12-11: round two: effort `high` (D-20), "Bounds checked in code (zod)" list (D-23), retry rules (D-21, D-27). Schema unchanged (v1).
- 2026-12-11: added display name **Bridget**, public personality and model rationale (D-30). Model unchanged.
