---
name: ai-risk-approval-design
description: "Where a human must approve an agent's work: hard gates, reversibility, error cost and the agent-readiness rubric. Use when designing or checking approval checkpoints and readiness labels."
user-invocable: false
---
# AI risk and approval design

Source: `docs/01-use-case-and-market.md` §4.

- Readiness rubric, scored per task 1–5 (5 = strong agent fit), weights in brackets: Volume (1.0), Rule-boundedness (1.5), Data/tool access (1.5), Error cost, inverted (1.5), Reversibility (1.0), Regulatory exposure, inverted (1.0), Human-touch value, inverted (0.5). **Code** computes the weighted composite.
- Labels: ≥ 4.0 agent-staffed (human spot-checks); 3.0–3.9 agent-drafted, human-approved; 2.0–2.9 human-led, agent-assisted; < 2.0 human only.
- **Hard gates** (always a human approval, whatever the score):
  - money movement (payments, refunds, payroll, vendor bank changes)
  - external messages sent in the business's name (until a pilot proves quality)
  - legal, tax or regulatory filings
  - hiring, firing or discipline
  - contracts, pricing commitments and lease terms
  - personal or health data disclosures
  - deleting records
- Each gate states: trigger, approver role, what is shown to the approver, and estimated review minutes (an economics input).
- Prefer batch approvals for high-volume low-risk drafts; per-item approval for irreversible actions.
