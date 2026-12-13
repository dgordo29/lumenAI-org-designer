# LumenAI Org Designer

A mobile PWA on Netlify. A small business owner describes their company, and a crew of five AI agents returns a synthetic org chart: which roles AI agents could staff, the tools each would need, where a person must approve, and an **estimate** of the monthly agent cost next to the local BLS median wage. It **scopes and recommends; it never connects to a customer's real systems** (D-02).

This README is the single source for deploying the app. The in-app `/guide/` page links here instead of repeating the steps.

**Stack:** a static front end in `site/`, Netlify Functions (`netlify/functions/`), Netlify Blobs, a build-time BLS wage snapshot (`data/`), Supabase Auth plus two small tables, the Claude API and the GitHub API. There are no other servers (D-01). The Netlify **Free plan** is the only plan this is built for (D-13).

- [`docs/decisions.md`](docs/decisions.md): owner decisions. They override every other doc.
- [`docs/README.md`](docs/README.md): index of the research docs. [`docs/08-auth-and-roles.md`](docs/08-auth-and-roles.md): sign-in, roles and run limits. [`docs/06-access-and-cost-control.md`](docs/06-access-and-cost-control.md): limits, spend, privacy.
- [`CLAUDE.md`](CLAUDE.md): how the build team and the diagnostic crew work.

## Local development

You need Node 22 and npm. Nothing here calls a paid service unless you put real keys in `.env`.

```bash
npm ci                 # install exactly what package-lock.json says
cp .env.example .env   # fill in only what you need; use a throwaway Supabase project and low-limit keys
npm run dev            # builds the web bundle and starts the local dev server (scripts/dev-server.mjs)
npm run typecheck      # tsc --noEmit for the functions and the web code
npm test               # vitest unit tests, then the node --test script and tests/ suites (no network, no keys)
npm run e2e            # Playwright end-to-end tests (Chromium: desktop, iPhone 13 and Pixel 7 profiles)
npm run test:e2e       # same suite (the name CI uses); first run: npx playwright install --with-deps chromium
npm run build          # what Netlify runs after typecheck: the web bundle (and, per D-34, the manifest and import checks)
```

CI also runs `npm run test:e2e` in a separate, non-blocking `e2e` job (`continue-on-error`; the HTML report is uploaded as an artifact on failure). Also run in CI on every push: `python3 -I scripts/check-agent-frontmatter.py ...` (no `fable` alias, D-10) and `bash supabase/tests/run-tests.sh` (migrations and SQL checks on a local PostgreSQL 16, see [`supabase/tests/README.md`](supabase/tests/README.md)).

Local sign-in needs the Supabase redirect URL `http://localhost:8888/**` (step 1 below). Scheduled functions (the retention sweep) don't run on a timer locally; with the Netlify CLI, `netlify functions:invoke retention-sweep` runs it once.

## Environment variables

Set every one of these in the **Netlify UI**: *Site configuration → Environment variables*. Never in `netlify.toml` (values there are invisible to functions), never in the repo, never in `site/`. Mark the four secrets **Contains secret values** and give them the **Production** context only. The Free plan has no per-function scopes (D-13), so every variable is also visible to the build; that is why the build runs no tests and no console-editable code (D-34), and why Netlify's secret scanning stays on. After changing a variable, redeploy (*Deploys → Trigger deploy*), because functions read it at deploy time.

| Name | Secret? | Required? | Default | What it is for | Where to get it |
|---|---|---|---|---|---|
| `ANTHROPIC_API_KEY` | **yes** | yes | none | Claude calls for the diagnostic crew | Anthropic Console, workspace "lumen-diagnostics" (step 3) |
| `ANTHROPIC_API_KEY_CONSOLE` | **yes** | yes (for the Agent Console) | none | Claude calls for Agent Console chat | Anthropic Console, workspace "lumen-console" (step 3) |
| `GITHUB_TOKEN` | **yes** | yes (for Approve) | none | Fine-grained PAT the console uses to commit to `main` (D-14). Unrelated to the Actions built-in token of the same name | GitHub, step 4 |
| `SUPABASE_SECRET_KEY` | **yes** | yes | none | `sb_secret_...` key; bypasses row level security; used only to write the `diagnostic_runs` table | Supabase, *Project Settings → API Keys* |
| `SUPABASE_URL` | no | yes | none | `https://<project-ref>.supabase.co`; sign-in and token checks | Supabase, *Project Settings → API* |
| `SUPABASE_PUBLISHABLE_KEY` | no | yes | none | `sb_publishable_...` key; the browser gets it from `/api/config` | Supabase, *Project Settings → API Keys* |
| `USER_DAILY_RUNS` | no | no | `3` | Live diagnostics per signed-in user per Eastern day (D-42) | you choose |
| `GLOBAL_DAILY_RUNS` | no | no | `15` | Live diagnostics per Eastern day, all users | you choose |
| `DIAG_DAILY_SPEND_CAP_USD` | no | no | `5` | Diagnostics spend cap per Eastern day; every API call counts, retries included | you choose |
| `DIAG_MONTHLY_SPEND_CAP_USD` | no | no | `20` | Diagnostics spend cap per Eastern month | you choose |
| `CONSOLE_DAILY_SPEND_CAP_USD` | no | no | `3` | Console chat spend cap per Eastern day | you choose |
| `CONSOLE_MONTHLY_SPEND_CAP_USD` | no | no | `10` | Console chat spend cap per Eastern month | you choose |
| `MAX_DESCRIPTION_CHARS` | no | no | `6000` | Longest business description accepted (the minimum is 80) | you choose |
| `CONSOLE_ENABLED` | no | yes | off | Kill switch. Only the exact value `true` turns the Agent Console on; anything else, or unset, makes every console function return 404 | you choose |
| `CONSOLE_REPO` | no | yes (for Approve) | none | `owner/repo` the console commits to | your GitHub repository |
| `CONSOLE_BRANCH` | no | no | `main` | Branch Approve commits to | you choose |
| `CONSOLE_DEFAULT_MODEL` | no | no | set in code | Model for console chat. Never the `fable` alias (D-10) | you choose |

Rules: do **not** set `ANTHROPIC_BASE_URL` (the Claude client refuses to start if it exists, so Netlify's AI Gateway can never bill model use in credits, D-42). Don't set variables that no longer exist: `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`, `MONTHLY_RUN_CAP`, `MONTHLY_SPEND_CAP_USD`, `DAILY_CAP_USD`, `GITHUB_TOKEN_CONSOLE`. A limit variable that is empty or not a number falls back to its default; it can never switch a limit off. [`.env.example`](.env.example) has the same names with no values.

## Deploy, step by step

Do the steps in order. The first deploy needs the Supabase project ref (step 7), so Supabase comes first. About an hour, most of it clicking through dashboards.

### 1. Supabase project (sign-in and run records)

Details and reasons: [doc 08](docs/08-auth-and-roles.md) §2 to §4.

1. Create a project at supabase.com. Note the **project ref** (the part before `.supabase.co`).
2. *Authentication → Sign In / Providers*: **Email** on with **Confirm email** on; **Anonymous sign-ins**, phone and magic links **off**. Pick a password policy (minimum length, leaked-password check) while you are there.
3. *Authentication → URL Configuration*: **Site URL** = `https://lumenailab.netlify.app` (the live site). **Redirect URLs** = `https://lumenailab.netlify.app/signin/**` (it covers the `/signin/` pages that sign-up confirmation, password reset and Continue with Google return to, doc 08 §3.2), plus `http://localhost:8888/**` for local development. No deploy-preview wildcards (previews run without production secrets, so they don't need sign-in).
4. *Project Settings → JWT Keys*: switch to an **asymmetric (ES256) signing key**, so functions verify tokens locally against the JWKS endpoint.
5. *Project Settings → API Keys*: copy the **publishable** key (`sb_publishable_...`) and create a **secret** key (`sb_secret_...`). After both work, disable the legacy `anon` and `service_role` keys.
6. *SQL Editor*: run the four files in `supabase/migrations/` **one at a time, in filename order** (profiles, sign-up trigger, diagnostic_runs, run-ledger functions). Each is safe to re-run.
7. Sign up once on the deployed site and confirm your email (after step 9). Then in the SQL Editor run `supabase/manual/promote-super-admin.sql` with **your** address in all three places (don't commit it with your address). It makes your account `super_admin`; it takes effect on your next request.

### 2. Google sign-in

1. Google Cloud Console: *OAuth consent screen*, then *Credentials → Create OAuth client ID → Web application*. **Authorized JavaScript origin** = your site origin. **Authorized redirect URI** = `https://<project-ref>.supabase.co/auth/v1/callback`.
2. Supabase: *Authentication → Providers → Google*: paste the client ID and secret. The Google secret lives only in the Supabase dashboard, never in Netlify or the repo.
3. Test it on the production domain after the first deploy (doc 08 §7, item 2).

### 3. Anthropic workspaces and keys (the spend backstop)

In the Anthropic Console create **two workspaces**, each with its own key and its own monthly **spend limit** just above our own cap, so a bug in our ledger can't run past it (D-41, D-42):

| Workspace | Key goes in | Monthly spend limit |
|---|---|---|
| lumen-diagnostics | `ANTHROPIC_API_KEY` | **$21** (our cap is $20) |
| lumen-console | `ANTHROPIC_API_KEY_CONSOLE` | **$11** (our cap is $10) |

### 4. GitHub token for the Agent Console

GitHub → *Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token*:

- Repository access: **Only select repositories**, this one.
- Permissions: **Contents: Read and write** (Metadata: Read is added automatically). Nothing else: never Workflows, Administration or Pull requests.
- Expiration: **90 days or less.** Put a reminder in your calendar to make a new one and replace `GITHUB_TOKEN` before it expires; Approve stops working the day it does.
- Branch protection on `main` must **not** require pull requests, or console commits are rejected (D-12).

### 5. Netlify site

1. Netlify → *Add new project → Import an existing project* → pick this GitHub repository. Production branch `main`. Netlify reads everything else from `netlify.toml` (build command `npm run typecheck && npm run build`, publish `site`, functions `netlify/functions`). Don't override those in the UI.
2. Add the environment variables from the table above (secrets: **Contains secret values**, Production context).
3. Do not start a deploy yet if you haven't done step 7.

### 6. Wage snapshot (once)

In GitHub: *Settings → Actions → General → Workflow permissions*, tick **Allow GitHub Actions to create and approve pull requests** and save. Without it the run fetches the wages but fails when it tries to open the pull request. Then *Actions → Refresh wage snapshot → Run workflow*. It opens a pull request with `data/wages-snapshot.json`, a report and the rebuilt public sample (`site/sample/report.json`); if BLS stops it early (daily limit), run it again the next day. Merge the PR (the merge is a deploy). It then refreshes by itself on the 3rd of each month and daily from April 8 to May 20 for the annual OEWS release (D-05, D-29).

### 7. Supabase project host in the CSP (done)

A Content-Security-Policy can't read environment variables, so the Supabase host is typed into `site/_headers`. It is already set to this project: the `connect-src` line allows `https://rehqyzgjicsxbvmcogxe.supabase.co` and `wss://rehqyzgjicsxbvmcogxe.supabase.co`. It must match `SUPABASE_URL` in Netlify. If you ever move to another Supabase project, change both hosts in that line, then commit and push to `main`; otherwise the browser blocks every call to Supabase and sign-in fails (D-18).

### 8. First deploy

Push to `main` (or *Deploys → Trigger deploy → Deploy site*). The first build always runs: the ignore rule builds whenever it has no earlier commit to compare with (D-17). Then check, in this order:

1. The build log passes typecheck and `npm run build`, and no secret-scanning message appears.
2. *Deploy log → post-processing* lists **both rate-limit rules** (`/api/diagnostic/start` and `/api/console/chat`). An invalid rule does not fail the deploy, so look every time you change one.
3. *Functions* lists `retention-sweep` as scheduled (`@daily`, 00:00 UTC). Run it once with *Run now* and read the log line `retention-sweep` (counts only).
4. Open `/sample/` signed out: the sample report loads with no API call.
5. Sign up, confirm your email, run step 1.7, sign in, start one live diagnostic. Then open `/console/` as `super_admin`.

### 9. Install on an iPhone

Open the site in **Safari** → Share → **Add to Home Screen** → Add. Open it from the Home Screen icon (it runs as a web app). Offline, the app shows the sample report and live runs say you're offline (D-44). iOS has no install prompt, so the Share sheet is the only way.

### Supabase free-project pause (decide before launch)

Supabase **pauses free projects after 7 days of low activity**, and nobody can sign in or start a run while it is paused ([pausing](https://supabase.com/docs/guides/platform/free-project-pausing); not re-checked in this session). Options: (a) a paid Supabase plan, (b) a weekly keep-alive request, (c) accept it and unpause from the dashboard when needed. This is **not decided yet**; the owner picks one and it is then recorded in `docs/decisions.md` (D-07). Check the project's dashboard after a quiet week.

## Netlify Free plan: deploy budget (D-13, D-17)

| Item | Number |
|---|---|
| Monthly credits | 300. At 0, Netlify pauses **every project on the account** |
| One production deploy | 15 credits, so about **20 deploying Approves a month** fit with nothing left over |
| Functions, Blobs, bandwidth | also draw on the same credits |
| Rate-limit rules | 2: `/api/diagnostic/start` and `/api/console/chat`, per IP (code-based, in the function files) |
| Function limits | 60 s synchronous, 30 s scheduled, 15 min background; 1024 MB; region `cmh`. None of it is configurable on Free |

Ways it stays inside the budget:

- `netlify.toml` has `ignore = "bash ./scripts/netlify-ignore.sh"`. A push that only changes `docs/`, `knowledge/`, `.claude/` or `crew/` **skips** the build. The first deploy, or any push it can't compare, builds.
- Trade-off: a change to `crew/*.md` or `.claude/agents/*.md` alone goes live with the **next deploy that touches other files**, or when you press *Deploys → Trigger deploy*, because those files are bundled at build time. Builds started by a build hook are never skipped.
- Deploy previews (the monthly wage-snapshot PR) cost 0 credits; merging that PR is a production deploy and costs 15. Batch console Approves when you can.
- **Check *Team settings → Usage and billing* once a week**, and again after any burst of Approves. Warn yourself at about 200 credits used (two-thirds). The credit figures for functions and bandwidth are in `knowledge/netlify-engineer/docs/free-plan-credits.md`.
- Tests never run in the Netlify build (D-34); they run in GitHub Actions on every push and don't gate a deploy. A red CI run on `main` is the signal to look.

## Operating notes

- **Retention** (daily sweep, [doc 06](docs/06-access-and-cost-control.md) §5): run records and step outputs 30 days; step attempts 30 days; console sessions 7 days; console proposals 90 days; audit log and spend ledgers 13 months. Supabase `diagnostic_runs` rows older than 90 days are **not** removed by this sweep yet (open item).
- **Kill switches:** set `CONSOLE_ENABLED` to anything but `true` and redeploy to disable the console at once. Setting a profile's role back to `user` locks that person out on their next request.
- **Rotate:** the GitHub token before it expires (every 90 days at most), `ANTHROPIC_API_KEY_CONSOLE` and `SUPABASE_SECRET_KEY` if they may have leaked (then redeploy).

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| Sign-in does nothing, console shows a CSP error | the host in `site/_headers` (step 7) doesn't match `SUPABASE_URL` |
| Google sign-in returns to the wrong page or errors | Redirect URL not listed exactly in Supabase *URL Configuration*, or Google's redirect URI isn't `https://<ref>.supabase.co/auth/v1/callback` |
| Everyone gets "can't sign in", runs refused | Supabase project paused (dashboard → *Restore project*), or `SUPABASE_URL` / keys wrong |
| Live run refused at once, a "daily limit" message | Per-user (3) or global (15) daily run limit, or a spend cap, reached. Resets at midnight Eastern. Check `GLOBAL_DAILY_RUNS` and the spend caps |
| `429` right away from one network | Netlify rate-limit rule on the start or chat path; wait a few minutes |
| Console returns 404 | `CONSOLE_ENABLED` isn't exactly `true`, or the variable was added after the last deploy (redeploy) |
| Console says to sign in again on Approve | Approve needs a sign-in within the last 15 minutes by design (D-40) |
| Approve fails with a GitHub error | `GITHUB_TOKEN` expired or lacks Contents read/write on this repo; `CONSOLE_REPO` wrong; branch protection requires PRs |
| Approve worked but nothing changed on the site | The commit only touched `docs/`, `knowledge/`, `.claude/` or `crew/`, so the build was skipped (D-17). Use *Trigger deploy* |
| Build fails with a secret-scanning message | A secret value appears in the build output or in a committed file. Remove it, rotate the key, redeploy |
| Build fails in `check-function-imports` | A function imported code from `site/`, `src/`, `docs/`, `.claude/` or `crew/` (D-31). Move the shared code into `netlify/functions/_lib/` |
| Env var changed but behavior didn't | Functions read variables at deploy time: *Trigger deploy* |
| A step times out | Crew steps have a 45 s limit under Netlify's 60 s (D-09, D-21); the runner retries up to 2 times; see the run's step status |
| Credits near 0 | Stop approving small edits, batch them, check *Usage and billing*; a paused account resumes next billing period or when credits are added |
| Deploy log has no rate-limit rules listed | `rateLimit` is missing or invalid in the function's `config`, or the function has no `path` |
| Wage refresh Action can't open a PR | *Settings → Actions → General → Allow GitHub Actions to create and approve pull requests* is off |
| Retention sweep never ran | Scheduled functions run only on published production deploys, not previews; use *Run now* to test |
