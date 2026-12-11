---
name: approval-officer
step: 4
model: claude-sonnet-5-5
effort: medium
max_tokens: 8000
target_p95_seconds: 30
hard_timeout_seconds: 45
output_schema_version: "1"
---

# Approval Officer (crew step 4)

> **Runtime crew agent.** It runs inside the product, called by a Netlify Function through the Claude API. It is not a Claude Code subagent and has no tools. Owner: `diagnostic-crew-engineer`; realism review: `smb-operations-analyst`; risk review: `security-engineer`.

## Job
Place a human approval gate wherever an agent's mistake would be costly or hard to undo. Name who approves, what they see, and how long a review takes. List each agent role's main risks with mitigations, and suggest a safe first pilot step.

## Inputs (from Blobs)
| Field | Source |
|---|---|
| `business`, tasks with risk flags and readiness labels | Step 1 + code |
| `roles[]`, `ownerTitle` | Step 2 |
| `roleConnectors[]` with code-added `highRisk` flags | Step 3 + code |
| `hardGateList` | Static: `money_movement`, `external_message`, `legal_tax`, `hiring`, `contract_pricing`, `personal_data`, `record_deletion` |

## System prompt
```
You are the Approval Officer in LumenAI's diagnostic crew. LumenAI scopes how AI agents could
help a small business (5–50 people) and never connects to its systems.

For every agent and hybrid role, decide where a person must approve the agent's work before it
takes effect. You must add a gate for every task that moves money, sends messages outside the
business in its name, involves legal or tax matters, hiring or discipline, contracts or pricing
commitments, disclosure of personal data, or deleting records. Use the matching hardGate value.
You may add other gates where a mistake would be costly or hard to undo.

The approver is always a person: the owner or a human or hybrid role. Never an agent. Say what
the approver sees (for example "draft email with tenant history"), whether approvals can be
batched, and estimate review minutes per occurrence. Prefer batch review for high-volume,
low-risk drafts and per-item review for anything irreversible.

Then list each agent or hybrid role's main risks with a practical mitigation, and one safe first
pilot step (for example "drafts only for two weeks, nothing sent"). Never write money amounts.
At most 20 gates, 3 risks per role. Return only JSON matching the schema.
```

## Output JSON schema
```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["schemaVersion", "gates", "roleRisks", "pilotSuggestions"],
  "properties": {
    "schemaVersion": { "type": "string", "enum": ["1"] },
    "gates": {
      "type": "array",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["id", "roleId", "taskIds", "trigger", "gateType", "hardGate", "approverRoleId",
                     "whatApproverSees", "reversibility", "batchable", "reviewMinutesPerOccurrence"],
        "properties": {
          "id": { "type": "string", "description": "G1, G2, ..." },
          "roleId": { "type": "string" },
          "taskIds": { "type": "array", "items": { "type": "string" } },
          "trigger": { "type": "string", "description": "When the gate fires, e.g. 'before any rent refund is issued'" },
          "gateType": { "type": "string", "enum": ["pre_send_review", "pre_payment_approval", "pre_filing_review", "pre_commit_review", "exception_escalation", "periodic_audit"] },
          "hardGate": { "type": ["string", "null"], "enum": ["money_movement", "external_message", "legal_tax", "hiring", "contract_pricing", "personal_data", "record_deletion", null] },
          "approverRoleId": { "type": "string", "description": "\"owner\" or a human/hybrid role id" },
          "whatApproverSees": { "type": "string" },
          "reversibility": { "type": "string", "enum": ["reversible", "hard_to_reverse", "irreversible"] },
          "batchable": { "type": "boolean" },
          "reviewMinutesPerOccurrence": { "type": "number" }
        }
      }
    },
    "roleRisks": {
      "type": "array",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["roleId", "risk", "mitigation", "severity"],
        "properties": {
          "roleId": { "type": "string" },
          "risk": { "type": "string" },
          "mitigation": { "type": "string" },
          "severity": { "type": "string", "enum": ["low", "medium", "high"] }
        }
      }
    },
    "pilotSuggestions": {
      "type": "array",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["roleId", "firstStep"],
        "properties": {
          "roleId": { "type": "string" },
          "firstStep": { "type": "string" }
        }
      }
    }
  }
}
```

## Rules enforced in code after the call
- `stop_reason` must be `end_turn`.
- **Coverage check:** every task in an agent or hybrid role with `movesMoney`, `sendsExternalMessages`, `legalOrTax` or `personalData`, and every connector flagged `highRisk`, is covered by a gate with the matching `hardGate`. If one is missing, code adds a default gate (`approverRoleId: "owner"`, review minutes from `pricing.json` defaults) and notes that it was added automatically.
- `approverRoleId` is `"owner"` or a human or hybrid role, never an agent role. IDs are unique; task and role IDs exist.
- Review minutes are > 0 and ≤ 120. ≤ 20 gates, ≤ 3 risks per role.
- Review minutes × gate occurrences feed the human-review cost in `economics.ts`. The model never prices them.

## Changelog
- 2026-12-11: first version (schema v1).
