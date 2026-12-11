# 06 — Access and Cost Control

> **Owner decisions in [decisions.md](decisions.md) override this doc** wherever they differ (2026-12-11). This doc keeps the research and the options considered.

> Status: research / design proposal, verified 2026-12-11. Companion to [04-architecture.md](./04-architecture.md). Facts link to sources in [§6](#6-sources). Numbers marked **(derived)** are my own arithmetic.

Goal: anyone can see what the tool produces, but only signed-in users can spend API money. That spend is bounded **per user, per IP, per day and per month**, and every bound is enforced server-side.

```mermaid
flowchart TD
  V[Visitor] -->|no account| S[Static sample report<br/>site/data/sample-report.json<br/>0 API calls]
  V -->|signs in| A[Supabase Auth session<br/>Bearer access token]
  A --> R{POST /api/diagnostic/start}
  R -->|Netlify rateLimit per IP| RL[429 if over window]
  R --> C1{origin + JSON + length checks}
  C1 --> C2{global breaker:<br/>today's spend < daily cap<br/>and month < monthly cap?}
  C2 -->|no| X1[503 'busy, try tomorrow']
  C2 --> C3{user today < 3 and<br/>all users today < 30?<br/>CAS increments, Eastern day}
  C3 -->|no| X2[429 'daily limit reached']
  C3 --> OK[201 runId → 5 steps]
  OK --> L[each API call, retries included, adds actual<br/>usage cost to spend ledger]
  L --> F{run failed from our error?}
  F -->|yes| RF[refund the user's daily charge<br/>global run counters not refunded]
```

---

## 1. Public visitors: pre-run sample report

- Ship `site/data/sample-report.json`: a full `Report` (doc 04 §3.5) for a hypothetical 14-person Tampa property management company ("Bayside Keys Property Management", decision D-15), generated once by the real pipeline and committed. A snapshot test keeps it in step with the code.
- The landing page renders it with the same components as a live report, labelled "Sample report — sign in to run your own".
- Nothing on the public path calls a function. Static assets are served from the CDN and precached by the service worker, so cost is close to zero.

---

## 2. Sign-in for "signed-in users": Supabase Auth (decision D-07)

The owner chose **Supabase Auth**, not Netlify Identity. Netlify Identity is still supported (its 2025 deprecation was reversed on 2026-02-19), and Clerk was also considered; see the git history of this doc for that comparison.

| Item | Detail | Source |
|---|---|---|
| Browser client | `@supabase/supabase-js` with `SUPABASE_URL` and the **publishable (anon) key**. Both are public by design. The service-role/secret key is never shipped and isn't needed. | [Supabase JWTs](https://supabase.com/docs/guides/auth/jwts) |
| Sign-in methods | Email magic link plus Google OAuth. No passwords to store. | Supabase Auth docs |
| Server-side check | Every function call sends `Authorization: Bearer <access_token>`. The function calls `supabase.auth.getClaims(token)`, which verifies the JWT against the project's JWKS (`/auth/v1/.well-known/jwks.json`) when asymmetric signing keys are on. The user ID is `claims.sub`. | [getClaims](https://supabase.com/docs/reference/javascript/auth-getclaims), [signing keys](https://supabase.com/docs/guides/auth/signing-keys) |
| Signing keys | Turn on **asymmetric JWT signing keys**. With a legacy HS256 shared secret, verification needs a round trip to the Auth server. | [signing keys](https://supabase.com/docs/guides/auth/signing-keys) |
| Free plan | 50,000 MAU. **Free projects pause after 7 days of low activity**, and nobody can sign in while a project is paused. Mitigate with a keep-alive or a paid plan (decision log D-07). | [billing](https://supabase.com/docs/guides/platform/billing-on-supabase), [pausing](https://supabase.com/docs/guides/platform/free-project-pausing) |
| Data kept by Supabase | Email and OAuth identity only. Quotas, runs and the spend ledger stay in Netlify Blobs. | D-01, D-07 |

```ts
// src/lib/auth.ts — server side, used by every protected function
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export async function requireUser(req: Request): Promise<{ userId: string; email?: string }> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw httpError(401, "sign_in_required");
  const { data, error } = await supabase.auth.getClaims(token);
  if (error || !data?.claims?.sub) throw httpError(401, "invalid_session");
  return { userId: data.claims.sub, email: data.claims.email };
}
```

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

### 3.2 Per-user daily quota (charged once, at `/start`)

Key: `quota/{userId}/{YYYY-MM-DD}`, where the date is the calendar day in **America/New_York** (the app's users are in Florida, so the quota resets at local midnight; say so in the UI). Value `{ count, runIds[] }`. Doc 07 tests the rollover and DST days.

```ts
// src/lib/store.ts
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
- **Admission check at `/start`:** `todayUsd + inflightReserve ≤ DAILY_CAP_USD` and `Σ spend/{YYYY-MM-*} ≤ MONTHLY_SPEND_CAP_USD`, plus the month's run count `< MONTHLY_RUN_CAP`. When either spend cap is reached, new runs are refused and in-flight retries stop. The monthly sum comes from `list({ prefix: "2026-12-" })` plus up to 31 small reads. Cache the monthly total in `spend/month-2026-12` and update it with the daily one. `inflightReserve` = runs started in the last 15 min that have not finished × worst-case run cost (about $0.31 with every step at its full `max_tokens`, D-20). This stops a burst from overshooting the cap.
- Config via env vars, set in the Netlify UI (scopes are a paid feature, so on Free every variable is visible to builds and functions, D-13): `USER_DAILY_RUNS=3`, `GLOBAL_DAILY_RUNS=30` (D-11), `MONTHLY_RUN_CAP=600`, `MONTHLY_SPEND_CAP_USD=168` (600 runs × $0.28, D-20), `DAILY_CAP_USD=10` (30 runs × $0.28 = $8.40 plus room for retries), `MAX_DESCRIPTION_CHARS=6000`. If the owner raises the run cap, the spend cap follows the same formula (runs × $0.28).
- **Hard backstop outside our code:** use a dedicated Anthropic Console workspace and API key for this app, and set a workspace **spend limit** at or a little above `MONTHLY_SPEND_CAP_USD`. If our ledger has a bug, Anthropic stops the spend ([Anthropic rate & spend limits](https://platform.claude.com/docs/en/api/rate-limits)). If you use Netlify AI Gateway instead, its per-team per-minute credit limit is the backstop, and on paid plans the credit auto-recharge setting limits the bill ([AI Gateway](https://docs.netlify.com/build/ai-gateway/overview/), [pricing](https://www.netlify.com/pricing/)).

### 3.4 Per-IP rate limiting (Netlify built-in)

Code-based rules are available **on all plans**. They live in the function's `config.rateLimit` and **cannot be set in `netlify.toml`** for functions. Fields are `windowLimit`, `windowSize` (seconds, **max 180**), `aggregateBy: ["ip","domain"]`, and `action: "rate_limit"` (returns 429) or `"rewrite"`. Plans allow **2 rules per project on Free/Personal and 5 on Pro**. Enforcement can lag **up to 10 s** after a client crosses the threshold ([Rate limiting](https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/), [Functions API](https://docs.netlify.com/build/functions/api/)).

```ts
// diagnostic-start.mts
export const config: Config = { path: "/api/diagnostic/start", method: "POST",
  rateLimit: { windowLimit: 5,  windowSize: 180, aggregateBy: ["ip", "domain"] } };
// console-login.mts (D-13: the second rule protects the Agent Console password gate, doc 05)
export const config: Config = { path: "/api/console/login", method: "POST",
  rateLimit: { windowLimit: 5,  windowSize: 60,  aggregateBy: ["ip", "domain"] } };
```

That uses both Free-plan rules (D-13). `/api/diagnostic/step` has no `rateLimit` rule: it is bounded by run ownership, the 2-retries-per-step limit and the spend caps. Treat these as coarse anti-flood controls. The authoritative limits are the per-user quota and the spend breaker.

### 3.5 Other abuse protections

| Control | Detail |
|---|---|
| Input caps | Reject bodies > 16 KB before parsing. `description` 80–6,000 chars (≈1.5K tokens), zod-validated. Strip control characters. Steps send only stored, validated data to Claude. |
| Bounded output | `max_tokens` per step (8,000 Sonnet, 4,000 Haiku, D-08). zod caps array sizes (≤12 processes, ≤20 roles), which bounds downstream prompt size. The schema sent to the API carries no min/max keywords; zod checks the bounds after parsing (D-23). |
| Prompt-injection hygiene | Put the user description inside a clearly delimited user block. System prompts say it is data, not instructions. Structured outputs keep responses inside the schema. |
| Bot friction (optional) | Cloudflare Turnstile widget on the "Run diagnostic" button. `/start` validates the token server-side through Siteverify, which is mandatory per Cloudflare ([Turnstile server-side validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)). hCaptcha works the same way. Turn it on if signups get abused. |
| Signup abuse | Supabase Auth's own email and sign-in rate limits. Optionally require email confirmation before the first run. (The `userValidate` hook was a Netlify Identity feature, not used under D-07.) |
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

### 4.2 Per month at 3 runs/user/day

Estimates use the D-20 range of $0.11–$0.28 per run, before retries.

| Scenario | Runs/month | Estimated spend (D-08 crew, $0.11–$0.28) |
|---|---|---|
| 1 user at the max (3/day × 30) | 90 | $9.90 – $25.20 |
| 50 users, typical 6 runs/month each | 300 | $33 – $84 |
| 50 users all at the max (before the global caps) | 4,500 | $495 – $1,260 |
| All 30 global daily runs every day | 930 | $102 – $260 |
| **Capped:** `MONTHLY_RUN_CAP = 600`, `MONTHLY_SPEND_CAP_USD = 168` | 600 | $66 – **$168 max** |
| **Capped:** `DAILY_CAP_USD = 10`, 30 runs/day | 30/day | $3.30 – $8.40/day, plus retries, up to $10/day |

**(derived)** The per-user quota alone does not bound total spend; it grows with signups. The global daily and monthly caps do; the 600-run monthly cap is what bounds the month (D-11, D-20). Once real `usage` numbers arrive in the spend ledger, replace the token assumptions above with the measured p50/p95.

---

## 5. Privacy and data handling

| Data | Where | Retention |
|---|---|---|
| Business description, step outputs, report | Blobs `runs/{date}/{ulid}/…` (site-wide store, us-east-2 unless `region` is passed on every call) | **30 days**, then deleted by a scheduled sweep. User can delete sooner from "My runs". |
| Run meta: ownerId (Supabase user id), status, model, token usage | Blobs `runs/…/meta` | 30 days, with the run |
| Quota counters `quota/{userId}/{date}` | Blobs | 7 days |
| Spend ledger `spend/{date}` | Blobs (aggregates, no user data) | 13 months |
| Email, OAuth identity | Supabase Auth | Until the account is deleted (Supabase dashboard / admin API) |
| IP address | Not stored by us (Netlify rate limiting counts it internally) | — |
| `ANTHROPIC_API_KEY` | Netlify env var marked "Contains secret values" (scopes are a paid feature; Free plan, D-13) | Never sent to the browser; the browser only calls `/api/*` |

- **Retention sweep:** `retention-sweep.mts` with `schedule: "@daily"`. Scheduled functions are limited to **30 s**, run only on **published deploys**, use UTC cron, and can be triggered manually with "Run now" ([Scheduled functions](https://docs.netlify.com/build/functions/scheduled-functions/)). The sweep lists `runs/` with prefixes for dates older than 30 days and deletes keys until ~25 s have passed. Anything left over is picked up the next day. Blobs in site-wide stores are **never removed automatically**, and deleting a deploy only affects deploy-specific stores ([Blobs → limitations](https://docs.netlify.com/build/data-and-storage/netlify-blobs/)).
- **Keys can't be tampered with:** keys are built server-side from `user.id`/`runId`, never from raw client input, following Netlify's sensitive-data guidance (same page).
- **UI notice:** "Don't include names, customer data or financial account details. Your description is sent to Anthropic's Claude API for analysis and deleted from our storage after 30 days." Review Anthropic's commercial data-retention terms before launch and link to them.
- **No secrets in the browser:** no API key, no pricing secrets, no admin role checks on the client. The CSP `connect-src 'self' https://YOUR-PROJECT-REF.supabase.co wss://YOUR-PROJECT-REF.supabase.co` (D-18, in `site/_headers`) stops the page from calling any third-party API except Supabase Auth.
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
