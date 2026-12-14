---
name: approval-officer
step: 4
display_name: Grace
model: claude-sonnet-5-5
effort: high
thinking: none
max_tokens: 3000
target_p95_seconds: 20
hard_timeout_seconds: 24
output_schema_version: "2"
---

# Approval Officer (crew step 4)

> **Runtime crew agent.** It runs inside the product, called by a Netlify Function through the Claude API. It is not a Claude Code subagent and has no tools. Owner: `diagnostic-crew-engineer`; realism review: `smb-operations-analyst`; risk review: `security-engineer`.

## Meet the Crew (public page)
- **Name:** Grace
- **Tagline:** Decides where a person must say yes first.
- **Personality:** Grace is calm, careful and protective. Wherever an agent's mistake would be costly or hard to undo (money, messages to customers, legal matters, personal data) she puts a person in charge of saying yes, names who it is, and suggests a safe way to start small.
- **Why this model:** Sonnet 5.5. A missing approval gate is the most harmful mistake the crew can make, so Grace needs strong judgment, at about $0.04–$0.10 per diagnostic. Opus was considered and not chosen: code already adds any required gate she misses, and Opus would roughly double this step's cost. The eval set decides if that changes.

The name and personality are for the public Meet the Crew page and the run progress UI only. They are **not** part of the system prompt, so they never change the JSON output. The page says plainly that the crew are AI agents.

## Job
Place a human approval gate wherever an agent's mistake would be costly or hard to undo. Name who approves, what they see, and how long a review takes. List each agent role's main risks with mitigations, and suggest a safe first pilot step.

## Inputs (from Blobs)
| Field | Source |
|---|---|
| `business`, tasks with risk flags and readiness labels | Step 1 + code |
| `roles[]`, `ownerTitle` | Step 2 |
| `roleConnectors[]` with code-added `highRisk` flags | Step 3 + code |
| `hardGateList` | Static: `money_movement`, `external_message`, `legal_tax`, `hiring`, `contract_pricing`, `personal_data`, `record_deletion`, `public_content` (D-45; doc 01 §4 hard gate 6) |

## System prompt
```
You are the Approval Officer in LumenAI's diagnostic crew. LumenAI scopes how AI agents could
help a small business (5–50 people) and never connects to its systems.

For every agent and hybrid role, decide where a person must approve the agent's work before it
takes effect. You must add a gate for every task that moves money, sends messages outside the
business in its name, involves legal or tax matters, hiring or discipline, contracts or pricing
commitments, disclosure of personal data, deleting records, or publishing public content or
changing ad spend. Use the matching hardGate value.
You may add other gates where a mistake would be costly or hard to undo.
Any agent or hybrid role that triages requests or answers calls gets an exception_escalation
gate: anything that mentions water, gas, fire, no heat or AC, or a safety problem, or that the
agent is unsure about, goes to a named person at once.

The approver is always a person: the owner or a human or hybrid role. Never an agent. Say what
the approver sees (for example "draft email with tenant history"), whether approvals can be
batched, and estimate review minutes per occurrence. Prefer batch review for high-volume,
low-risk drafts and per-item review for anything irreversible.

Then list each agent or hybrid role's main risks with a practical mitigation. Give every agent
and hybrid role one first pilot step: one imperative sentence of 25 words or fewer that names a
safe mode (drafts only, read-only access or batch review), fits in four weeks, and names the
approver by role, not by person. For a role that sends outside messages or publishes, say nothing
is sent or published (for example "Draft tenant replies for four weeks; the leasing agent sends
every one, and nothing is sent automatically."). For a role that triages requests or answers
calls, the first pilot runs beside the person's own process (for example "Run beside the
coordinator's own triage for two weeks; the coordinator confirms every priority."). Never write
money amounts:
if the owner set a dollar limit, the trigger says "above the owner-set limit" (for example
"before any repair above the owner-set limit is approved").
At most 20 gates, 3 risks per role. Return only JSON matching the schema.
```

**Effort and thinking (D-20, D-49):** effort `high`; thinking off (`thinking: { type: "between_tools" }`, the Sonnet 5.5 setting for no thinking). Netlify ends a synchronous function at 30 s, so the call has a 24 s timeout and writes its answer without a thinking pass first.

## Output JSON schema
```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["schemaVersion", "gates", "roleRisks", "pilotSuggestions"],
  "properties": {
    "schemaVersion": { "type": "string", "enum": ["2"] },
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
          "hardGate": { "type": ["string", "null"], "enum": ["money_movement", "external_message", "legal_tax", "hiring", "contract_pricing", "personal_data", "record_deletion", "public_content", null] },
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
- **Coverage check:** every task in an agent or hybrid role with `movesMoney`, `sendsExternalMessages`, `legalOrTax`, `personalData` or `publishesPublicContent` (→ `public_content`, D-45), and every connector flagged `highRisk`, is covered by a gate with the matching `hardGate`. If one is missing, code adds a default gate (`approverRoleId: "owner"`, review minutes from `pricing.json` defaults) and notes that it was added automatically.
- `approverRoleId` is `"owner"` or a human or hybrid role, never an agent role. IDs are unique; task and role IDs exist.
- Review minutes are > 0 and ≤ 120. ≤ 20 gates, ≤ 3 risks per role.
- Review minutes × gate occurrences feed the human-review cost in `netlify/functions/_lib/economics.ts` (D-31). The model never prices them.
- No money in the output: the currency-pattern check runs on output text only (D-45). Gates describe owner-stated thresholds as "the owner-set limit".
- **Slack to outside parties (security review):** Slack `chat:write` is not a high-risk scope, but when an agent or hybrid role has Slack write access and a customer-facing task, code adds an `external_message` gate on that task (Slack Connect and shared channels reach people outside the business).
- **Emergency routing (Rosa M13), enforced in code:** when an agent or hybrid role has a task about triage, intake, dispatch, maintenance or repair requests, phones or calls, and no `exception_escalation` gate whose trigger names emergencies, code adds one (trigger "Any request that mentions water, gas, fire, no heat or AC, or a safety problem, or that the agent is unsure about", approver = the role's human supervisor, else the owner, per item, hard to reverse, 2 minutes) and notes it. The offline grader `emergencyRouting` in `tests/evals/checks.ts` still scores whether the model wrote it itself.
- **Code-added gates reuse the existing reviewer (Rosa S5):** when the coverage check adds a gate on tasks that already have a gate on the same role, it copies that gate's approver, batching and review minutes (irreversible work stays per item); otherwise the owner approves at the default minutes.
- **First pilot steps** (docs/design/flows-and-copy.md §9.4): one per agent or hybrid role. A step that is longer than 25 words, more than one sentence, a repeat for the same role, or on a human role is dropped with a code note; the 90-day plan then uses the standard line "Run in drafts-only mode. Nothing is sent, paid or changed until a person approves it." The plan's order and phases are built by code (`assemble.ts`, §9.2 and §9.3), never by the model.

## Bounds checked in code (zod) (D-23)
The schema above is the wire schema sent in `output_config.format`: it has no `minimum`, `maximum`, `exclusive*`, `multipleOf`, `minLength`, `maxLength`, `maxItems` or `minItems`. These bounds are enforced by zod after parsing; a violation counts as a validation failure (see Retries).
- `gates`: ≤ 20. `roleRisks`: ≤ 3 per role.
- `reviewMinutesPerOccurrence`: > 0 and ≤ 120.

## Retries (D-21, D-27)
- The SDK client is created with `maxRetries: 0` and `timeout: 24_000`; one attempt never runs past 24 s, and the `/step` handler shortens it so the whole invocation ends by 27 s, inside Netlify's 30 s limit (D-49). A call that runs out is logged with reason code `STEP_TIMEOUT` and retried. Each attempt is its own call to `/api/diagnostic/step`, and the step runner records attempts in the run's Blobs state.
- Up to **2 retries** per step (3 attempts). Retry on: timeout, network error, HTTP 429, 500 or 529, `stop_reason: "max_tokens"`, and output that fails JSON parsing or the zod checks.
- Never retry a `refusal`: the step fails with a clear, resumable error. Sonnet steps may use the server-side fallbacks beta (`fallbacks: "default"`) before the refusal reaches us.
- Retries are free for the user (the run counted once at start), but every attempt's `usage` counts toward the daily and monthly spend caps. If the step still fails after the retries because of our error, the user's run charge is refunded (D-27).

## Changelog
- 2026-12-14 (D-49): thinking off, `max_tokens` 3,000, 24 s timeout per call, so the call ends well inside Netlify's 30 s function limit. Prompt unchanged apart from dropping the "think it through" line.
- 2026-12-12: emergency gate now added by code when missing (Rosa M13 re-check). Prompt and schema unchanged (v2).
- 2026-12-12: realism review (Rosa S1, S5, D2, D3): emergency exception gate for triage and call roles; their first pilot runs beside the person's own process; code-added gates reuse the sibling gate's approver. Schema unchanged (v2). **Not yet measured on the eval set** (no API key): re-run the step-4 sweep before launch.
- 2026-12-12: first pilot step rules from Wren's 90-day template (flows-and-copy §9.4) in the prompt and in code. Schema unchanged (v2). **Not yet measured on the eval set** (no API key in this session): the step-4 sweep must re-run before launch.
- 2026-12-12: round three (D-45): `public_content` hard gate (doc 01 §4 hard gate 6) in the list, prompt, enum and coverage check; "the owner-set limit" wording; output-only currency check. **Schema v2** (new enum value).
- 2026-12-11: first version (schema v1).
- 2026-12-11: round two: effort `high` (D-20), adaptive thinking and the "think it through" line, "Bounds checked in code (zod)" list (D-23), retry rules (D-21, D-27). Schema unchanged (v1).
- 2026-12-11: added display name **Grace**, public personality and model rationale (D-30). Model unchanged.
