---
name: abuse-cost-control
description: "Quotas, global caps, spend ledger, rate limits and input caps that bound Claude spend. Use when building or changing anything that starts a live diagnostic or console call."
user-invocable: false
---
# Abuse and cost control

- Limits (D-11):
  - **3 runs per signed-in user per day** and **30 runs per day across all users**, both resetting at **midnight America/New_York**.
  - A **monthly cap** (`MONTHLY_RUN_CAP`, `MONTHLY_SPEND_CAP_USD`; defaults 600 and $150 until the owner confirms).
- Charge once at `/api/diagnostic/start`, in order: user, global daily, monthly. Each uses compare-and-swap in Blobs. Roll back earlier charges if a later one refuses. Steps never touch quotas, so retries are free.
- Spend ledger: after each Claude call, add the actual cost from `response.usage` × `pricing.json` to `spend/{date}` and `spend/month-{YYYY-MM}`.
- Netlify rate-limit rules (2 on Free): `/api/diagnostic/start` and `/api/console/login`, per IP.
- Input caps: business description ≤ 6,000 characters; console chat ≤ 20 turns and ≤ 8,000 characters per message; `max_tokens` set on every call.
- The UI shows remaining runs and the reset time; "limit reached" is a friendly message, not an error page.
- Backstop: spend limit on the dedicated Anthropic Console workspace.
- Public visitors get the static sample report (D-15): zero API cost.
