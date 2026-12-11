# Example: a well-formed handoff and the orchestrator's routing decision

What this shows: an expert's end-of-task handoff in the required format (Done / Checks / Needs / Open questions), followed by how the orchestrator reads it, routes each "Needs" item to the right expert with a self-contained brief, sends a decision conflict to the owner instead of into the plan, and runs independent follow-ups in parallel. Why it's good: the handoff is specific (files, commands, results), the "Needs" items name what the next expert must receive, and the routing respects the review pairs and decisions.

## Part A: handoff from diagnostic-crew-engineer (task T5 in example 01)

- **Done:**
  - Ran the real five-step crew once, offline, on `evals/businesses/bayside-keys.md` (smb-operations-analyst's description). Saved the five step outputs to `crew/fixtures/bayside-keys/step-1.json` … `step-5.json`.
  - Models per D-08: steps 1, 2, 4 on `claude-sonnet-5-5`; steps 3 and 5 on `claude-haiku-5-5`.
- **Checks:**
  - All five outputs pass their zod schemas (`npm test -- crew-schemas` → 5 passed).
  - `stop_reason` was `end_turn` for every step; no `refusal`, no `max_tokens`.
  - Step timings: 21 s, 26 s, 9 s, 24 s, 8 s — all under the D-09 targets.
  - Step 5 returns workload and token ranges only; no dollar figures (code does the money math).
- **Needs:**
  1. **smb-operations-analyst:** realism review of steps 2 and 4 against the 5 checks in the eval file. Note: step 2 marks the receptionist role "agent" (phone + walk-ins); I think that is too aggressive for a front desk with walk-in tenants.
  2. **bls-data-engineer:** compute costs into `site/sample/report.json` from `step-5.json` and the snapshot rows for area `0045300`. SOCs used: 11-9141, 43-4171, 43-3031, 43-6014, 49-9071, 41-9022, 43-9061.
- **Open questions:**
  - Step 2 suggests showing the Florida statewide wage when a metro cell is suppressed. Should the sample show statewide figures (labeled), or omit those roles' wage comparison? (D-06 covers fallback *sources*, not this display choice.)
  - I could also add a "live re-run" button on the sample page so visitors can see the crew work. *(Proposal.)*

## Part B: the orchestrator's routing decision

**1. Check the handoff.** All four sections present; checks have commands and results; outputs are files, not pasted JSON. Accept.

**2. Check against decisions.**
- The "live re-run button" on `/sample` breaks **D-15** (no API call for the sample) and would bypass the **D-11** quotas for visitors who aren't signed in. Decisions are fixed, so it is **not** added to the plan; it goes to the owner only as a note ("a request was raised and declined because of D-15/D-11; no action needed unless you want to change D-15").
- The statewide-wage display is a real owner choice not covered by D-06 → **decision needed** in the next status report.

**3. Route the "Needs" (both inputs are ready → launch both in the same turn).**

> **Brief to smb-operations-analyst** — Goal: realism review of the Bayside Keys sample crew output before it ships on the public page (D-15). Files: `crew/fixtures/bayside-keys/step-2.json`, `step-4.json`; your checks in `evals/businesses/bayside-keys.md`. Settled: models and schemas pass; don't change prompts in this task. Specific concern from the crew engineer: receptionist marked "agent" despite walk-in tenants. Output: a pass/fail per check and any verdicts to change, with reasons. End with the handoff format.

> **Brief to bls-data-engineer** — Goal: build `site/sample/report.json` with `economics.ts`. Files: `crew/fixtures/bayside-keys/step-5.json`, snapshot rows for area `0045300`, schema from software-architect (`src/lib/schemas/sample-report.ts`). Settled: D-04 formulas, every cost labeled Estimate with assumptions (D-16), ranges only. Hold the roles with suppressed metro cells until the owner answers the statewide question; leave them with `wage: null` and a reason. Acceptance: golden tests pass; schema validates. Review: software-architect. End with the handoff format.

**4. Sequencing after these return.**
- If smb-operations-analyst changes a verdict (e.g. receptionist → hybrid), route it back to **diagnostic-crew-engineer** (resume the same subagent with `SendMessage` so it keeps context) to re-run steps 2–5, then back to bls-data-engineer. The crew pair (crew engineer + smb-ops) must both sign off before the JSON is regenerated.
- When `report.json` lands: software-architect reviews the cost math (required pair), frontend-engineer swaps the fixture for the real file, then qa-engineer signs off.

**5. Status to the owner.**
Done: the crew ran on the sample business; all checks passed. In progress: realism review, cost computation. Blocked: costs for roles whose Tampa wage is suppressed. Decision needed: show Florida statewide wages (labeled lower fidelity) for those roles, or leave their cost comparison out?

Verified: handoff format checked against the "Handoff format" section of `.claude/agents/orchestrator.md`; decisions cited checked against `docs/decisions.md` (D-04, D-06, D-08, D-09, D-11, D-15, D-16); review pairs against `docs/expert-roster.md`, 2026-12-11. File paths under `crew/fixtures/`, `evals/` and `src/lib/schemas/` are illustrative (they don't exist yet in the repo), and the timings and test counts are made up for the example. Not executable.
