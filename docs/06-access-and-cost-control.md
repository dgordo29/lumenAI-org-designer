# 06 — Access and Cost Control

> **Owner decisions in [decisions.md](decisions.md) override this doc** wherever they differ. This doc keeps the research and the options considered.

> **Round three (2026-12-12): D-40 to D-43 apply.** Caps are now 3 runs per user per day, **15 runs a day** across all users, diagnostics **$5/day and $20/month**, console **$3/day and $10/month**, and no monthly run cap (D-42). Run counts live in the Supabase `diagnostic_runs` table, written only by functions with `SUPABASE_SECRET_KEY`; Blobs keeps the spend ledgers (D-43). Sign-in is email + password and Google. The sections below are updated; the auth design is in [08-auth-and-roles.md](08-auth-and-roles.md).

> Status: research / design proposal, verified 2026-12-11. Companion to [04-architecture.md](./04-architecture.md). Facts link to sources in [§6](#6-sources). Numbers marked **(derived)** are my own arithmetic.

Goal: anyone can see what the tool produces, but only signed-in users can spend API money. That spend is bounded **per user, per IP, per day and per month**, and every bound is enforced server-side.

```mermaid
flowchart TD
  V[Visitor] -->|no account| S[Static sample report<br/>site/sample/report.json<br/>0 API calls]
  V -->|signs in| A[Supabase Auth session<br/>Bearer access token]
  A --> R{POST /api/diagnostic/start}
  R -->|Netlify rateLimit per IP| RL[429 if over window]
  R --> C1{origin + JSON + length checks}
  C1 --> C2{diagnostics spend breaker:<br/>today < $5 and month < $20?}
  C2 -->|no| X1[503 'busy, try tomorrow']
  C2 --> C3{claim_diagnostic_run in Supabase:<br/>user today < 3 and all users today < 15?<br/>one transaction, Eastern day}
  C3 -->|no| X2[429 'daily limit reached']
  C3 --> OK[201 runId → 5 steps]
  OK --> L[each API call, retries included, adds actual<br/>usage cost to spend ledger]
  L --> F{run failed from our error?}
  F -->|yes| RF[refund the user's daily charge<br/>global run counters not refunded]
```

---

## 1. Public visitors: pre-run sample report

- Ship `site/sample/report.json` (D-15, D-48): a full `Report` (doc 04 §3.5) for a hypothetical 14-person Tampa property management company ("Bayside Keys Property Management", decision D-15), generated once by the real pipeline and committed. A snapshot test keeps it in step with the code.
- The landing page renders it with the same components as a live report, labelled "Sample report — sign in to run your own".
- Nothing on the public path calls a function. Static assets are served from the CDN and precached by the service worker, so cost is close to zero.

---

## 2. Sign-in for "signed-in users": Supabase Auth (decision D-07)

The owner chose **Supabase Auth**, not Netlify Identity. Netlify Identity is still supported (its 2025 deprecation was reversed on 2026-02-19), and Clerk was also considered; see the git history of this doc for that comparison.

| Item | Detail | Source |
|---|---|---|
| Browser client | `@supabase/supabase-js` with `SUPABASE_URL` and the **publishable key**. Both are public by design. The secret key (`SUPABASE_SECRET_KEY`) is never shipped; it exists only in Netlify Function env vars to write `diagnostic_runs` (D-41, D-43), and Supabase refuses secret keys from browsers. | [API keys](https://supabase.com/docs/guides/getting-started/api-keys) |
| Sign-in methods | **Email + password** (sign up with confirmation, sign in, sign out, forgot password) and **Continue with Google** (`signInWithOAuth({ provider: 'google' })`), per D-43. Supabase stores the password hashes; we store none. | [Passwords](https://supabase.com/docs/guides/auth/passwords), D-43 |
| Server-side check | Every function call sends `Authorization: Bearer <access_token>`. The function calls `supabase.auth.getClaims(token)`, which verifies the JWT against the project's JWKS (`/auth/v1/.well-known/jwks.json`) when asymmetric signing keys are on. The user ID is `claims.sub`. | [getClaims](https://supabase.com/docs/reference/javascript/auth-getclaims), [signing keys](https://supabase.com/docs/guides/auth/signing-keys) |
| Signing keys | Turn on **asymmetric JWT signing keys**. With a legacy HS256 shared secret, verification needs a round trip to the Auth server. | [signing keys](https://supabase.com/docs/guides/auth/signing-keys) |
| Free plan | 50,000 MAU. **Free projects pause after 7 days of low activity**, and nobody can sign in while a project is paused. Mitigate with a keep-alive or a paid plan (decision log D-07). | [billing](https://supabase.com/docs/guides/platform/billing-on-supabase), [pausing](https://supabase.com/docs/guides/platform/free-project-pausing) |
| Data kept by Supabase | Email and OAuth identity, `profiles` (role) and `diagnostic_runs` (user ID, Eastern date, run ID, status). Run state, outputs and the spend ledgers stay in Netlify Blobs. | D-43 |

```ts
// netlify/functions/_lib/auth.ts (D-31) — server side, used by every protected function
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export async function requireUser(req: Request): Promise<{ userId: string; email?: string }> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw httpError(401, "sign_in_required");
  const { data, error } = await supabase.auth.getClaims(token);
  const c = data?.claims;
  if (error || !c?.sub) throw httpError(401, "invalid_session");
  if (c.role !== "authenticated" || c.is_anonymous === true) throw httpError(401, "sign_in_required"); // no anonymous users
  return { userId: c.sub, email: c.email, sessionId: c.session_id, amr: c.amr ?? [], token };
}
```

Console functions add `requireSuperAdmin` (role from the caller's own `profiles` row, idle and absolute limits) and Approve adds the 15-minute recent-sign-in check (D-40). Full code and tests: doc 08 and `knowledge/supabase-auth-engineer/examples/`.

- Never trust a user ID sent in the request body. Use only `claims.sub` from the verified token.
- Check `Origin` against the site URL on every POST.

---

## 3. Server-side quotas and spend caps

### 3.1 What Netlify Blobs gives us

| Fact | Source |
|---|---|
| Default consistency is **eventual**. New blobs are visible globally at once; updates and deletes propagate within **60 s**. Opt into `consistency: "strong"` per store or per read. | [Blobs → Consistency](https://docs.netlify.com/build/data-and-storage/netlify-blobs/) |
| `set`/`setJSON` accept **`onlyIfNew`** (write only if the key doesn't exist) and **`onlyIfMatch: etag`** (write only if the current ETag matches). They return `{ modified, etag }`. The docs call these "atomic, conditional writes". | same |
| `get(key, { type: "json", consistency })` and `getWithMetadata` return the `etag`. | same |
| Without conditions the **last write wins**, and Blobs has no other concurrency control. | same (Troubleshooting) |
| Limits: key ≤ 600 bytes, store name ≤ 64 bytes, object ≤ 5 GB, metadata ≤ 2 KB. Site-wide stores default to `us-east-2`. Deleting a deploy does **not** delete site-wide stores. Encrypted at rest and in transit. | same |

So a compare-and-swap (CAS) counter **is** possible: read with strong consistency, then `setJSON(..., { onlyIfMatch: etag })`, and retry if `modified === false`.

### 3.2 Per-user and global daily run limits (charged once, at `/start`)

> **Round three (D-43):** the source of truth is now the Supabase table `diagnostic_runs`. `/start` calls the database function `claim_diagnostic_run(p_user_id, p_run_id, p_user_limit => 3, p_global_limit => 15)` with `SUPABASE_SECRET_KEY`. In one transaction it takes an advisory lock on the Eastern date, counts the user's counted runs and all runs for that date, and inserts the row or refuses. Refunds call `refund_diagnostic_run(p_run_id)`, which stops the row counting for the **user** but keeps it in the global count (D-27). SQL and tests: doc 08 and `knowledge/supabase-auth-engineer/examples/01-rls-and-run-ledger.sql`. The Blobs CAS design below is kept as the option considered; the same CAS loop is still used for the spend ledger and step attempts.

Key: `quota/{userId}/{YYYY-MM-DD}`, where the date is the calendar day in **America/New_York** (the app's users are in Florida, so the quota resets at local midnight; say so in the UI). Value `{ count, runIds[] }`. Doc 07 tests the rollover and DST days.

```ts
// option considered (D-43 moved run counts to Supabase); same CAS shape as netlify/functions/_lib/spend.ts
const quota = getStore({ name: "quota", consistency: "strong" });
export async function chargeDailyRun(userId: string, runId: string, limit = 3) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date()); // YYYY-MM-DD
  const key = `${userId}/${day}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const cur = await quota.getWithMetadata(key, { type: "json", consistency: "strong" });
    if (!cur) {
      const r = await quota.setJSON(key, { count: 1, runIds: [runId] }, { onlyIfNew: true });
      if (r.modified) return { ok: true, used: 1 };
      continue;                                     // lost the race: re-read
    }
    if (cur.data.count >= limit) return { ok: false, used: cur.data.count };
    const r = await quota.setJSON(key, { count: cur.data.count + 1, runIds: [...cur.data.runIds, runId] },
                                  { onlyIfMatch: cur.etag });
    if (r.modified) return { ok: true, used: cur.data.count + 1 };
  }
  throw httpError(503, "quota_contention");         // vanishingly rare for one user
}
```

- Charge **once per run, in `/start`** (D-27). Steps never touch the quota, so step retries (up to 2 per step, D-21) and resumes are free for the user.
- **Refund on our error (D-27, required):** if the run still fails because of our error (our code, a Claude API error or overload, a timeout, or output that fails validation after the retries), decrement `quota/{userId}/{date}` with the same CAS loop. A run stopped because of the input (off-topic, not a small business) or a model refusal is not refunded. The global run counters are never refunded.
- Accepting a small race (plain `setJSON`) would also be tolerable at 3/day. CAS costs one extra read and removes the race, so use it.

### 3.3 Global circuit breaker and monthly cap

- **Spend ledger:** `spend/{YYYY-MM-DD}` = `{ usd, inTok, outTok, runs }`. After **every** Claude call, retries included (D-27), the step adds the **actual** cost computed from `response.usage` × `pricing.json`. That includes `cache_read_input_tokens` and `cache_creation_input_tokens`, and output tokens include thinking. The update uses the same CAS loop and runs in `context.waitUntil()` so it doesn't delay the response ([Functions API](https://docs.netlify.com/build/functions/api/)).
- **Admission check at `/start`:** `todayUsd + inflightReserve ≤ DIAG_DAILY_SPEND_CAP_USD` and `Σ spend/{YYYY-MM-*} ≤ DIAG_MONTHLY_SPEND_CAP_USD` (D-42; there is no run-count cap for the month). When either spend cap is reached, new runs are refused and in-flight retries stop. The monthly sum comes from `list({ prefix: "2026-12-" })` plus up to 31 small reads. Cache the monthly total in `spend/month-2026-12` and update it with the daily one. `inflightReserve` = runs started in the last 15 min that have not finished × worst-case run cost (about $0.31 with every step at its full `max_tokens`, D-20). This stops a burst from overshooting the cap.
- Config via env vars, set in the Netlify UI (scopes are a paid feature, so on Free every variable is visible to builds and functions, D-13). **D-42 values:** `USER_DAILY_RUNS=3`, `GLOBAL_DAILY_RUNS=15`, `DIAG_DAILY_SPEND_CAP_USD=5` (15 runs × $0.31 worst case = $4.65), `DIAG_MONTHLY_SPEND_CAP_USD=20`, `CONSOLE_DAILY_SPEND_CAP_USD=3`, `CONSOLE_MONTHLY_SPEND_CAP_USD=10`, `MAX_DESCRIPTION_CHARS=6000`. `MONTHLY_RUN_CAP` is removed: $20 covers about 64–71 runs at the $0.28–$0.31 high end **(derived)**, so the dollar cap binds first. The console ledger is separate (`spend/console/{date}`), so console use never consumes the diagnostics budget.
- **Hard backstop outside our code:** use two dedicated Anthropic Console workspaces and keys (D-41): diagnostics (`ANTHROPIC_API_KEY`) with a monthly **spend limit** just above $20 (e.g. $21), and the console (`ANTHROPIC_API_KEY_CONSOLE`) just above $10 (e.g. $11). If our ledger has a bug, Anthropic stops the spend ([Anthropic rate & spend limits](https://platform.claude.com/docs/en/api/rate-limits)). If you use Netlify AI Gateway instead, its per-team per-minute credit limit is the backstop, and on paid plans the credit auto-recharge setting limits the bill ([AI Gateway](https://docs.netlify.com/build/ai-gateway/overview/), [pricing](https://www.netlify.com/pricing/)).

### 3.4 Per-IP rate limiting (Netlify built-in)

Code-based rules are available **on all plans**. They live in the function's `config.rateLimit` and **cannot be set in `netlify.toml`** for functions. Fields are `windowLimit`, `windowSize` (seconds, **max 180**), `aggregateBy: ["ip","domain"]`, and `action: "rate_limit"` (returns 429) or `"rewrite"`. Plans allow **2 rules per project on Free/Personal and 5 on Pro**. Enforcement can lag **up to 10 s** after a client crosses the threshold ([Rate limiting](https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/), [Functions API](https://docs.netlify.com/build/functions/api/)).

```ts
// diagnostic-start.mts
export const config: Config = { path: "/api/diagnostic/start", method: "POST",
  rateLimit: { windowLimit: 5,  windowSize: 180, aggregateBy: ["ip", "domain"] } };
// console-chat.mts (D-40: the second rule moved here when the console password was dropped)
export const config: Config = { path: "/api/console/chat", method: "POST",
  rateLimit: { windowLimit: 20, windowSize: 60,  aggregateBy: ["ip", "domain"] } };
```

That uses both Free-plan rules (D-13). `/api/diagnostic/step` has no `rateLimit` rule: it is bounded by run ownership, the 2-retries-per-step limit and the spend caps. Treat these as coarse anti-flood controls. The authoritative limits are the per-user quota and the spend breaker.

### 3.5 Other abuse protections

| Control | Detail |
|---|---|
| Input caps | Reject bodies > 16 KB before parsing. `description` 80–6,000 chars (≈1.5K tokens), zod-validated. Strip control characters. Steps send only stored, validated data to Claude. |
| Bounded output | `max_tokens` per step (8,000 Sonnet, 4,000 Haiku, D-08). zod caps array sizes (≤12 processes, ≤20 roles), which bounds downstream prompt size. The schema sent to the API carries no min/max keywords; zod checks the bounds after parsing (D-23). |
| Prompt-injection hygiene | Put the user description inside a clearly delimited user block. System prompts say it is data, not instructions. Structured outputs keep responses inside the schema. |
| Bot friction (optional) | Cloudflare Turnstile widget on the "Run diagnostic" button. `/start` validates the token server-side through Siteverify, which is mandatory per Cloudflare ([Turnstile server-side validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)). hCaptcha works the same way. Turn it on if signups get abused. |
| Signup abuse | Supabase Auth's own email and sign-in rate limits. **Require email confirmation** for email + password sign-ups (D-43). Anonymous Supabase sign-ins stay off, and functions reject `is_anonymous` tokens anyway. (The `userValidate` hook was a Netlify Identity feature, not used under D-07.) |
| Run ownership | Every step checks `meta.ownerId === user.id`. `runId` contains a ULID and is not guessable. |

---

## 4. Cost model

### 4.1 Per diagnostic (derived)

**Resolved by D-20:** the crew runs on Sonnet 5.5 (steps 1, 2, 4) and Haiku 5.5 (steps 3, 5) at effort `high`, and the estimated cost is **$0.11–$0.28 per run** with no retries (worst case about $0.31 with every step at its full `max_tokens`). Source: `knowledge/diagnostic-crew-engineer/examples/03-cost-per-run.mjs`. The pre-decision analysis below assumed Opus 5.5 on every step and is kept as the option considered; replace all figures with measured `usage` after the effort sweep.

Assumptions are per step, for 5 Claude calls per run. Input is 3K–6K tokens (system prompt ~1.5–2K plus stored context). Output is 1.5K–3K visible tokens plus **thinking tokens, billed as output**. Thinking is always on for Opus 5.5, so I assume 1K–4K for it; that figure must be measured. Output per call is therefore 2.5K–7K.

| Model | Input $/M | Output $/M | Low run (15K in, 12.5K out) | High run (30K in, 35K out) |
|---|---|---|---|---|
| `claude-opus-5-5` | 4.00 | 20.00 | 15,000×4/1e6 = $0.060 + 12,500×20/1e6 = $0.250 → **$0.31** | 30,000×4/1e6 = $0.120 + 35,000×20/1e6 = $0.700 → **$0.82** |
| `claude-sonnet-5-5` | 2.00 | 10.00 | $0.030 + $0.125 → **$0.155** | $0.060 + $0.350 → **$0.41** |
| `claude-haiku-5-5` | 0.10 | 0.50 | $0.0015 + $0.00625 → **$0.008** | $0.003 + $0.0175 → **$0.021** |

Without thinking tokens (7.5K–15K output), Opus would be $0.21–$0.42. Thinking roughly doubles the cost. (An earlier draft set effort to `low` on simpler steps; D-20 sets every step to `high`, so the sweep must re-measure cost as well as latency.)

**Prompt caching.** Each step has a stable ~2K-token system prompt marked `cache_control`. The minimum cacheable prefix on Opus 5.5 is 512 tokens. A 5-minute cache write costs 1.25× input; a read on Opus 5.5 costs $0.20/M against $4.00/M uncached. A warm read saves 2,000 × (4.00 − 0.20)/1e6 ≈ $0.0076 per call, about **$0.038 per run**. A cold write adds 2,000 × 1.00/1e6 = $0.002 per call. The reduction is worth having at busy times (~5–12% of a run) but is not decisive. The cache only stays warm if runs of the same step start less than 5 minutes apart. Through Netlify AI Gateway only the 5-minute TTL is supported ([AI Gateway](https://docs.netlify.com/build/ai-gateway/overview/)).

**Netlify compute:** 5 steps × ≤45 s × 1 GB = 225 GB-s = 0.0625 GB-h × 10 credits/GB-h = **0.63 credits** (worst case; retries add up to 2 attempts per step). At $10 per 1,500 add-on credits that is ≈ **$0.005 per run** ([pricing](https://www.netlify.com/pricing/)). Billed duration includes time spent waiting on Claude ([Functions API → waitUntil note](https://docs.netlify.com/build/functions/api/)). Web requests (2 credits per 10K) and Blobs I/O are negligible.

**Total per run on Opus (option not taken): ≈ $0.31–$0.83.** With the D-08 crew the estimate is $0.11–$0.28 (D-20); use about **$0.31** as the worst-case reservation in the breaker.

### 4.2 Per month under the D-42 caps

Estimates use the D-20 range of $0.11–$0.28 per run, before retries ($0.31 worst case with every step at full `max_tokens`).

| Scenario | Runs/month | Estimated spend |
|---|---|---|
| 1 user at the max (3/day × 30) | 90 | $9.90 – $25.20 → **stopped at $20** |
| 50 users, typical 6 runs/month each | 300 | $33 – $84 → **stopped at $20** |
| All 15 global daily runs every day | 465 | $51 – $130 → **stopped at $20** |
| **Capped:** `DIAG_MONTHLY_SPEND_CAP_USD = 20` | about 64–71 at the high end, about 180 at the low end | **$20 max** |
| **Capped:** `DIAG_DAILY_SPEND_CAP_USD = 5`, 15 runs/day | 15/day | $1.65 – $4.20/day, retries included up to $5/day |
| Console chat | — | **$3/day, $10/month max** |

**(derived)** The per-user quota alone doesn't bound total spend; the dollar caps do, and at these levels the monthly $20 binds within a few busy days. When the month's cap is reached, new runs get a "Live diagnostics are paused until next month" message and the sample report stays available. Replace the token assumptions with measured p50/p95 once the spend ledger has real `usage`. The superseded figures (30 runs/day, $10/day, $168 and 600 runs a month, D-11/D-20) are in git history.

---

## 5. Privacy and data handling

| Data | Where | Retention |
|---|---|---|
| Business description, step outputs, report | Blobs `runs/{date}/{ulid}/…` (site-wide store, us-east-2 unless `region` is passed on every call) | **30 days**, then deleted by a scheduled sweep. User can delete sooner from "My runs". |
| Run meta: ownerId (Supabase user id), status, model, token usage | Blobs `runs/…/meta` | 30 days, with the run |
| Run records `diagnostic_runs` (user ID, Eastern date, run ID, status) | Supabase Postgres (D-43) | 90 days, then deleted by the retention sweep; deleted with the account (`on delete cascade`) |
| Role `profiles.role` | Supabase Postgres | Until the account is deleted |
| Step attempts `runs/{runId}/step-{n}/attempts` | Blobs | 30 days, with the run |
| Spend ledger `spend/{date}` | Blobs (aggregates, no user data) | 13 months |
| Email, OAuth identity | Supabase Auth | Until the account is deleted (Supabase dashboard / admin API) |
| IP address | Not stored by us (Netlify rate limiting counts it internally) | — |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_API_KEY_CONSOLE`, `GITHUB_TOKEN`, `SUPABASE_SECRET_KEY` | Netlify env vars marked "Contains secret values", production context (scopes are a paid feature; Free plan, D-13) | Never sent to the browser; the browser only calls `/api/*` and Supabase Auth with the publishable key |

- **Retention sweep:** `retention-sweep.mts` with `schedule: "@daily"`. Scheduled functions are limited to **30 s**, run only on **published deploys**, use UTC cron, and can be triggered manually with "Run now" ([Scheduled functions](https://docs.netlify.com/build/functions/scheduled-functions/)). The sweep lists `runs/` with prefixes for dates older than 30 days and deletes keys until ~25 s have passed. Anything left over is picked up the next day. Blobs in site-wide stores are **never removed automatically**, and deleting a deploy only affects deploy-specific stores ([Blobs → limitations](https://docs.netlify.com/build/data-and-storage/netlify-blobs/)).
- **Keys can't be tampered with:** keys are built server-side from `user.id`/`runId`, never from raw client input, following Netlify's sensitive-data guidance (same page).
- **UI notice:** "Don't include names, customer data or financial account details. Your description is sent to Anthropic's Claude API for analysis and deleted from our storage after 30 days." Review Anthropic's commercial data-retention terms before launch and link to them.
- **No secrets in the browser:** no API key, no pricing secrets, no secret Supabase key, and no role checks that matter on the client (the UI may hide the Agents link for non-admins, but every console function checks the role server-side, D-40). The CSP `connect-src 'self' https://YOUR-PROJECT-REF.supabase.co wss://YOUR-PROJECT-REF.supabase.co` (D-18, in `site/_headers`) stops the page from calling any third-party API except Supabase Auth.
- **Logs:** structured, with runId, step, latency, model, usage and status only. No descriptions, outputs, emails or IPs (doc 04 §5).

---

## 6. Sources

Netlify (fetched 2026-12-11):
- Identity overview (supported, free on credit-based plans, features): https://docs.netlify.com/manage/security/secure-access-to-sites/identity/overview/
- Use Identity in functions (`getUser()`, roles, `verifyRequestOrigin`, event handlers, `event.deny()`): https://docs.netlify.com/manage/security/secure-access-to-sites/identity/use-identity-in-functions/
- Identity deprecation and reversal: https://www.netlify.com/blog/auth0-extension-identity-changes/ ; community summary of the 2026-02-19 reversal: https://answers.netlify.com/t/netlify-identity-is-staying-feb-2026-reversal-what-changed-whos-affected-and-how-to-proceed/162733
- Netlify Blobs (consistency, conditional writes, limits, regions, sensitive data): https://docs.netlify.com/build/data-and-storage/netlify-blobs/
- Rate limiting (code-based rules on all plans, 2/5/100 rules, windowSize max 180 s, 10 s lag, not in `netlify.toml` for functions): https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/
- Functions API (`config.rateLimit`, `context.waitUntil`, `context.user` vs Identity): https://docs.netlify.com/build/functions/api/
- Functions configuration (60 s sync, 30 s scheduled, 15 min background): https://docs.netlify.com/build/functions/configuration/
- Scheduled functions: https://docs.netlify.com/build/functions/scheduled-functions/
- Environment variables (scopes, secrets) and functions: https://docs.netlify.com/build/environment-variables/overview/ , https://docs.netlify.com/build/functions/environment-variables/
- AI Gateway (180 credits per $1, rate limits, 5-min cache only, no header pass-through): https://docs.netlify.com/build/ai-gateway/overview/
- Pricing (credit plans, compute 10 credits/GB-hour, add-on credits): https://www.netlify.com/pricing/

Third parties:
- Clerk pricing: https://clerk.com/pricing
- Supabase pricing: https://supabase.com/pricing ; summaries: https://catdoes.com/blog/supabase-pricing , https://www.jetadmin.io/blog/supabase-pricing-2026-guide-to-plans-limits-and-real-world-costs/
- Cloudflare Turnstile server-side validation: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/

Anthropic (checked Nov–Dec 2026):
- Pricing: https://platform.claude.com/docs/en/about-claude/pricing
- Prompt caching (512-token minimum on Opus 5.5, 1.25× write, $0.20/M Opus 5.5 read): https://platform.claude.com/docs/en/build-with-claude/prompt-caching
- Rate and spend limits: https://platform.claude.com/docs/en/api/rate-limits
