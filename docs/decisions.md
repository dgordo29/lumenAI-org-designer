# Decision log

Owner decisions made on 2026-12-11. **These override any research doc in `docs/` that says otherwise.** Research docs 01–07 record the options that were considered; this file records what was chosen. Every agent reads this file before starting work. A change to any decision needs the owner's approval, and is recorded here as a new entry. Old entries are not deleted.

| ID | Area | Decision |
|---|---|---|
| D-01 | Architecture | A PWA on Netlify: a static front end, Netlify Functions for the Claude and GitHub calls and the diagnostic crew, and a build-time BLS wage snapshot. There are no other servers. Managed third-party services the decisions below name (Supabase Auth, the Claude API, GitHub) are allowed. |
| D-02 | Product scope | The app **scopes and recommends**. It never connects to a customer's real systems, never asks for their credentials, and never performs work in their tools. Connector picks are recommendations only. |
| D-03 | Wage data | Fetch **median hourly wages only** (OEWS data type `08`) from the BLS Public Data API **version 1.0, with no key**. |
| D-04 | Wage math | Code derives wages from the median hourly figure: **monthly = hourly × 173.33** and **annual = hourly × 2,080**. Every derived figure is labeled **derived** in the data and the UI. (173.33 = 2,080 ÷ 12.) |
| D-05 | Snapshot refresh | Refresh the wage snapshot **monthly** with a **GitHub Actions** job that **opens a pull request** with a diff report. It does not commit to `main` directly. |
| D-06 | Wage fallbacks | If the API can't cover a series: first the **BLS OEWS downloadable files**, then **PayCrunch** state JSON last, labeled lower fidelity. |
| D-07 | Sign-in | **Supabase Auth** for signed-in users. **Not Netlify Identity.** |
| D-08 | Crew models | The diagnostic crew runs on **`claude-sonnet-5-5` by default**. Light steps run on **`claude-haiku-5-5`**: the Connector Architect and the Unit Economist. |
| D-09 | Crew timing | Each crew step is timed to finish **well under Netlify's 60-second limit**. Target p95 ≤ 30 s, with a hard SDK timeout of 45 s. **Any step that can't meet this moves to a background function** (15-minute limit) with polling. |
| D-10 | Model aliases | **No agent uses the `fable` alias** or any Fable/Mythos model: not build-team subagents, not crew agents, not the console's model mapping. Allowed aliases are `opus`, `sonnet`, `haiku` and `inherit`. |
| D-11 | Live-run limits | **3 live diagnostics per signed-in user per day** and **30 per day across all users**, both resetting at **midnight America/New_York**. A **monthly cap** applies on top of these. |
| D-12 | Agent Console commits | **Approve commits straight to `main`**, which triggers the Netlify production deploy. There is no PR step for console commits. |
| D-13 | Hosting plan | Stay on the **Netlify Free plan** for now. |
| D-14 | GitHub credential | A **fine-grained personal access token**, limited to this repository, with Contents read/write and an expiry. |
| D-15 | Public sample report | Visitors who aren't signed in see a pre-run sample report for a **hypothetical 14-person property management company**. It is static JSON shipped with the site, needs **no API call**, and is clearly marked hypothetical. |
| D-16 | Cost honesty | Every agent cost is labeled an **estimate**, with its assumptions shown next to it. The app never promises savings or headcount reduction. |

---

## What each decision means for the build

### D-03, D-04: wage math

| Figure | Formula | Label |
|---|---|---|
| Median hourly | from BLS (data type 08) | `source: bls-api-v1`, series ID, data year |
| Monthly (full-time role) | hourly × 173.33 | derived |
| Annual | hourly × 2,080 | derived |
| Monthly cost of a role's task hours | task hours per month × hourly | derived |

- BLS computes its own annual figure from the unrounded hourly rate, so ours can differ from BLS's published annual by about ±$15. The "derived" label covers this.
- If an occupation publishes annual wages only (none of the planned 40 are expected to), store the annual figure as `source: bls-api-v1, datatype 13` and derive hourly = annual ÷ 2,080, also labeled derived.
- Query budget: 40 occupations × 11 areas (10 Florida metros + national) = 440 series = 18 queries. Adding Florida statewide is 2 more queries, plus 1 release check: **22 of the 25 daily queries**. A resume cursor carries anything unfinished to the next day. No v2 key is used (D-03).
- All money math lives in pure functions in `src/lib/economics.ts` and is covered by golden tests. No model produces a dollar figure.

### D-05, D-06: refresh and fallbacks

- `.github/workflows/refresh-wages.yml` runs on the 3rd of each month, plus daily from April 8 to May 20 to catch the annual OEWS release (next: 2027-04-08). It runs `scripts/fetch-oews.mjs`, validates the result, writes a diff report, and opens a PR. A human merges the PR, and the merge deploys.
- Fallback order: BLS API v1 → OEWS downloadable files (`oesm25ma.zip`, `oesm25st.zip`, `oesm25nat.zip`) → PayCrunch state JSON (`https://paycrunch.co/api/v1/state-wages.json`, CC BY 4.0, credit link required, reject `estimated: true` records). Every record carries its `source`.

### D-07: Supabase Auth

- The browser signs in with `@supabase/supabase-js`, using the project URL and **publishable (anon) key**. Both are safe in the browser. The **service-role/secret key is never used** in the browser, and is not needed at all.
- Each Netlify Function verifies the user's access token **server-side** on every request with `supabase.auth.getClaims(token)`. With asymmetric JWT signing keys, this verifies against the project's JWKS endpoint (`/auth/v1/.well-known/jwks.json`). The user ID is the token's `sub` claim ([getClaims](https://supabase.com/docs/reference/javascript/auth-getclaims), [JWTs](https://supabase.com/docs/guides/auth/jwts)).
  - Turn on asymmetric signing keys in the Supabase project. With a legacy shared HS256 secret, verify through the Auth server instead ([signing keys](https://supabase.com/docs/guides/auth/signing-keys)).
- Quota counters stay in **Netlify Blobs**, keyed by the Supabase user ID. Supabase is used for identity only, not as a database.
- **Free-plan limits:** 50,000 MAU, and free projects are **paused after 7 days of low activity** ([billing](https://supabase.com/docs/guides/platform/billing-on-supabase), [pausing](https://supabase.com/docs/guides/platform/free-project-pausing)). A paused project means nobody can sign in. The netlify-engineer must pick a mitigation and record it here: a weekly keep-alive, or a paid Supabase plan.
- Environment variables: `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (public); nothing secret for auth.

### D-08, D-09: crew models and timing

| Step | Crew agent | Model | Effort | `max_tokens` | Target p95 | Hard timeout |
|---|---|---|---|---|---|---|
| 1 | Process Archaeologist | `claude-sonnet-5-5` | low | 8,000 | ≤ 30 s | 45 s |
| 2 | Org Designer | `claude-sonnet-5-5` | medium | 8,000 | ≤ 30 s | 45 s |
| 3 | Connector Architect | `claude-haiku-5-5` | low | 4,000 | ≤ 15 s | 45 s |
| 4 | Approval Officer | `claude-sonnet-5-5` | medium | 8,000 | ≤ 30 s | 45 s |
| 5 | Unit Economist | `claude-haiku-5-5` | low | 4,000 | ≤ 15 s | 45 s |

- Every step uses structured outputs (`output_config.format` with a JSON schema) and zod validation. Forced `tool_choice` returns a 400 on Sonnet 5.5, so it is never used.
- Check `stop_reason` for `refusal` and `max_tokens` before reading the output.
- Sonnet steps may use the server-side fallbacks beta (`fallbacks: "default"`). Haiku 5.5 has no server-side refusal fallback; on a refusal, the step returns a clear error and the run can be resumed.
- The diagnostic-crew-engineer measures p95 for every step on the eval set before launch. Any step over 30 s p95, or with any run over 45 s, moves to a background function that writes its result to Blobs while the client polls (D-09).
- **Estimated cost per run** (estimates; replace with measured usage): 3 Sonnet steps at $0.031–$0.082 each, plus 2 Haiku steps at $0.0016–$0.004 each, is about **$0.10–$0.25 per run**. At the global cap of 30 runs a day, that is at most about $3–$7.50 a day.

### D-11: live-run limits

| Limit | Value | Where enforced |
|---|---|---|
| Per signed-in user | 3 per day | Blobs key `quota/{userId}/{YYYY-MM-DD}` (Eastern date), conditional writes |
| All users | 30 per day | Blobs key `quota/_global/{YYYY-MM-DD}` (Eastern date), conditional writes |
| Monthly | `MONTHLY_RUN_CAP` runs and `MONTHLY_SPEND_CAP_USD` (estimated spend from API `usage`) | Blobs key `quota/_global/{YYYY-MM}` (Eastern month) |
| Backstop | Spend limit set in the Anthropic Console | Anthropic |

- A run is charged once, at `/api/diagnostic/start`, against all three counters. The order is user, then global daily, then monthly. If a later counter refuses, the earlier charges are rolled back.
- The reset time is shown in the UI: "Resets at midnight Eastern."
- **Monthly cap value: not yet set by the owner.** Code defaults are `MONTHLY_RUN_CAP=600` and `MONTHLY_SPEND_CAP_USD=150`, read from environment variables. The owner should confirm or change them before launch.

### D-12, D-14: Agent Console commits

- Approve → the server re-checks the session, the path allow-list, sizes and the base SHA → one atomic commit through the Git Data API → `PATCH refs/heads/main` (no force) → Netlify builds production.
- Token: a fine-grained PAT with access to this repository only, permissions **Contents: Read and write** and Metadata: Read (automatic), and an expiry of 90 days or less. It is stored as the secret env var `GITHUB_TOKEN_CONSOLE`. Never grant Workflows, Pull requests or Administration.
- Because commits go straight to `main`, the **hard deny-list is the key safety control**. The allow-list is `site/**`, `src/**`, `docs/**`, `.claude/agents/**`, `.claude/skills/**` and `crew/**`. Agents can never change `netlify/**`, `netlify.toml`, `scripts/**`, `.github/**`, `package.json`, lockfiles, `_headers`, `.env*` or `.claude/settings*`, so the gate can't be weakened from the console. Every approval is written to the audit log.
- Branch protection on `main` must not require PRs, or console commits will be rejected. If the owner later adds a ruleset that requires PRs, D-12 has to change.

### D-13: Netlify Free plan constraints

| Constraint | Effect |
|---|---|
| Rate limiting: 2 code-based rules per project | Use them for (1) `/api/diagnostic/start` per IP and (2) `/api/console/login` per IP. Other limits use Blobs counters. |
| Environment variable scopes are a paid feature | All env vars are visible to builds and functions. Never read secrets in front-end code. The build fails if a secret value appears in the output (Netlify secret scanning). |
| Site-wide password protection is Pro+ only | The Agent Console relies on its own server-side password gate and session cookie (doc 05). |
| Credit-based usage limits | Functions, Blobs and bandwidth count against the Free plan's monthly credits. The netlify-engineer tracks usage and alerts the owner before the limit. |
| Background functions | Available on credit-based plans, Free included (doc 04). Confirm in the Netlify UI before relying on D-09's fallback. |

### D-15: the public sample report

- Business: **"Bayside Keys Property Management"**, a hypothetical 14-person residential property management company in the Tampa–St. Petersburg–Clearwater metro (OEWS area `0045300`). It manages about 420 rental units.
- Staff (hypothetical): owner/broker, 3 property managers, a leasing agent, a bookkeeper, an office manager, a receptionist, a maintenance coordinator, 4 maintenance technicians, and a marketing/leasing assistant.
- The report is produced once, offline, by running the real crew. Its costs are computed by the real `economics.ts` from the real snapshot, then committed as `site/sample/report.json`. The page loads that file; **no API call**. A banner reads "Sample report for a hypothetical company." It is regenerated when the snapshot or pricing changes.

### D-16: labeling estimates

- Every agent cost shows **"Estimate"** and an expandable "Assumptions" list: model, tasks per month, tokens per task, review minutes, connector subscriptions, and the wage source and data year.
- Ranges (low–high) are shown, never a single "savings" number.
- Banned copy: "save", "savings", "replace your staff", "headcount reduction". QA has a test that fails the build if these words appear in UI strings.
