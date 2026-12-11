---
name: abuse-cost-control
description: "Quotas, global caps, spend ledger, rate limits and input caps that bound Claude spend. Use when building or changing anything that starts a live diagnostic or console call."
user-invocable: false
---
# Abuse and cost control

- Limits (D-11):
  - **3 runs per signed-in user per day** and **30 runs per day across all users**, both resetting at **midnight America/New_York**.
  - A **monthly cap** (D-20): `MONTHLY_RUN_CAP=600` and `MONTHLY_SPEND_CAP_USD=168` (600 runs × $0.28, the high end of the $0.11–$0.28 per-run estimate), plus `DAILY_CAP_USD=10`. All read from env vars; if the run cap changes, the spend cap follows runs × $0.28.
- Charge once at `/api/diagnostic/start`, in order: user, global daily, monthly. Each uses compare-and-swap in Blobs. Roll back earlier charges if a later one refuses.
- Retries (D-27): steps never touch run quotas, so retrying a failed step is free for the user, up to 2 retries per step. If the run still fails because of our error (code, API error or overload, timeout, validation failure after retries), refund the user's charge with a conditional write on `quota/{userId}/{date}`. Input-flag stops and model refusals are not refunded. Global run counters are never refunded.
- Spend ledger: after **every** Claude call, retries included, add the actual cost from `response.usage` × `pricing.json` to `spend/{date}` and `spend/month-{YYYY-MM}`. When `DAILY_CAP_USD` or `MONTHLY_SPEND_CAP_USD` is reached, refuse new runs and stop in-flight retries.
- Netlify rate-limit rules (2 on Free): `/api/diagnostic/start` and `/api/console/login`, per IP.
- Input caps: business description ≤ 6,000 characters; console chat ≤ 20 turns and ≤ 8,000 characters per message; `max_tokens` set on every call.
- The UI shows remaining runs and the reset time; "limit reached" is a friendly message, not an error page.
- Backstop: spend limit on the dedicated Anthropic Console workspace.
- Public visitors get the static sample report (D-15): zero API cost.
