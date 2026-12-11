# 06 — Access and Cost Control

> Status: research / design proposal, verified 2026-12-11. Companion to [04-architecture.md](./04-architecture.md). Facts link to sources in [§6](#6-sources). Numbers marked **(derived)** are my own arithmetic.

Goal: anyone can see what the tool produces, but only signed-in users can spend API money. That spend is bounded **per user, per IP, per day and per month**, and every bound is enforced server-side.

```mermaid
flowchart TD
  V[Visitor] -->|no account| S[Static sample report<br/>site/data/sample-report.json<br/>0 API calls]
  V -->|signs in| A[Netlify Identity session<br/>nf_jwt cookie]
  A --> R{POST /api/diagnostic/start}
  R -->|Netlify rateLimit per IP| RL[429 if over window]
  R --> C1{origin + JSON + length checks}
  C1 --> C2{global breaker:<br/>today's spend < daily cap<br/>and month < monthly cap?}
  C2 -->|no| X1[503 'busy, try tomorrow']
  C2 --> C3{user quota today < 3?<br/>CAS increment}
  C3 -->|no| X2[429 'daily limit reached']
  C3 --> OK[201 runId → 5 steps]
  OK --> L[each step adds actual usage cost<br/>to spend ledger]
```

---

## 1. Public visitors: pre-run sample report

- Ship `site/data/sample-report.json`: a full `Report` (doc 04 §3.5) for a fictional Tampa landscaping company, generated once by the real pipeline and committed. A snapshot test keeps it in step with the code.
- The landing page renders it with the same components as a live report, labelled "Sample report — sign in to run your own".
- Nothing on the public path calls a function. Static assets are served from the CDN and precached by the service worker, so cost is close to zero.

---

## 2. Sign-in for "signed-in users"

### 2.1 Netlify Identity status (as of 2026-12-11)

Netlify Identity is **supported, not deprecated**. Netlify announced its deprecation in early 2025 alongside the Auth0 extension. On **2026-02-19** it reversed this by editing the same blog post: Identity "will continue as a supported authentication option" ([Netlify blog](https://www.netlify.com/blog/auth0-extension-identity-changes/), summarized in a [community forum post](https://answers.netlify.com/t/netlify-identity-is-staying-feb-2026-reversal-what-changed-whos-affected-and-how-to-proceed/162733)). The current docs say Identity is available **on all credit-based plans at no additional cost**, with unlimited active users. They also list email/password signup, Google/GitHub/GitLab/Bitbucket login, and **server-side user verification in Functions** ([Identity overview](https://docs.netlify.com/manage/security/secure-access-to-sites/identity/overview/)). For new code, use the **`@netlify/identity`** package, not the old widget or gotrue-js. Git Gateway is still deprecated, but it is irrelevant here.

### 2.2 Options

| | **Netlify Identity** (`@netlify/identity`) | **Clerk** | **Supabase Auth** |
|---|---|---|---|
| Cost at our scale | $0, unlimited users on credit-based plans ([docs](https://docs.netlify.com/manage/security/secure-access-to-sites/identity/overview/)) | Free up to 50,000 monthly retained users ([clerk.com/pricing](https://clerk.com/pricing)) | Free plan includes 50,000 MAU ([supabase.com/pricing](https://supabase.com/pricing), [third-party summary](https://catdoes.com/blog/supabase-pricing)). Free projects reportedly pause after 7 days of inactivity ([third-party](https://www.jetadmin.io/blog/supabase-pricing-2026-guide-to-plans-limits-and-real-world-costs/), verify) |
| Netlify integration | Native: `getUser()` in Functions/Edge, Identity event functions, role-based redirects ([use in functions](https://docs.netlify.com/manage/security/secure-access-to-sites/identity/use-identity-in-functions/)) | Generic: verify JWT in function with Clerk's backend SDK/JWKS | Generic: verify JWT with Supabase client/JWKS |
| Effort | Lowest: enable in UI, one package | Low to medium: hosted UI components, extra vendor | Medium: a project plus a database you don't otherwise need |
| Gaps | No MFA/enterprise SSO (Netlify points to the **Auth0 extension** for those); custom email templates are Pro+ | Vendor lock-in, extra script on the page | Overkill for auth only |

**Recommendation: Netlify Identity** with Google sign-in plus email/password. It costs nothing, needs no extra vendor, and verification is one call. Auth0 is the documented upgrade path if MFA or SSO is ever required. Wrap auth behind `src/lib/auth.ts` (`requireUser(req) → {id, roles}`) so swapping to Clerk later only changes that one file.

### 2.3 Server-side verification

```ts
// src/lib/auth.ts
import { getUser } from "@netlify/identity";
export async function requireUser(req: Request) {
  verifySameOrigin(req);                       // CSRF: Origin must equal site URL
  if (req.headers.get("content-type") !== "application/json") throw httpError(415);
  const user = await getUser();                // reads/validates the nf_jwt session cookie
  if (!user) throw httpError(401);
  return { id: user.id, roles: user.roles };   // key quotas on user.id, never email
}
```

- `getUser()` returns the Identity `User` or `null`. Roles come from `app_metadata.roles` in the JWT ([use in functions](https://docs.netlify.com/manage/security/secure-access-to-sites/identity/use-identity-in-functions/)). Give an `admin` role through a `userSignup` handler or the UI to bypass quotas for testing.
- The session lives in cookies (`nf_jwt`, `nf_refresh`), so the POST endpoints need CSRF protection. Netlify ships `verifyRequestOrigin(request)` for login/signup handlers, and the same `Origin` check applies to `/start` (same page). Requiring `application/json` also forces a CORS preflight for cross-site callers.
- Don't confuse this with `context.user` in the Functions API. That field is the *Netlify account* used for team-login-protected sites, not an Identity user ([Functions API → user](https://docs.netlify.com/build/functions/api/)).
- Optional: a `userValidate` handler can call `event.deny()` to block disposable-email signups ([same page](https://docs.netlify.com/manage/security/secure-access-to-sites/identity/use-identity-in-functions/)).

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

- Charge **once per run, in `/start`**. Steps never touch the quota, so step retries and resumes are free.
- If step 1 fails with a server or model error (not a user-input error), `/start` can refund by decrementing with the same CAS loop. That is optional and can wait.
- Accepting a small race (plain `setJSON`) would also be tolerable at 3/day. CAS costs one extra read and removes the race, so use it.

### 3.3 Global circuit breaker and monthly cap

- **Spend ledger:** `spend/{YYYY-MM-DD}` = `{ usd, inTok, outTok, runs }`. After each Claude call, the step adds the **actual** cost computed from `response.usage` × `pricing.json`. That includes `cache_read_input_tokens` and `cache_creation_input_tokens`, and output tokens include thinking. The update uses the same CAS loop and runs in `context.waitUntil()` so it doesn't delay the response ([Functions API](https://docs.netlify.com/build/functions/api/)).
- **Admission check at `/start`:** `todayUsd + inflightReserve ≤ DAILY_CAP_USD` and `Σ spend/{YYYY-MM-*} ≤ MONTHLY_CAP_USD`. The monthly sum comes from `list({ prefix: "2026-12-" })` plus up to 31 small reads. Cache the monthly total in `spend/month-2026-12` and update it with the daily one. `inflightReserve` = runs started in the last 15 min that have not finished × worst-case run cost ($0.82, §4). This stops a burst from overshooting the cap.
- Config via env vars (Functions scope): `DAILY_CAP_USD=25`, `MONTHLY_CAP_USD=300`, `USER_DAILY_RUNS=3`, `MAX_DESCRIPTION_CHARS=6000`.
- **Hard backstop outside our code:** use a dedicated Anthropic Console workspace and API key for this app, and set a workspace **spend limit** at or a little above `MONTHLY_CAP_USD`. If our ledger has a bug, Anthropic stops the spend ([Anthropic rate & spend limits](https://platform.claude.com/docs/en/api/rate-limits)). If you use Netlify AI Gateway instead, its per-team per-minute credit limit is the backstop, and on paid plans the credit auto-recharge setting limits the bill ([AI Gateway](https://docs.netlify.com/build/ai-gateway/overview/), [pricing](https://www.netlify.com/pricing/)).

### 3.4 Per-IP rate limiting (Netlify built-in)

Code-based rules are available **on all plans**. They live in the function's `config.rateLimit` and **cannot be set in `netlify.toml`** for functions. Fields are `windowLimit`, `windowSize` (seconds, **max 180**), `aggregateBy: ["ip","domain"]`, and `action: "rate_limit"` (returns 429) or `"rewrite"`. Plans allow **2 rules per project on Free/Personal and 5 on Pro**. Enforcement can lag **up to 10 s** after a client crosses the threshold ([Rate limiting](https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/), [Functions API](https://docs.netlify.com/build/functions/api/)).

```ts
// diagnostic-start.mts
export const config: Config = { path: "/api/diagnostic/start", method: "POST",
  rateLimit: { windowLimit: 5,  windowSize: 180, aggregateBy: ["ip", "domain"] } };
// diagnostic-step.mts (5 steps + retries + polling)
export const config: Config = { path: "/api/diagnostic/step", method: "POST",
  rateLimit: { windowLimit: 40, windowSize: 60,  aggregateBy: ["ip", "domain"] } };
```

That uses both Free-plan rules. Treat these as coarse anti-flood controls. The authoritative limits are the per-user quota and the spend breaker.

### 3.5 Other abuse protections

| Control | Detail |
|---|---|
| Input caps | Reject bodies > 16 KB before parsing. `description` 80–6,000 chars (≈1.5K tokens), zod-validated. Strip control characters. Steps send only stored, validated data to Claude. |
| Bounded output | `max_tokens: 8000` per step. zod caps array sizes (≤12 processes, ≤20 roles), which bounds downstream prompt size. |
| Prompt-injection hygiene | Put the user description inside a clearly delimited user block. System prompts say it is data, not instructions. Structured outputs keep responses inside the schema. |
| Bot friction (optional) | Cloudflare Turnstile widget on the "Run diagnostic" button. `/start` validates the token server-side through Siteverify, which is mandatory per Cloudflare ([Turnstile server-side validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)). hCaptcha works the same way. Turn it on if signups get abused. |
| Signup abuse | `userValidate` deny-list. Optionally require email confirmation before the first run. |
| Run ownership | Every step checks `meta.ownerId === user.id`. `runId` contains a ULID and is not guessable. |

---

## 4. Cost model

### 4.1 Per diagnostic (derived)

Assumptions are per step, for 5 Claude calls per run. Input is 3K–6K tokens (system prompt ~1.5–2K plus stored context). Output is 1.5K–3K visible tokens plus **thinking tokens, billed as output**. Thinking is always on for Opus 5.5, so I assume 1K–4K for it; that figure must be measured. Output per call is therefore 2.5K–7K.

| Model | Input $/M | Output $/M | Low run (15K in, 12.5K out) | High run (30K in, 35K out) |
|---|---|---|---|---|
| `claude-opus-5-5` | 4.00 | 20.00 | 15,000×4/1e6 = $0.060 + 12,500×20/1e6 = $0.250 → **$0.31** | 30,000×4/1e6 = $0.120 + 35,000×20/1e6 = $0.700 → **$0.82** |
| `claude-sonnet-5-5` | 2.00 | 10.00 | $0.030 + $0.125 → **$0.155** | $0.060 + $0.350 → **$0.41** |
| `claude-haiku-5-5` | 0.10 | 0.50 | $0.0015 + $0.00625 → **$0.008** | $0.003 + $0.0175 → **$0.021** |

Without thinking tokens (7.5K–15K output), Opus would be $0.21–$0.42. Thinking roughly doubles the cost, which is why effort is set to `low` on the simpler steps (doc 04 §3.2).

**Prompt caching.** Each step has a stable ~2K-token system prompt marked `cache_control`. The minimum cacheable prefix on Opus 5.5 is 512 tokens. A 5-minute cache write costs 1.25× input; a read on Opus 5.5 costs $0.20/M against $4.00/M uncached. A warm read saves 2,000 × (4.00 − 0.20)/1e6 ≈ $0.0076 per call, about **$0.038 per run**. A cold write adds 2,000 × 1.00/1e6 = $0.002 per call. Savings are worth having at busy times (~5–12% of a run) but are not decisive. The cache only stays warm if runs of the same step start less than 5 minutes apart. Through Netlify AI Gateway only the 5-minute TTL is supported ([AI Gateway](https://docs.netlify.com/build/ai-gateway/overview/)).

**Netlify compute** (Pro): 5 steps × ≤50 s × 1 GB = 250 GB-s = 0.069 GB-h × 10 credits/GB-h = **0.69 credits**. At $10 per 1,500 add-on credits that is ≈ **$0.005 per run** ([pricing](https://www.netlify.com/pricing/)). Billed duration includes time spent waiting on Claude ([Functions API → waitUntil note](https://docs.netlify.com/build/functions/api/)). Web requests (2 credits per 10K) and Blobs I/O are negligible.

**Total per run on Opus: ≈ $0.31–$0.83.** Use **$0.82** as the worst-case reservation in the breaker.

### 4.2 Per month at 3 runs/user/day

| Scenario | Runs/month | Opus 5.5 ($0.31–$0.82) | Sonnet 5.5 ($0.155–$0.41) |
|---|---|---|---|
| 1 user at the max (3/day × 30) | 90 | $27.90 – $73.80 | $13.95 – $36.90 |
| 50 users, typical 6 runs/month each | 300 | $93 – $246 | $46.50 – $123 |
| 50 users all at the max | 4,500 | $1,395 – $3,690 | $698 – $1,845 |
| **Capped:** `MONTHLY_CAP_USD = 300` | ≈ 366 – 968 runs | **$300 max** | ≈ 732 – 1,935 runs |
| **Capped:** `DAILY_CAP_USD = 25` | ≈ 30 – 80 runs/day | $25/day, ≤ $775/month without the monthly cap | — |

**(derived)** The per-user quota alone does not bound total spend; it grows with signups. The global daily and monthly caps do. Choose the caps, and the model per step, from the budget. Once real `usage` numbers arrive in the spend ledger, replace the token assumptions above with the measured p50/p95.

---

## 5. Privacy and data handling

| Data | Where | Retention |
|---|---|---|
| Business description, step outputs, report | Blobs `runs/{date}/{ulid}/…` (site-wide store, us-east-2 unless `region` is passed on every call) | **30 days**, then deleted by a scheduled sweep. User can delete sooner from "My runs". |
| Run meta: ownerId (Identity user id), status, model, token usage | Blobs `runs/…/meta` | 30 days, with the run |
| Quota counters `quota/{userId}/{date}` | Blobs | 7 days |
| Spend ledger `spend/{date}` | Blobs (aggregates, no user data) | 13 months |
| Email, password hash, OAuth identity | Netlify Identity | Until the account is deleted (Identity admin API / UI) |
| IP address | Not stored by us (Netlify rate limiting counts it internally) | — |
| `ANTHROPIC_API_KEY` | Netlify env var, Functions scope, "Contains secret values" | Never sent to the browser; the browser only calls `/api/*` |

- **Retention sweep:** `retention-sweep.mts` with `schedule: "@daily"`. Scheduled functions are limited to **30 s**, run only on **published deploys**, use UTC cron, and can be triggered manually with "Run now" ([Scheduled functions](https://docs.netlify.com/build/functions/scheduled-functions/)). The sweep lists `runs/` with prefixes for dates older than 30 days and deletes keys until ~25 s have passed. Anything left over is picked up the next day. Blobs in site-wide stores are **never removed automatically**, and deleting a deploy only affects deploy-specific stores ([Blobs → limitations](https://docs.netlify.com/build/data-and-storage/netlify-blobs/)).
- **Keys can't be tampered with:** keys are built server-side from `user.id`/`runId`, never from raw client input, following Netlify's sensitive-data guidance (same page).
- **UI notice:** "Don't include names, customer data or financial account details. Your description is sent to Anthropic's Claude API for analysis and deleted from our storage after 30 days." Review Anthropic's commercial data-retention terms before launch and link to them.
- **No secrets in the browser:** no API key, no pricing secrets, no admin role checks on the client. The CSP `connect-src 'self'` stops the page from calling third-party APIs directly.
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
