---
name: abuse-cost-control
description: "Quotas, global caps, spend ledger, rate limits and input caps that bound Claude spend. Use when building or changing anything that starts a live diagnostic or console call."
user-invocable: false
---
# Abuse and cost control

- Limits (D-42, 2026-12-12; supersede the D-11/D-20 numbers):
  - **3 runs per signed-in user per day** and **15 runs per day across all users**, resetting at **midnight America/New_York**.
  - Diagnostics spend: **$5 a day, $20 a month** (`DIAG_DAILY_SPEND_CAP_USD`, `DIAG_MONTHLY_SPEND_CAP_USD`). Console chat: **$3 a day, $10 a month** (`CONSOLE_DAILY_SPEND_CAP_USD`, `CONSOLE_MONTHLY_SPEND_CAP_USD`). No monthly run cap: at $0.28–$0.31 worst case, $20 is about 64–71 runs, so the dollar cap binds first.
- Charge once at `/api/diagnostic/start` (D-43): the Supabase function `claim_diagnostic_run` counts the user's and everyone's runs for the Eastern date and inserts the row in one transaction (advisory lock). It is called only from functions with `SUPABASE_SECRET_KEY`.
- Retries (D-27, D-35): step attempts are claimed in Blobs before each Claude call (max 3 per step), so retries and Netlify's background auto-retries can't add calls. If the run still fails because of our error, `refund_diagnostic_run` stops it counting for the user; it still counts globally. Input-flag stops and model refusals are not refunded.
- Spend ledgers (Blobs): after **every** Claude call, retries included, add `response.usage` × `pricing.json` to `spend/diag/{date}` or `spend/console/{date}` and the month totals. When a cap is reached, refuse new runs or chat turns and stop in-flight retries.
- Netlify rate-limit rules (2 on Free): `/api/diagnostic/start` and `/api/console/chat`, per IP (D-40).
- Input caps: business description 80–6,000 characters; console chat ≤ 20 turns, ≤ 8,000 characters per message, ≤ 60,000 in total (D-48); `max_tokens` set on every call.
- The UI shows remaining runs and the reset time; "limit reached" is a friendly message, not an error page.
- Backstop: two Anthropic Console workspaces with their own keys (D-41): diagnostics with a monthly limit just above $20, console just above $10.
- Public visitors get the static sample report (D-15): zero API cost.
