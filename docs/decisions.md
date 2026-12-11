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
| D-16 | Cost honesty | Every agent cost is labeled an **estimate**, with its assumptions shown next to it. The app never promises savings or headcount reduction. Button labels are exempt from the banned-words list (D-28). |
| D-17 | Deploy credits | Keep Approve-triggers-deploy (D-12). `netlify.toml` has an `ignore` rule so commits that only touch `docs/`, `knowledge/`, `.claude/` or `crew/` don't trigger a production deploy. About **20 deploying Approves a month** fit the Free plan (15 credits each, 300 a month). |
| D-18 | CSP for Supabase | The Content-Security-Policy `connect-src` allows the Supabase project origin over `https:` and `wss:`. `site/_headers` carries a placeholder host the owner replaces at deploy time. |
| D-19 | Wage occupations | The wage snapshot covers **44 occupations**: the original 40 plus 11-9141, 49-9071, 41-9022 and 41-9021. The full list still fits the BLS v1 daily limit. |
| D-20 | Cost and effort | Estimated cost per run is **$0.11–$0.28**. The global monthly spend cap is derived from it. Every crew step uses the effort level Claude's docs recommend for rule-applying JSON (`high`), and each step's effort is tested on the sample businesses before launch. |
| D-21 | SDK retries | The Anthropic SDK client is created with **`maxRetries: 0`**. Retries are handled by our own step runner, so the 45-second step timeout is a real limit. |
| D-22 | Console deny-list | The deny-list matches **secret file paths and names** (`.env` files, key and token files, Netlify config), not the words "secret", "credential" or "token". `design-tokens` and `secrets-least-privilege` stay editable, with tests for both. |
| D-23 | Schema bounds | Schemas sent to the Claude API carry **no min/max keywords**. Bounds are enforced with zod after parsing. |
| D-24 | Visual design | Role cards are **opaque**: Liquid Glass is for controls and navigation only. The default glass must pass contrast **without** relying on `prefers-reduced-transparency`. |
| D-25 | `fable` check in CI | The meta-agent's frontmatter check script (`scripts/check-agent-frontmatter.py`) runs in CI on every push and fails on `model: fable` or any other broken agent or skill frontmatter. |
| D-26 | Offline API | The service worker treats `/api/*` as **network-only**: never cached; offline returns a 503 JSON error. |
| D-27 | Retries and quotas | A live run counts **once** against the user's 3 per day, when it starts. Retrying a failed crew step inside that run is free, **up to 2 retries per step**. A run that fails because of **our** error does not count. Every API call, retries included, still counts toward the global daily and monthly **spend** caps. |
| D-28 | Banned words scope | The D-16 ban applies to **claims and marketing copy**, not to controls: a "Save" button is fine. |
| D-29 | Manual wage refresh | The wage refresh workflow also has a **manual trigger** (`workflow_dispatch`), so the owner can run it once from GitHub to produce the real snapshot (this build environment can't reach `api.bls.gov`). |
| D-30 | Agent brains and names | Build-team models: **opus** for the orchestrator, software-architect, security-engineer, agent-console-engineer and diagnostic-crew-engineer; **sonnet** for the other nine (the meta-agent moves from opus to sonnet); no build role is small enough for haiku. Crew runtime models stay as D-08 (Sonnet 5.5 for steps 1, 2, 4; Haiku 5.5 for steps 3, 5). Every agent has a first name and personality; crew names and personalities appear on the public Meet the Crew page but are never part of a crew system prompt. Full table: [agent-brains.md](agent-brains.md). |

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
- If an occupation publishes annual wages only (none of the planned 44 are expected to), store the annual figure as `source: bls-api-v1, datatype 13` and derive hourly = annual ÷ 2,080, also labeled derived.
- Query budget (D-19): **44 occupations × 12 areas** (10 Florida metros, Florida statewide, national) = 528 series = **22 queries** of 25 series, plus 1 release probe = **23 of the 25 daily v1 queries**, leaving 2 for retries and conditional annual-median (`13`) requests. The 11 required areas alone (metros + statewide) are 484 series = 20 queries + 1 probe = 21, leaving 4. A resume cursor carries anything unfinished to the next UTC day. No v2 key is used (D-03). (The earlier 40-occupation line said "22"; the correct sum was 21.)
- v1 limits are counted per IP address. GitHub-hosted runners share IP ranges, so a run can be refused early; the resume cursor and the next scheduled or manual run finish the job.
- All money math lives in pure functions in `src/lib/economics.ts` and is covered by golden tests. No model produces a dollar figure.

### D-05, D-06: refresh and fallbacks

- `.github/workflows/refresh-wages.yml` runs on the 3rd of each month, plus daily from April 8 to May 20 to catch the annual OEWS release (next: 2027-04-08), **and on demand** from the Actions tab (`workflow_dispatch`, D-29). It runs `scripts/fetch-oews.mjs`, validates the result, writes a diff report, and opens a PR. A human merges the PR, and the merge deploys.
- For the workflow to open PRs, the repository setting *Settings → Actions → General → Allow GitHub Actions to create and approve pull requests* must be on. The workflow uses the built-in `GITHUB_TOKEN` with `contents: write` and `pull-requests: write`; no extra secret.
- Fallback order: BLS API v1 → OEWS downloadable files (`oesm25ma.zip`, `oesm25st.zip`, `oesm25nat.zip`) → PayCrunch state JSON (`https://paycrunch.co/api/v1/state-wages.json`, CC BY 4.0, credit link required, reject `estimated: true` records). Every record carries its `source`.

### D-07: Supabase Auth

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

- **Effort (D-20):** every step runs at `high`, the effort Claude's docs recommend as the starting point for Sonnet 5.5 and for strict instruction following on Haiku 5.5. The docs warn that at `low`/`medium` with structured outputs Sonnet 5.5 often answers rule-applying tasks without thinking first. Sonnet steps also use adaptive thinking and end their system prompt with "Think the problem through before you answer." Before launch, the diagnostic-crew-engineer runs an effort sweep per step on the sample businesses (eval set), one variable at a time, and records the chosen level and its p95 here. A step that can't hold p95 ≤ 30 s at the chosen effort moves to a background function (D-09).
- Every step uses structured outputs (`output_config.format` with a JSON schema) and zod validation. Forced `tool_choice` returns a 400 on Opus 5.5 and Sonnet 5.5, so it is never used.
- **Schema bounds (D-23):** the JSON Schema sent to the API contains no `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf`, `minLength`, `maxLength`, `maxItems` or `minItems` above 1. Those bounds live only in the zod schema, which checks the parsed output.
- **Timeout and retries (D-21, D-27):** the SDK client is created with `maxRetries: 0` and `timeout: 45_000`, so one attempt can never run past 45 s. Each attempt is its own call to `/api/diagnostic/step`. Our step runner records attempts in the run's Blobs state and allows **up to 2 retries per step** (3 attempts), retrying on timeout, network error, HTTP 429/500/529, `stop_reason: "max_tokens"` and output that fails validation. It doesn't retry a `refusal`.
- Check `stop_reason` for `refusal` and `max_tokens` before reading the output.
- Sonnet steps may use the server-side fallbacks beta (`fallbacks: "default"`). Haiku 5.5 has no server-side refusal fallback; on a refusal, the step returns a clear error and the run can be resumed.
- The diagnostic-crew-engineer measures p95 for every step on the eval set before launch. Any step over 30 s p95, or with any run over 45 s, moves to a background function that writes its result to Blobs while the client polls (D-09).
- **Estimated cost per run** (D-20; estimates from assumed token counts at current prices, replace with measured usage): about **$0.11–$0.28 per run** with no retries; the worst case with every step using its full `max_tokens` is about $0.31. At the global cap of 30 runs a day, that is about $3.30–$8.40 a day before retries. Higher effort uses more output tokens, so the sweep must re-measure cost as well as latency. Source: `knowledge/diagnostic-crew-engineer/examples/03-cost-per-run.mjs`.

### D-11: live-run limits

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
| Rate limiting: 2 code-based rules per project | Use them for (1) `/api/diagnostic/start` per IP and (2) `/api/console/login` per IP. Other limits use Blobs counters. |
| Environment variable scopes are a paid feature | All env vars are visible to builds and functions. Never read secrets in front-end code. The build fails if a secret value appears in the output (Netlify secret scanning). |
| Site-wide password protection is Pro+ only | The Agent Console relies on its own server-side password gate and session cookie (doc 05). |
| Credit-based usage limits | Functions, Blobs and bandwidth count against the Free plan's monthly credits. The netlify-engineer tracks usage and alerts the owner before the limit. |
| Production deploys cost 15 credits each; the Free plan has 300 a month, and at 0 every project on the account is paused | **D-17:** about 20 deploying Approves a month fit. `netlify.toml` sets `ignore = "bash ./scripts/netlify-ignore.sh"`, which skips the build (exit 0) when a commit only touches `docs/`, `knowledge/`, `.claude/` or `crew/`. Trade-off: a commit that only changes `crew/*.md` or `.claude/agents/*.md` goes live with the next deploy that touches other files (or a manual "Trigger deploy" in the Netlify UI), because crew specs and the console's agent manifest are bundled at build time. |
| AI Gateway billing | Always set our own `ANTHROPIC_API_KEY` in the Netlify UI. Without it, Netlify's AI Gateway can bill model use in credits (about 180 credits per $1), which would exhaust the Free plan quickly. |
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
