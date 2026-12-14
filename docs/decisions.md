# Decision log

Owner decisions made on 2026-12-11 (D-01 to D-30), 2026-12-12 (D-31 to D-48) and 2026-12-14 (D-49 to D-51). **These override any research doc in `docs/` that says otherwise.** Research docs 01–07 record the options that were considered; this file records what was chosen. Every agent reads this file before starting work. A change to any decision needs the owner's approval, and is recorded here as a new entry. Old entries are not deleted.

| ID | Area | Decision |
|---|---|---|
| D-01 | Architecture | A PWA on Netlify: a static front end, Netlify Functions for the Claude and GitHub calls and the diagnostic crew, and a build-time BLS wage snapshot. There are no other servers. Managed third-party services the decisions below name (Supabase Auth, the Claude API, GitHub) are allowed. |
| D-02 | Product scope | The app **scopes and recommends**. It never connects to a customer's real systems, never asks for their credentials, and never performs work in their tools. Connector picks are recommendations only. |
| D-03 | Wage data | Fetch **median hourly wages only** (OEWS data type `08`) from the BLS Public Data API **version 1.0, with no key**. *Amended by D-37 (annual series allowed when no hourly median is published).* |
| D-04 | Wage math | Code derives wages from the median hourly figure: **monthly = hourly × 173.33** and **annual = hourly × 2,080**. Every derived figure is labeled **derived** in the data and the UI. (173.33 = 2,080 ÷ 12.) |
| D-05 | Snapshot refresh | Refresh the wage snapshot **monthly** with a **GitHub Actions** job that **opens a pull request** with a diff report. It does not commit to `main` directly. |
| D-06 | Wage fallbacks | If the API can't cover a series: first the **BLS OEWS downloadable files**, then **PayCrunch** state JSON last, labeled lower fidelity. |
| D-07 | Sign-in | **Supabase Auth** for signed-in users. **Not Netlify Identity.** *Amended by D-40, D-41, D-43 (email + password and Google sign-in; `profiles` and `diagnostic_runs` tables; a server-only secret key).* |
| D-08 | Crew models | The diagnostic crew runs on **`claude-sonnet-5-5` by default**. Light steps run on **`claude-haiku-5-5`**: the Connector Architect and the Unit Economist. |
| D-09 | Crew timing | Each crew step is timed to finish **well under Netlify's 60-second limit**. Target p95 ≤ 30 s, with a hard SDK timeout of 45 s. **Any step that can't meet this moves to a background function** (15-minute limit) with polling. *Amended by D-49: the deployed limit is 30 s, so the per-call timeout is 24 s.* |
| D-10 | Model aliases | **No agent uses the `fable` alias** or any Fable/Mythos model: not build-team subagents, not crew agents, not the console's model mapping. Allowed aliases are `opus`, `sonnet`, `haiku` and `inherit`. |
| D-11 | Live-run limits | **3 live diagnostics per signed-in user per day** and **30 per day across all users**, both resetting at **midnight America/New_York**. A **monthly cap** applies on top of these. *Numbers superseded by D-42: 15 runs a day across all users, 3 per user, dollar caps instead of a monthly run cap. Run counting moved to Supabase by D-43.* |
| D-12 | Agent Console commits | **Approve commits straight to `main`**, which triggers the Netlify production deploy. There is no PR step for console commits. *Amended by D-31, D-32, D-34 (enforcing code moved out of console reach, larger deny-list, body-only agent and skill edits).* |
| D-13 | Hosting plan | Stay on the **Netlify Free plan** for now. *Rate-limit rule and console gate rows amended by D-40.* |
| D-14 | GitHub credential | A **fine-grained personal access token**, limited to this repository, with Contents read/write and an expiry. *Env var name set by D-41: `GITHUB_TOKEN`.* |
| D-15 | Public sample report | Visitors who aren't signed in see a pre-run sample report for a **hypothetical 14-person property management company**. It is static JSON shipped with the site, needs **no API call**, and is clearly marked hypothetical. |
| D-16 | Cost honesty | Every agent cost is labeled an **estimate**, with its assumptions shown next to it. The app never promises savings or headcount reduction. Button labels are exempt from the banned-words list (D-28). |
| D-17 | Deploy credits | Keep Approve-triggers-deploy (D-12). `netlify.toml` has an `ignore` rule so commits that only touch `docs/`, `knowledge/`, `.claude/` or `crew/` don't trigger a production deploy. About **20 deploying Approves a month** fit the Free plan (15 credits each, 300 a month). |
| D-18 | CSP for Supabase | The Content-Security-Policy `connect-src` allows the Supabase project origin over `https:` and `wss:`. `site/_headers` carries a placeholder host the owner replaces at deploy time. |
| D-19 | Wage occupations | The wage snapshot covers **44 occupations**: the original 40 plus 11-9141, 49-9071, 41-9022 and 41-9021. The full list still fits the BLS v1 daily limit. |
| D-20 | Cost and effort | Estimated cost per run is **$0.11–$0.28**. The global monthly spend cap is derived from it. Every crew step uses the effort level Claude's docs recommend for rule-applying JSON (`high`), and each step's effort is tested on the sample businesses before launch. *Cap derivation superseded by D-42 (dollar caps; no monthly run cap).* |
| D-21 | SDK retries | The Anthropic SDK client is created with **`maxRetries: 0`**. Retries are handled by our own step runner, so the 45-second step timeout is a real limit. *Amended by D-49: 24 s.* |
| D-22 | Console deny-list | The deny-list matches **secret file paths and names** (`.env` files, key and token files, Netlify config), not the words "secret", "credential" or "token". `design-tokens` and `secrets-least-privilege` stay editable, with tests for both. *Extended by D-32.* |
| D-23 | Schema bounds | Schemas sent to the Claude API carry **no min/max keywords**. Bounds are enforced with zod after parsing. |
| D-24 | Visual design | Role cards are **opaque**: Liquid Glass is for controls and navigation only. The default glass must pass contrast **without** relying on `prefers-reduced-transparency`. |
| D-25 | `fable` check in CI | The meta-agent's frontmatter check script (`scripts/check-agent-frontmatter.py`) runs in CI on every push and fails on `model: fable` or any other broken agent or skill frontmatter. |
| D-26 | Offline API | The service worker treats `/api/*` as **network-only**: never cached; offline returns a 503 JSON error. *Offline body and behavior detailed by D-44.* |
| D-27 | Retries and quotas | A live run counts **once** against the user's 3 per day, when it starts. Retrying a failed crew step inside that run is free, **up to 2 retries per step**. A run that fails because of **our** error does not count. Every API call, retries included, still counts toward the global daily and monthly **spend** caps. *Attempt counting made server-side by D-35; diagnostics and console spend are separate ledgers (D-42).* |
| D-28 | Banned words scope | The D-16 ban applies to **claims and marketing copy**, not to controls: a "Save" button is fine. |
| D-29 | Manual wage refresh | The wage refresh workflow also has a **manual trigger** (`workflow_dispatch`), so the owner can run it once from GitHub to produce the real snapshot (this build environment can't reach `api.bls.gov`). |
| D-30 | Agent brains and names | Build-team models: **opus** for the orchestrator, software-architect, security-engineer, agent-console-engineer and diagnostic-crew-engineer; **sonnet** for the other nine (the meta-agent moves from opus to sonnet); no build role is small enough for haiku. Crew runtime models stay as D-08 (Sonnet 5.5 for steps 1, 2, 4; Haiku 5.5 for steps 3, 5). Every agent has a first name and personality; crew names and personalities appear on the public Meet the Crew page but are never part of a crew system prompt. Full table: [agent-brains.md](agent-brains.md). *Amended by D-47: a 15th build agent, supabase-auth-engineer (sonnet).* |
| D-31 | Enforcing code location | Everything that enforces a control lives in **`netlify/functions/_lib/`**, which the Agent Console can never edit: sign-in and role checks, Origin/CSRF checks, quotas and the run ledger client, the spend ledger, the Claude client, the path guard (`policy.ts`), the zod schemas, `economics.ts` and the crew step settings. `src/lib/economics.ts` and `src/lib/schemas/` are blocked from console edits. A build check (`scripts/check-function-imports.mjs`) fails if a function bundle includes a code file from `site/`, `src/`, `docs/`, `.claude/` or `crew/`. Amends D-12 and the D-04 file location. |
| D-32 | Console deny-list, round three | Added to the hard deny-list: `site/console/**`, `site/sw.js`, `site/manifest.webmanifest`, `src/lib/economics.ts`, `src/lib/schemas/**`, auto-discovered tool config files anywhere (`*.config.{js,cjs,mjs,ts,mts,cts}`, `.babelrc*`, `.postcssrc*`, `tsconfig*.json`, `jsconfig.json`, `.browserslistrc`), and any file imported by `netlify/functions`. The console may edit only the **body** of `.claude/agents/**` and `.claude/skills/**` files, never their frontmatter. Amends D-12 and D-22. |
| D-33 | Crew settings pinned in code | Each crew step's `model`, `max_tokens` and `effort` are pinned in `netlify/functions/_lib/crew-steps.ts`. A build check fails if a `crew/*.md` frontmatter disagrees with the pins, and the runtime refuses any model not in `data/pricing.json`. Agent and crew frontmatter is parsed with a strict YAML-only parser (no JavaScript frontmatter engine). Amends D-08 (where the settings are enforced, not their values). |
| D-34 | Tests and deploys | Deploys are **not gated on tests**. Approve still commits to `main` and triggers the redeploy (D-12). The Netlify build runs the typecheck and bundling only, never tests or other console-editable code, because on the Free plan every env var is visible to the build (D-13). The tests run in GitHub Actions on every push. Amends D-25. |
| D-35 | Server-side step attempts | Before calling Claude, the step handler checks run ownership and claims an attempt with a conditional write on `runs/{runId}/step-{n}/attempts`; a 4th attempt is refused without a Claude call. Handlers catch every error and never throw, so Netlify's automatic background-function retries (after 1 and 2 minutes) can't add Claude calls beyond D-27. Implements D-27. |
| D-36 | Wage snapshot stays on the server | `data/wages-snapshot.json` is loaded only by Netlify Functions and the offline report build. It is never served to or precached by the browser. Amends the docs index and doc 03. |
| D-37 | Annual wage series | Requesting the annual median (data type `13`) is allowed for **any** occupation with no published hourly median. Hourly = annual ÷ 2,080, labeled **derived**. Amends D-03. |
| D-38 | Wage fetch robustness | `scripts/fetch-oews.mjs` retries HTTP 429 and 5xx with backoff inside the daily query budget, keeps a resume cursor, and has the D-06 fallbacks built: BLS downloadable OEWS files first, PayCrunch last. **National and Florida statewide are both required areas.** Tests use fixtures only (this sandbox can't reach `api.bls.gov`). Implements D-05 and D-06. |
| D-39 | Economics golden tests | Golden tests check hand-calculated values, including $24.18/hour → **$4,191.12/month** (24.18 × 173.33 = 4,191.1194) and **$50,294.40/year**. They target `netlify/functions/_lib/economics.ts` (D-31) and stay skipped until that module exists; a reference module in the bls-data-engineer knowledge folder runs the same values today. |
| D-40 | Console access through Supabase | The separate console password is dropped (no `CONSOLE_PASSWORD_HASH`, `CONSOLE_PEPPER`, password lockout or password re-entry). The Agents page (`/console`), agent chat and Approve require a Supabase sign-in **and** the `super_admin` role, checked by the server on every request. **Approve requires a sign-in within the last 15 minutes.** Origin checks, the audit log and the `CONSOLE_ENABLED` kill switch stay. |
| D-41 | Secret names | `ANTHROPIC_API_KEY` (diagnostics), **`ANTHROPIC_API_KEY_CONSOLE`** (console chat, its own Anthropic workspace), `GITHUB_TOKEN` (the D-14 fine-grained PAT; replaces `GITHUB_TOKEN_CONSOLE`), `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and the server-only `SUPABASE_SECRET_KEY`. All set in the Netlify UI, production context, never in `netlify.toml`. Amends D-07 and D-14. |
| D-42 | Spend caps, round three | Diagnostics: **$5 a day and $20 a month**, **15 runs a day across all users**, **3 per user per day**. Console chat: **$3 a day and $10 a month**. There is no monthly run cap: at about $0.28–$0.31 worst case per run, $20 allows roughly 64–71 runs, so the dollar cap binds first. Supersedes the D-11 numbers (30 a day) and the D-20 cap derivation ($10 a day, $168 and 600 runs a month). |
| D-43 | Supabase Auth and run records | Sign-up, sign-in, sign-out and password reset with **email and password**, plus **Continue with Google**. A `profiles` table (role default `user`) where people read only their own row and can never change their role. A `diagnostic_runs` table, written only by Netlify Functions with the secret key, is the **source of truth for the run limits**; Netlify Blobs keeps run state, step attempts, the spend ledgers, proposals and the audit log. The sample report needs no sign-in. Amends D-07 (Supabase is now also a small database) and D-11 (where counters live). |
| D-44 | Offline and devices | Offline, the app shows the sample report; a live run says the user is offline. Offline `/api/*` calls get `503 {"error":{"code":"offline","message":...}}`. Real-device testing: the owner tests on an iPhone; Android is covered by emulator tests. Details D-26. |
| D-45 | Owner-written amounts | Dollar amounts the owner writes in the description (for example "repairs over $500 need my approval") are **allowed input**. The no-money check applies to crew **outputs** only, which refer to "the owner-set limit" instead of a figure. Also: city and county hints map a description to the right metro, with Florida statewide for places outside the 10 metros, and step 4 gets a `public_content` hard gate. |
| D-46 | Delray Beach test case | Test case only (Bayside Keys stays the public sample, D-15): a 14-person Delray Beach property manager whose owner is the broker of record **in addition** to the 14 staff, about **600 units on AppFolio** (connector marked unverified), repair approval limit **$500**. |
| D-47 | Supabase auth engineer | A 15th build agent, `supabase-auth-engineer` (Hollis, **sonnet**), owns the Supabase Auth design, the `profiles` and `diagnostic_runs` schemas with row level security, and the token and role checks. Security-engineer reviews all of its work. Amends D-30. |
| D-48 | Doc conflicts resolved | The team's resolutions of the round-three doc conflicts, recorded so docs can cite them; see the detail section. |
| D-49 | Fit inside Netlify's 30 s limit | Live runs showed step 1 killed by Netlify at **30 s** (synchronous function limit on this site), before our 45 s timeout could fire. Every Claude call now has a **24 s** timeout (`STEP_TIMEOUT`, logged and retried), each invocation ends by about 27 s, thinking is off on every step (effort stays `high`), `max_tokens` is tightened, and step 1 is split into **two calls in two invocations** (task list, then assessment). No background functions. Amends D-09, D-20, D-21 and D-33; see the detail section. |
| D-50 | Rate-limit run starts only | The only diagnostic rate-limit rule is on `/api/diagnostic/start` (5 per 3 minutes per IP). Step and report calls never get one: a run makes 6+ step calls since D-49, and they are bounded by sign-in, the per-run attempt counters (D-35) and the spend caps (D-42). The browser treats any HTTP 429 on a step as a wait, not a failed try. See the detail section. |
| D-51 | Cut-off answers are their own error; every call sized under 75% of max_tokens | `stop_reason: "max_tokens"` is logged as `OUTPUT_TRUNCATED` and answered as 503 `output_truncated` (502 `step_failed`, reason `output_truncated`, after 3 tries), never `upstream_unavailable`. Step 4 runs as two calls (gates, then risks and pilot steps), each `max_tokens` 2,500. Prompts cap list and field lengths; code repairs clear overshoots. A brokerage test fails if any call's expected answer is within 25% of its `max_tokens`. See the detail section. |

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
- If an occupation publishes annual wages only (D-37 allows this for any occupation), store the annual figure as `source: bls-api-v1, datatype 13` and derive hourly = annual ÷ 2,080, also labeled derived.
- Query budget (D-19): **44 occupations × 12 areas** (10 Florida metros, Florida statewide, national) = 528 series = **22 queries** of 25 series, plus 1 release probe = **23 of the 25 daily v1 queries**, leaving 2 for retries and conditional annual-median (`13`) requests. The 11 required areas alone (metros + statewide) are 484 series = 20 queries + 1 probe = 21, leaving 4. A resume cursor carries anything unfinished to the next UTC day. No v2 key is used (D-03). (The earlier 40-occupation line said "22"; the correct sum was 21.)
- v1 limits are counted per IP address. GitHub-hosted runners share IP ranges, so a run can be refused early; the resume cursor and the next scheduled or manual run finish the job.
- All money math lives in pure functions in `netlify/functions/_lib/economics.ts` (moved by D-31) and is covered by golden tests (D-39). No model produces a dollar figure.

### D-05, D-06: refresh and fallbacks

- `.github/workflows/refresh-wages.yml` runs on the 3rd of each month, plus daily from April 8 to May 20 to catch the annual OEWS release (next: 2027-04-08), **and on demand** from the Actions tab (`workflow_dispatch`, D-29). It runs `scripts/fetch-oews.mjs`, validates the result, writes a diff report, and opens a PR. A human merges the PR, and the merge deploys.
- For the workflow to open PRs, the repository setting *Settings → Actions → General → Allow GitHub Actions to create and approve pull requests* must be on. The workflow uses the built-in `GITHUB_TOKEN` with `contents: write` and `pull-requests: write`; no extra secret.
- Fallback order: BLS API v1 → OEWS downloadable files (`oesm25ma.zip`, `oesm25st.zip`, `oesm25nat.zip`) → PayCrunch state JSON (`https://paycrunch.co/api/v1/state-wages.json`, CC BY 4.0, credit link required, reject `estimated: true` records). Every record carries its `source`.

### D-07: Supabase Auth

> **Amended 2026-12-12 by D-40, D-41 and D-43.** Sign-in is email + password and Google (not magic link). A server-only `SUPABASE_SECRET_KEY` now exists, used only to write `diagnostic_runs`. Run counters moved from Blobs to Supabase. The bullets below that say otherwise are kept for history.

- The browser signs in with `@supabase/supabase-js`, using the project URL and **publishable (anon) key**. Both are safe in the browser. The **service-role/secret key is never used** in the browser, and is not needed at all.
- Each Netlify Function verifies the user's access token **server-side** on every request with `supabase.auth.getClaims(token)`. With asymmetric JWT signing keys, this verifies against the project's JWKS endpoint (`/auth/v1/.well-known/jwks.json`). The user ID is the token's `sub` claim ([getClaims](https://supabase.com/docs/reference/javascript/auth-getclaims), [JWTs](https://supabase.com/docs/guides/auth/jwts)).
  - Turn on asymmetric signing keys in the Supabase project. With a legacy shared HS256 secret, verify through the Auth server instead ([signing keys](https://supabase.com/docs/guides/auth/signing-keys)).
- Quota counters stay in **Netlify Blobs**, keyed by the Supabase user ID. Supabase is used for identity only, not as a database.
- **Free-plan limits:** 50,000 MAU, and free projects are **paused after 7 days of low activity** ([billing](https://supabase.com/docs/guides/platform/billing-on-supabase), [pausing](https://supabase.com/docs/guides/platform/free-project-pausing)). A paused project means nobody can sign in. The netlify-engineer must pick a mitigation and record it here: a weekly keep-alive, or a paid Supabase plan.
- Environment variables: `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (public); nothing secret for auth.
- **CSP (D-18):** `connect-src 'self' https://YOUR-PROJECT-REF.supabase.co wss://YOUR-PROJECT-REF.supabase.co`. The placeholder lives in `site/_headers`; the owner replaces `YOUR-PROJECT-REF` with the real project ref at deploy time. `_headers` doesn't apply to function responses, so each function sets its own headers. (The build guide calls the file `public/_headers`; in this repo the publish directory is `site/`, so it is `site/_headers`.)

### D-08, D-09: crew models and timing

| Step | Crew agent | Model | Effort | `max_tokens` | Target p95 | Hard timeout |
|---|---|---|---|---|---|---|
| 1 | Process Archaeologist | `claude-sonnet-5-5` | high | 8,000 | ≤ 30 s | 45 s |
| 2 | Org Designer | `claude-sonnet-5-5` | high | 8,000 | ≤ 30 s | 45 s |
| 3 | Connector Architect | `claude-haiku-5-5` | high | 4,000 | ≤ 15 s | 45 s |
| 4 | Approval Officer | `claude-sonnet-5-5` | high | 8,000 | ≤ 30 s | 45 s |
| 5 | Unit Economist | `claude-haiku-5-5` | high | 4,000 | ≤ 15 s | 45 s |

**Superseded by D-49 (2026-12-14).** The current pins (in `netlify/functions/_lib/crew/config.ts`) are:

| Step | Model | Effort | Thinking | `max_tokens` | Target p95 | Per-call timeout |
|---|---|---|---|---|---|---|
| 1 | `claude-sonnet-5-5` | high | off | 2,500 task list + 2,000 assessment (two calls) | ≤ 15 s each | 24 s |
| 2 | `claude-sonnet-5-5` | high | off | 2,500 | ≤ 15 s | 24 s |
| 3 | `claude-haiku-5-5` | high | off | 2,000 | ≤ 10 s | 24 s |
| 4 | `claude-sonnet-5-5` | high | off | 3,000 | ≤ 20 s | 24 s |
| 5 | `claude-haiku-5-5` | high | off | 2,000 | ≤ 10 s | 24 s |

- **Effort (D-20):** every step runs at `high`, the effort Claude's docs recommend as the starting point for Sonnet 5.5 and for strict instruction following on Haiku 5.5. The docs warn that at `low`/`medium` with structured outputs Sonnet 5.5 often answers rule-applying tasks without thinking first. Sonnet steps also use adaptive thinking and end their system prompt with "Think the problem through before you answer." Before launch, the diagnostic-crew-engineer runs an effort sweep per step on the sample businesses (eval set), one variable at a time, and records the chosen level and its p95 here. A step that can't hold p95 ≤ 30 s at the chosen effort moves to a background function (D-09).
- Every step uses structured outputs (`output_config.format` with a JSON schema) and zod validation. Forced `tool_choice` returns a 400 on Opus 5.5 and Sonnet 5.5, so it is never used.
- **Schema bounds (D-23):** the JSON Schema sent to the API contains no `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf`, `minLength`, `maxLength`, `maxItems` or `minItems` above 1. Those bounds live only in the zod schema, which checks the parsed output.
- **Timeout and retries (D-21, D-27):** the SDK client is created with `maxRetries: 0` and `timeout: 45_000`, so one attempt can never run past 45 s. Each attempt is its own call to `/api/diagnostic/step`. Our step runner records attempts in the run's Blobs state and allows **up to 2 retries per step** (3 attempts), retrying on timeout, network error, HTTP 429/500/529, `stop_reason: "max_tokens"` and output that fails validation. It doesn't retry a `refusal`.
- Check `stop_reason` for `refusal` and `max_tokens` before reading the output.
- Sonnet steps may use the server-side fallbacks beta (`fallbacks: "default"`). Haiku 5.5 has no server-side refusal fallback; on a refusal, the step returns a clear error and the run can be resumed.
- The diagnostic-crew-engineer measures p95 for every step on the eval set before launch. Any step over 30 s p95, or with any run over 45 s, moves to a background function that writes its result to Blobs while the client polls (D-09).
- **Estimated cost per run** (D-20; estimates from assumed token counts at current prices, replace with measured usage): about **$0.11–$0.28 per run** with no retries; the worst case with every step using its full `max_tokens` is about $0.31. At the global cap of 30 runs a day, that is about $3.30–$8.40 a day before retries. Higher effort uses more output tokens, so the sweep must re-measure cost as well as latency. Source: `knowledge/diagnostic-crew-engineer/examples/03-cost-per-run.mjs`.

### D-11: live-run limits

> **Superseded 2026-12-12 by D-42 (numbers) and D-43 (where counts live).** Now: 3 per user per day, 15 per day across all users, diagnostics $5/day and $20/month, no monthly run cap; run counts live in the Supabase `diagnostic_runs` table. The table and bullets below are kept for history.

| Limit | Value | Where enforced |
|---|---|---|
| Per signed-in user | 3 per day | Blobs key `quota/{userId}/{YYYY-MM-DD}` (Eastern date), conditional writes |
| All users | 30 per day | Blobs key `quota/_global/{YYYY-MM-DD}` (Eastern date), conditional writes |
| Monthly | `MONTHLY_RUN_CAP` runs and `MONTHLY_SPEND_CAP_USD` (estimated spend from API `usage`) | Blobs key `quota/_global/{YYYY-MM}` (Eastern month) |
| Backstop | Spend limit set in the Anthropic Console | Anthropic |

- A run is charged once, at `/api/diagnostic/start`, against all three counters. The order is user, then global daily, then monthly. If a later counter refuses, the earlier charges are rolled back.
- **Retries (D-27):** retrying a failed step inside a run is free for the user, up to 2 retries per step. If the run still fails because of **our** error (our code, a Claude API error or overload, a timeout, or output that fails validation after the retries), the user's charge is refunded with a conditional write on `quota/{userId}/{date}`. A run stopped because of the input (flagged off-topic or not a small business) or a model refusal is not refunded. The global run counters are never refunded.
- **Spend caps count every API call**, retries included: the spend ledger adds each call's `usage` cost to `DAILY_CAP_USD` (day) and `MONTHLY_SPEND_CAP_USD` (month). When either cap is reached, new runs are refused and in-flight retries stop.
- The reset time is shown in the UI: "Resets at midnight Eastern."
- **Monthly cap value (D-20):** `MONTHLY_RUN_CAP=600` and `MONTHLY_SPEND_CAP_USD=168` (600 runs × $0.28, the high end of the per-run estimate). `DAILY_CAP_USD=10` stays: 30 runs × $0.28 = $8.40 plus room for retries. All three are read from environment variables. If the owner raises the run cap, the spend cap follows the same formula (runs × $0.28). Running all 30 daily runs every day would be 930 runs and about $260 a month; the 600-run cap is what bounds the month.

### D-12, D-14: Agent Console commits

> **Amended 2026-12-12 by D-31, D-32, D-40 and D-41.** The token's env var is `GITHUB_TOKEN`. The deny-list grows (D-32) and enforcing code moves to `netlify/functions/_lib/` (D-31). The console is opened with a Supabase sign-in and the `super_admin` role (D-40).

- Approve → the server re-checks the session, the path allow-list, sizes and the base SHA → one atomic commit through the Git Data API → `PATCH refs/heads/main` (no force) → Netlify builds production.
- Token: a fine-grained PAT with access to this repository only, permissions **Contents: Read and write** and Metadata: Read (automatic), and an expiry of 90 days or less. It is stored as the secret env var `GITHUB_TOKEN_CONSOLE`. Never grant Workflows, Pull requests or Administration.
- Because commits go straight to `main`, the **hard deny-list is the key safety control**. The allow-list is `site/**`, `src/**`, `docs/**`, `.claude/agents/**`, `.claude/skills/**` and `crew/**`. Agents can never change `netlify/**`, `netlify.toml`, `scripts/**`, `.github/**`, `package.json`, lockfiles or `.claude/settings*`, so the gate can't be weakened from the console. Every approval is written to the audit log.
- **Secret-file deny rules (D-22)** apply anywhere in the tree, including inside allowed folders. They match paths and file names, never words inside a name:
  - env files: a file name of `.env` or starting `.env.` (for example `site/.env.local`)
  - key and certificate files: extensions `.pem`, `.key`, `.p12`, `.pfx`, `.jks`, `.keystore`; file names starting `id_rsa`, `id_ecdsa` or `id_ed25519`
  - token and credential files: `.npmrc`, `.netrc`, `.pypirc`, `.git-credentials`, `credentials.json`, `token.json`, `tokens.json`, `secrets.json`, `secrets.yml`, `secrets.yaml`, `secrets.toml`, `.secrets`, and any file ending `.token`
  - Netlify config and state: `netlify.toml`, `_headers` and `_redirects` (by file name, in any folder), and anything under `.netlify/`
  - The old word rule (`/secret|credential|token/i`) is gone: it also blocked `.claude/skills/design-tokens/SKILL.md` and `.claude/skills/secrets-least-privilege/SKILL.md`. Tests assert both stay editable and every rule above still denies. Reference tests: `knowledge/security-engineer/examples/01-path-guard.test.mjs` and `knowledge/agent-console-engineer/examples/02-atomic-commit.test.mjs`.
- Branch protection on `main` must not require PRs, or console commits will be rejected. If the owner later adds a ruleset that requires PRs, D-12 has to change.

### D-13: Netlify Free plan constraints

| Constraint | Effect |
|---|---|
| Rate limiting: 2 code-based rules per project | Use them for (1) `/api/diagnostic/start` per IP and (2) `/api/console/chat` per IP (D-40; `/api/console/login` no longer exists). Other limits use Supabase (`diagnostic_runs`) and Blobs counters. |
| Environment variable scopes are a paid feature | All env vars are visible to builds and functions. Never read secrets in front-end code. The build fails if a secret value appears in the output (Netlify secret scanning). |
| Site-wide password protection is Pro+ only | The Agent Console relies on Supabase sign-in plus the `super_admin` role, checked server-side (D-40; the earlier console password is dropped). |
| Credit-based usage limits | Functions, Blobs and bandwidth count against the Free plan's monthly credits. The netlify-engineer tracks usage and alerts the owner before the limit. |
| Production deploys cost 15 credits each; the Free plan has 300 a month, and at 0 every project on the account is paused | **D-17:** about 20 deploying Approves a month fit. `netlify.toml` sets `ignore = "bash ./scripts/netlify-ignore.sh"`, which skips the build (exit 0) when a commit only touches `docs/`, `knowledge/`, `.claude/` or `crew/`. Trade-off: a commit that only changes `crew/*.md` or `.claude/agents/*.md` goes live with the next deploy that touches other files (or a manual "Trigger deploy" in the Netlify UI), because crew specs and the console's agent manifest are bundled at build time. |
| AI Gateway billing | Always set our own `ANTHROPIC_API_KEY` and `ANTHROPIC_API_KEY_CONSOLE` in the Netlify UI (D-41). Without it, Netlify's AI Gateway can bill model use in credits (about 180 credits per $1), which would exhaust the Free plan quickly. |
| Background functions | Available on credit-based plans, Free included (doc 04). Confirm in the Netlify UI before relying on D-09's fallback. |

### D-15: the public sample report

- Business: **"Bayside Keys Property Management"**, a hypothetical 14-person residential property management company in the Tampa–St. Petersburg–Clearwater metro (OEWS area `0045300`). It manages about 420 rental units.
- Staff (hypothetical): owner/broker, 3 property managers, a leasing agent, a bookkeeper, an office manager, a receptionist, a maintenance coordinator, 4 maintenance technicians, and a marketing/leasing assistant.
- The report is produced once, offline, by running the real crew. Its costs are computed by the real `economics.ts` from the real snapshot, then committed as `site/sample/report.json`. The page loads that file; **no API call**. A banner reads "Sample report for a hypothetical company." It is regenerated when the snapshot or pricing changes.

### D-16: labeling estimates

- Every agent cost shows **"Estimate"** and an expandable "Assumptions" list: model, tasks per month, tokens per task, review minutes, connector subscriptions, and the wage source and data year.
- Ranges (low–high) are shown, never a single "savings" number.
- Banned copy: "save", "savings", "replace your staff", "headcount reduction". QA has a test that fails the build if these words appear in claims or marketing copy.
- **Button labels are exempt (D-28):** controls such as a "Save" button, a "Save draft" action or `aria-label`s on controls may use the word. The ban covers headings, body text, cost labels, report text, share text and store/listing copy. The QA test checks copy strings and skips strings marked as control labels.

### D-17 to D-29: round-two decisions (2026-12-11)

- **D-17 deploy credits.** The ignore script is `scripts/netlify-ignore.sh`: it builds (exit 1) when `CACHED_COMMIT_REF` is empty or unknown, so the first deploy always runs, and otherwise skips (exit 0) only if every changed path is under `docs/`, `knowledge/`, `.claude/` or `crew/`. Ignore rules don't cancel builds started by a build hook.
- **D-18 CSP.** See D-07. `wss:` is allowed for Supabase Realtime, which the Auth client may open; plain sign-in only needs `https:`.
- **D-19 occupations.** Added: 11-9141 Property, Real Estate, and Community Association Managers; 49-9071 Maintenance and Repair Workers, General; 41-9022 Real Estate Sales Agents; 41-9021 Real Estate Brokers. Agent and hybrid roles must still map to a listed occupation; these four are mainly for costing the human roles of the D-15 sample company (property managers, maintenance technicians, leasing agent, owner/broker). The plan is `docs/data/oews-series-plan.json`.
- **D-20 effort and cost.** See D-08, D-09 and D-11.
- **D-21 retries.** See D-08, D-09.
- **D-22 deny-list.** See D-12, D-14.
- **D-23 schema bounds.** Crew specs in `crew/*.md` hold the wire schema (no bounds) and a "Bounds checked in code" list that zod enforces.
- **D-24 visual design.** Glass is used only on navigation, toolbars, tab bars and sheets. Text on glass must meet WCAG AA contrast against the worst-case backdrop with the default (not reduced-transparency) styles, because Safari doesn't support `prefers-reduced-transparency`.
- **D-25 CI.** `.github/workflows/ci.yml` runs `python3 scripts/check-agent-frontmatter.py` (frontmatter on line 1, required fields, allowed `model` and `color` values, no `fable`, every `skills:` entry exists) and the repo's script tests.
- **D-26 offline API.** Approved: network-only for `/api/*`.
- **D-27 retries and quotas.** See D-11.
- **D-28 banned words.** See D-16.
- **D-29 manual refresh.** In GitHub: Actions → *Refresh wage snapshot* → *Run workflow*. It opens a PR with `data/wages-snapshot.json` and a diff report; merging it deploys.

### D-30: agent brains and names

- Build-team names: Marlow (orchestrator), Quill (meta-agent), Theo (software-architect), Dana (bls-data-engineer), Kit (pwa-mobile-engineer), Juno (frontend-engineer), Rook (security-engineer), Ezra (agent-console-engineer), Iris (diagnostic-crew-engineer), Rosa (smb-operations-analyst), Sable (ui-designer-apple-liquid-glass), Wren (ux-designer-apple-hig), Piper (qa-engineer), Nico (netlify-engineer).
- Crew names (public): Margo (Process Archaeologist), Felix (Org Designer), Bridget (Connector Architect), Grace (Approval Officer), Penny (Unit Economist). The Meet the Crew page says plainly that they are AI agents, uses no D-16 banned words, and is static (no API call).
- Opus was considered for the Approval Officer and not chosen: code already adds any required gate it misses, and Opus would roughly double that step's cost. The effort sweep and eval set (D-20) can reopen this.
- Agent files use the aliases `opus`/`sonnet`/`haiku` (D-10). Crew specs use full Claude API model IDs because they are sent to the API.

---

## Round three: decisions of 2026-12-12 (D-31 to D-48)

The owner made these after interviewing the software-architect (Theo), bls-data-engineer (Dana), security-engineer (Rook), pwa-mobile-engineer (Kit) and smb-operations-analyst (Rosa).

### D-31, D-32, D-33, D-34: the console can't weaken its own controls (amends D-12, D-22, D-25)

- **Where enforcing code lives (D-31):** `netlify/functions/_lib/` holds `auth.ts` (Supabase token, role, recent sign-in, Origin), `runs-ledger.ts` (Supabase `diagnostic_runs` calls), `spend.ts` (Blobs spend ledgers), `claude.ts`, `policy.ts` (path guard), `schemas/`, `economics.ts`, `wages.ts`, `crew-steps.ts` (pins) and `github.ts`. `netlify/**` was already deny-listed. `src/` keeps only browser code with no security role.
- **Import check (D-31):** `scripts/check-function-imports.mjs` (owner: software-architect, reviewed by security-engineer) runs in the Netlify build after bundling and in CI. It reads esbuild's metafile for every function and fails if any input path that is code (`.js`, `.mjs`, `.cjs`, `.ts`, `.mts`, `.cts`, `.json` imported as a module) starts with `site/`, `src/`, `docs/`, `.claude/` or `crew/`. Crew specs and agent bodies reach functions only as **text**, through generated manifests whose settings come from `_lib` (D-33). Doc 05's old rule "any file that imports from netlify/functions" pointed the wrong way; the rule is "any file **imported by** netlify/functions".
- **Deny-list additions (D-32):** see the D-32 row. Frontmatter protection: for `.claude/agents/**` and `.claude/skills/**`, the server parses the current file and the proposed file and refuses the proposal unless the frontmatter block is byte-identical. A new agent or skill file can't be created from the console (it would need new frontmatter).
- **Crew pins (D-33):** `crew-steps.ts` holds `{step, model, maxTokens, effort, thinking}` for steps 1–5 (the D-08 table). `scripts/check-crew-pins.mjs` fails the build if a `crew/*.md` frontmatter differs. At runtime the Claude client refuses any model ID that isn't a key of `data/pricing.json` `models`. Frontmatter is parsed with a YAML-only parser (`yaml` package, `parse()` with the core schema), never `gray-matter` with its default engines, which can evaluate `---js` frontmatter.
- **No editable code where secrets are (D-34):** the Netlify build command runs `tsc --noEmit`, the agent/crew manifest generators (which read Markdown as data), `check-function-imports.mjs`, `check-crew-pins.mjs` and esbuild. It runs no test files and no tool config from the repo outside deny-listed paths. Unit, script and eval tests run in GitHub Actions (`ci.yml`) on every push; a failing test doesn't block the Netlify deploy, so the owner watches CI.

### D-35: attempts are claimed before Claude is called (implements D-27)

Step handler order: verify token → load `runs/{runId}/meta` and check `ownerId === sub` (404 otherwise) → return the stored output if the step is done → claim an attempt on `runs/{runId}/step-{n}/attempts` with `onlyIfNew` / `onlyIfMatch` (refuse if 3 are used) → check the spend caps → call Claude → record usage → write the output with `onlyIfNew`. The handler wraps everything in `try/catch` and always returns a response (in a background function it writes a failed status instead of throwing), so Netlify's automatic retries of background functions find the attempt already claimed.

### D-36, D-37, D-38, D-39: wage data (amends D-03; implements D-05, D-06)

- **Server-only snapshot (D-36):** functions import `data/wages-snapshot.json`. The browser gets wage figures only inside a report: a live report from `/api/diagnostic/report`, or the sample at `site/sample/report.json`. The service worker never precaches the snapshot.
- **Annual series (D-37):** for any cell whose hourly median is not published, the fetch script may request data type `13`. It stores `medianAnnual` (published), `medianHourly = annual ÷ 2,080` and `medianMonthly = hourly × 173.33`, both listed in `derivedFields`. This covers occupations whose metro tables show annual only (for example 41-9021 and 41-9022).
- **Fetch script (D-38):** retries 429/500/502/503/504 and network errors with exponential backoff and jitter (2 s, 4 s, 8 s, at most 3 retries per request), and every retry counts against the 25 daily queries. A `REQUEST_NOT_PROCESSED` body (daily threshold) stops the run and writes the cursor. The cursor (`data/.oews-cursor.json`) records the data year, the series still to fetch and the partial results, and the next run continues from it. Fallbacks for cells still missing after the API: the BLS downloadable files (`oesm{YY}ma.zip`, `oesm{YY}st.zip`, `oesm{YY}nat.zip`), then PayCrunch `state-wages.json` for Florida statewide only, labeled lower fidelity. The 12 areas are all required; the plan's `required` flags are `true` for national and Florida statewide.
- **Golden tests (D-39):** `tests/economics.test.mjs` holds the hand-calculated cases. Orchestrator ruling: an app `economics.ts` would be building the app, so the tests target `netlify/functions/_lib/economics.ts` and skip themselves until it exists. The same values run today against `knowledge/bls-data-engineer/examples/04-economics-reference.mjs`, which is reference material and never ships.

| Input | Formula | Expected |
|---|---|---|
| $24.18/hour (43-3031, Miami 0033100, May 2025) | 24.18 × 173.33 = 4,191.1194 | **$4,191.12/month** (derived) |
| $24.18/hour | 24.18 × 2,080 | **$50,294.40/year** (derived) |
| $50,300/year published (annual series) | 50,300 ÷ 2,080 = 24.1827 | **$24.18/hour** (derived) |

### D-40, D-41, D-43: Supabase sign-in, roles and the console (amends D-07, D-13, D-14)

- **Sign-in methods:** email + password (sign up with email confirmation, sign in, sign out, forgot password with a reset link) and Continue with Google (`supabase.auth.signInWithOAuth({ provider: 'google' })`). The browser uses only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`.
- **Every function, every request:** read `Authorization: Bearer`, verify with `supabase.auth.getClaims(token)`, require `role === "authenticated"` and `is_anonymous !== true` (anonymous Supabase users are rejected), take the user ID from `sub` only. Console functions then read the caller's `profiles.role` with the caller's own token (row level security returns only their row) and require `super_admin`. The role is read from the table on every request, not from a token claim, so removing the role takes effect at once.
- **Recent sign-in for Approve (D-40):** the access token's `amr` claim lists each sign-in method with a Unix `timestamp`. Approve requires the newest `amr` entry whose method is `password`, `oauth`, `otp`, `magiclink` or `recovery` (never `token_refresh`) to be at most 900 seconds old; otherwise it returns `401 {"error":{"code":"reauth_required"}}` and the UI asks the owner to sign in again. Console sessions also end after 15 minutes idle (last-seen time kept in Blobs per `session_id`) and 8 hours after sign-in. The supabase-auth-engineer verifies the `amr` behaviour against a real project before launch (see open items in doc 08).
- **Secret key (D-41, D-43):** `SUPABASE_SECRET_KEY` (an `sb_secret_...` key) bypasses row level security, so it lives only in Netlify Function env vars (production context) and is used only by `_lib/runs-ledger.ts` to call three database functions: `claim_diagnostic_run`, `finish_diagnostic_run` and `refund_diagnostic_run`. Those functions are `security invoker`, owned by `postgres`, and `execute` is revoked from `public`, `anon` and `authenticated` and granted only to `service_role`. Clients have no insert, update or delete grant on either table. This replaces the earlier advice never to set a service-role key.
- **Where counts live (D-43):** `diagnostic_runs` is the source of truth for the per-user (3) and global (15) daily run limits; a claim takes a transaction-level advisory lock on the Eastern date, counts, and inserts in one call. Netlify Blobs keeps run state and outputs, step attempts (D-35), the diagnostics and console spend ledgers (D-42), console proposals, console idle times and the audit log. If Supabase is paused or down, new runs are refused (nobody can sign in then anyway).
- **Rate-limit rules (D-13):** the second Free-plan code rule moves from the removed `/api/console/login` to `/api/console/chat`. The first stays on `/api/diagnostic/start`.
- Design and tested examples: [08-auth-and-roles.md](08-auth-and-roles.md) and `knowledge/supabase-auth-engineer/`.

### D-42: caps and env vars (supersedes D-11 numbers and the D-20 derivation)

| Env var | Value | Meaning |
|---|---|---|
| `USER_DAILY_RUNS` | 3 | Live diagnostics per user per Eastern day |
| `GLOBAL_DAILY_RUNS` | 15 | Live diagnostics per Eastern day, all users |
| `DIAG_DAILY_SPEND_CAP_USD` | 5 | Diagnostics spend per Eastern day (every API call, retries included) |
| `DIAG_MONTHLY_SPEND_CAP_USD` | 20 | Diagnostics spend per Eastern month |
| `CONSOLE_DAILY_SPEND_CAP_USD` | 3 | Console chat spend per Eastern day |
| `CONSOLE_MONTHLY_SPEND_CAP_USD` | 10 | Console chat spend per Eastern month |

- **Monthly run cap:** removed (`MONTHLY_RUN_CAP` is gone). $20 ÷ $0.31 ≈ 64 runs and $20 ÷ $0.28 ≈ 71 runs at the high end, or about 180 at the $0.11 low end **(derived)**, so the dollar cap always binds before the old 600-run cap. 15 runs × $0.31 = $4.65 fits under the $5 daily cap **(derived)**.
- Console calls are now in a ledger of their own (`spend/console/...`), which resolves the D-27 conflict that console calls weren't counted anywhere.
- **Anthropic Console backstop:** two workspaces with their own keys. Diagnostics workspace (`ANTHROPIC_API_KEY`): monthly spend limit just above $20 (for example $21). Console workspace (`ANTHROPIC_API_KEY_CONSOLE`): just above $10 (for example $11).
- The Claude client sets `baseURL: "https://api.anthropic.com"` explicitly and refuses to start if `ANTHROPIC_BASE_URL` is set, so Netlify's AI Gateway can never bill model use in credits.

### D-44: offline and devices (details D-26)

- The sample report (`/sample`, data `site/sample/report.json`) is precached and works offline. `/diagnostic` shows "You're offline. Live diagnostics need a connection." with a link to the sample, and the Run button is disabled.
- Offline `/api/*` body: `{"error":{"code":"offline","message":"You're offline. Live diagnostics need a connection."}}`, status 503.
- The owner tests on an iPhone (Safari, Home Screen web app). Android is covered by Playwright emulation (Pixel profile) in CI; no Android device lab.

### D-45, D-46: crew input and the Delray Beach case

- Owner-written dollar amounts are part of the description and pass input validation. Crew outputs still carry no money: the currency-pattern check runs on output text only, and gates describe thresholds as "the owner-set limit" (for example "repairs above the owner-set limit").
- County and city hints: step 1 receives a hint table (city/county → metro code, for example Delray Beach and Palm Beach County → `0033100`). A place outside the 10 metros maps to Florida statewide (`1200000`), never to a nearby metro.
- Step 4 gets a `public_content` hard gate (doc 01 §4 hard gate 6: publishes public content or changes ad spend), and step 1 a matching task flag.
- The Delray Beach case lives at `tests/evals/businesses/pm-delray-14.json` with Rosa's 12 known crew mistakes as checks.

### D-47: the 15th build agent (amends D-30)

`supabase-auth-engineer`, persona **Hollis**, model **sonnet**: auth work follows official Supabase patterns and is tested (row level security SQL against Postgres, token checks with `node --test`), and every change is reviewed by the security-engineer on opus. Build team: 5 opus, 10 sonnet.

### D-48: doc conflicts resolved (2026-12-12)

| Conflict | Resolution |
|---|---|
| Sample report path (D-15 vs docs 03/04/06) | File `site/sample/report.json`, served at `/sample/report.json`; page `/sample` |
| Connector prices (`data/connectors.json` vs `pricing.json.connectors`) | `data/connectors.json` holds connector MCP status **and** price ranges with sources; `data/pricing.json` holds model prices and assumption defaults only |
| Doc 04 §4.1 `benefitsLoad` and percentile ranges | Removed. The human side uses the median hourly wage only (D-03, D-04); ranges come from the crew's workload ranges |
| Query count (docs index "22") | 23 queries: 22 batches + 1 probe (D-19) |
| Routes | Pages: `/`, `/sample`, `/diagnostic`, `/signin`, `/crew`, `/console`. API: `/api/diagnostic/{start,step,report}`, `/api/console/{agents,chat,proposals,approve,reject}` |
| Test layout and script names | `tests/` (not `test/`); the wage script is `scripts/fetch-oews.mjs` |
| `annual / 12`, "Savings %" | Monthly = hourly × 173.33 (D-04); no savings figure anywhere (D-16) |
| Description length | 80–6,000 characters |
| Console chat caps | ≤ 8,000 characters per message, ≤ 20 turns, ≤ 60,000 characters in total |
| Console idle timeout | 15 minutes; 8 hours absolute |
| "Scoped to Functions" env vars | Not possible on the Free plan (D-13); every env var is visible to the build, hence D-34 |
| `SESSION_SECRET`, `CONSOLE_SESSION_SECRET`, `MONTHLY_SPEND_CAP_USD=150` | All removed: Supabase tokens replace the console session cookie (D-40); caps per D-42 |
| `GITHUB_TOKEN_CONSOLE` | `GITHUB_TOKEN` (D-41) |
| Background function auto-retries | Covered by D-35 |

## 2026-12-14: D-49

### D-49: fit every step inside Netlify's 30-second limit (amends D-09, D-20, D-21, D-33)

**Why.** After commit `7150fd1`, live runs still failed at step 1. The Netlify log showed the `diagnostic-step` function ending at 30,000–30,356 ms: the platform's synchronous limit on this site is **30 s**, not the 60 s D-09 assumed. Our 45 s SDK timeout never fired, so nothing was logged, and the browser saw a bare 502 and wrongly said "You went offline during the run." Step 1's one answer was about 11,400 characters of JSON for the 14-person Tampa brokerage (about 3,500–3,800 output tokens before any thinking), which at Sonnet 5.5's typical output speed takes roughly 30 s or more.

**What changed.**
- **Time budget.** `NETLIFY_SYNC_LIMIT_MS = 30_000`, `STEP_FUNCTION_BUDGET_MS = 27_000`, `SDK_TIMEOUT_MS = 24_000`. Each call's timeout is the smaller of 24 s and what is left of the 27 s budget after the handler's own Blobs work (never under 5 s). A call that runs out fails as our own error, logged with `reasonCode: "STEP_TIMEOUT"`, answered as `503 upstream_unavailable` with `reason: "step_timeout"` (retryable) and, after the third attempt, `502 step_failed` with the same reason (refunded, D-27).
- **Thinking off on every step.** Sonnet 5.5 rejects `{type: "disabled"}`, so Sonnet steps send `{type: "between_tools"}` (valid at effort `high`); Haiku steps send `{type: "disabled"}`. Effort stays `high` (D-20). The "Think the problem through" line is removed from the prompts. Thinking tokens count against `max_tokens` and add latency that the 30 s limit can't afford.
- **Tighter `max_tokens`** per the table above, with prompt caps on list sizes and text lengths.
- **Step 1 in two calls, each its own invocation.** Call 1 (`2-inventory`): business, processes and tasks (at most 8 processes and 15 tasks asked for; more than 20 are cut with a note). Call 2 (`2-assessment`): the risk flags and readiness scores per task, assumptions and gaps. Code merges them into the unchanged Step1Output v2, so steps 2–5, the report and the sample are unchanged. `/api/diagnostic/step` answers the first call with `status: "continue"`; the browser calls step 1 again. Each call counts toward spend; each part has its own attempt counter (3 each).
- **Error screen.** "You went offline" only when `navigator.onLine` is false. A server timeout (our `step_timeout`, or Netlify's bare 502/504) shows "This step took too long. Try again." with Resume.
- **Agent Console chat** (same limit): its Claude call has a 24 s timeout, shortened by however long the sign-in and spend checks took, and the proposal check against main must finish by 26 s, so the stream closes by about 27 s. A call that runs out sends an `error` event with code `chat_timeout` (logged as `reasonCode: "CHAT_TIMEOUT"`; the spend reservation stands) and the page says "The agent took too long to answer. Send the message again." A proposal check that runs out stores nothing and says so (`proposal_failed`, logged `PROPOSAL_TIMEOUT`). The page's own guard is 35 s, and a stream that ends without `done` is shown the same way unless the browser is offline.
- **Background functions** were not used: Netlify's docs list them for credit-based plans including Free, but this account's plan type was not confirmed, so the synchronous design stays.

**Expected durations** (estimates at about 127 output tokens/s for Sonnet 5.5 and 1–2 s to the first token; to be replaced by measured p95): step 1 task list about 12–15 s, step 1 assessment about 10–13 s, step 2 about 8–10 s, step 3 and step 5 about 4–6 s, step 4 about 14–16 s (the largest). No call can run past 24 s, and no invocation past about 27 s.

### D-50: rate-limit run starts only (2026-12-14)

**Why.** On `5aa88b8` live, steps 1–3 finished on the first try and step 4 failed three times in the browser with no step 4 invocation in the function log, so something answered before the function. The suspected cause was a per-IP rate limit, since a run now makes 6+ step requests.

**What the code shows.** The repo's only rate-limit rules are `config.rateLimit` on `diagnostic-start` (5 per 180 s per IP) and `console-chat` (20 per 60 s). Netlify's docs (Rate limiting, retrieved 2026-12-14) say code-based rules target **by path only**, the Free plan allows 2, and UI-based rules exist only on Enterprise with High-Performance Edge. So, as written, no rule covers `/api/diagnostic/step`. The other things that sit before a function were checked too: `netlify.toml` has no redirect touching `/api` and no `rate_limit`; there is no `site/_redirects`; the service worker returns early for every non-GET request; CSP `connect-src` includes `'self'`.

**What changed.**
- Comments in `diagnostic-step.mts` and `diagnostic-start.mts`, and `tests/unit/rate-limits.test.ts`, fix the rule: only starts (and console chat) are limited. The test models Netlify's per-IP, path-scoped counting and replays six worst-case runs from one IP inside one 3-minute window (18 step calls each): no step or report call is limited; only the 6th start is.
- The browser: an HTTP 429 on a step (Netlify's plain-text one or our JSON `rate_limited`) shows "Too many requests from this connection. The run waits N seconds, then carries on." It waits `Retry-After` (default 30 s, at most 180 s) and calls again, without using a try. After 6 waits it stops with "Too many requests came from this connection…" and Resume.
- Every failed step call writes one `diag_step_call_failed` line (step, HTTP status, code; no body, no token) to the browser console, so the next live failure names what answered.

**Open.** If step 4 fails again, the browser console line gives the status. A 429 there would mean a rule the code doesn't define (check the deploy log's post-processing list of rate-limit rules). Anything else points to the browser or the network rather than Netlify's edge.


### D-51: cut-off answers are their own error, and every call has 25% headroom (2026-12-14)

**Why.** The Anthropic Console showed every step 4 (Grace) call returning HTTP 200 with exactly 3,000 output tokens in 17–19 s: `stop_reason` was `max_tokens`, the JSON was cut off, and the step handler reported it as 503 `upstream_unavailable`, which pointed at the wrong cause. Step 3 (about 1,600 of 2,000 tokens) and step 5 were also close to their caps.

**What changed.**
- **Error.** `max_tokens` (and `model_context_window_exceeded`) is code `max_tokens`, log reason code `OUTPUT_TRUNCATED`, with the `max_tokens` sent, the stop reason and the output tokens in the `diag_step_error` line. It is still retried (the next answer may be shorter), but the API answers 503 `output_truncated` with `reason: "output_truncated"`, and 502 `step_failed` with the same reason after the third try (refunded, D-27). It is never `upstream_unavailable`. The browser treats it as a used try.
- **Step 4 in two calls**, one `/step` invocation each, like step 1 (D-49): the gates first (`2-gates`, answered with status `continue`), then risks and first pilot steps (`2-plan`), which reads the gates by id and sees no untrusted description. Code merges them into the unchanged Step4Output v2, so the report, the coverage check and the sample are unchanged. Each call: `max_tokens` 2,500, target p95 15 s.
- **Caps in the prompts.** Gates: required gates plus at most one other per role, at most 12, ids only, trigger ≤ 12 words, what the approver sees ≤ 8 words. Plan: ≤ 2 risks per role and 10 in all, risk ≤ 12 words, mitigation ≤ 20 words. Step 3: ≤ 3 connectors per role, ≤ 3 scopes, purpose ≤ 10 words, ≤ 3 data items. Step 5: ≤ 2 assumptions per role and 3 global, ≤ 20 words each.
- **Repairs in code.** Code enforces looser ceilings instead of failing (for example 12 gates with hard-gate gates kept first, 3 risks per role, a 30-word trigger), cutting at a word boundary with an ellipsis and adding a code note. A required gate that is cut is added back by the coverage check. Safety rules are never repaired.
- **Pins.** Step 1: 2,600 (task list) and 2,200 (assessment). Step 3: 4,500. Step 4: 2,500 + 2,500. Step 5: 3,000. Steps 2 unchanged (2,500).
- **Test.** `tests/crew/output-budget.test.ts` builds the 14-person brokerage's expected answer for every call at the prompt caps (12 roles, 7 of them agent or hybrid), estimates tokens as characters ÷ 3, and fails if any is above 75% of its `max_tokens`, or if a call that used all of `max_tokens` could not end inside 24 s (Sonnet 127, Haiku 237 tokens a second, plus 3 s). Expected: step 1 about 1,900 / 2,600 and 1,570 / 2,200; step 2 about 1,030 / 2,500; step 3 about 3,040 / 4,500; step 4 about 1,600 / 2,500 and 1,500 / 2,500; step 5 about 1,760 / 3,000.

**Open.** Not yet measured live or on the eval set (no API key in this session). The longest full-length call is step 1's task list: 2,600 tokens at 127 a second is about 23.5 s, inside the 24 s call timeout.
