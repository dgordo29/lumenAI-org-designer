# Build report: LumenAI Org Designer (Step 12)

Date: 2026-12-13. The build was run by the main Claude Code session acting as orchestrator (Marlow's role), because a subagent can't launch other agents.
Commits on `main`:
- `1ca9ffc`: the app.
- `666bed8`: CI fix for the Supabase database tests.
- `86ad322`: CI and local-dev fix for the browser tests.

`docs/decisions.md` (D-01..D-48) still overrides this report.

## Result

All tests pass on the latest commit, `86ad322`, both locally and in GitHub Actions. Details are under "Latest test results" below.

The app is deploy-ready. One step is left before launch: refreshing the wages (item 1 under "Still left for you").

## Who did what

| Expert | Role | What they built or decided |
|---|---|---|
| Theo | software-architect | Code layout and module boundaries (D-31); zod contracts (`_lib/schemas/*`, `_lib/contracts.ts`); the three diagnostic functions (`diagnostic-start`, `-step`, `-report`); the error codes; the run ledger, spend reservation and refunds (`_lib/diagnostic/*`); the crew-pin check; the build script. Theo also changed the report contract so the headline total is model usage only, with review shown in hours, and made a spend-cap stop mid-run refund the run (B4). 21 diagnostic unit tests. |
| Dana | bls-data-engineer | Wage lookup for the 44 occupations (`_lib/wages.ts`, `data/occupations.json`); monthly = hourly × 173.33 and annual = hourly × 2,080 (D-04); fixes for annual-only and suppressed cells; the "Local median wage not loaded yet" note. Also cost math (`_lib/economics.ts`, `data/pricing.json`, including the Haiku long-context price tier) and the golden-case tests. |
| Iris | diagnostic-crew-engineer | Assembling the five crew steps into one report (`_lib/crew/assemble.ts`): the four 90-day windows; internal IDs scrubbed from owner-facing text; rule-based approval gates (`_lib/crew/rules.ts`) for customer-facing messages, emergency work and repeated approvers; connector risk flags (`data/connectors.json`); test recordings; crew prompt changelogs; regenerating the Bayside Keys sample (`site/sample/report.json`). |
| Rosa | smb-operations-analyst | Wrote a second test business, a 14-person property manager in Delray (`tests/evals/businesses/pm-delray-14.json`), and reviewed crew output on it and on the sample. She first blocked the sample, then approved it after fixes A and B and the R2 wording change. |
| Rook | security-engineer | Two security reviews; all 13 findings (W3-01..W3-13) were fixed. They included an open redirect after sign-in, server environment values leaking into the browser bundle (a build guard now stops this), the console path deny list, one user reading another's run (now 404), worst-case spend kept on network errors, the dev server listening only on loopback, the GitHub mock path check, and https-only links in reports. Updated the threat model (T19, T20). |
| Ezra | agent-console-engineer | Agent Console functions: agent list, chat, proposals, diff, reject, and Approve through the Git Data API with every check. Local stand-ins for Supabase, Claude and GitHub (`scripts/dev-mocks.mjs`, `scripts/dev-mock-github.mjs`); the dev test users; the console-flow tests. |
| Kit | pwa-mobile-engineer | Install support, the service worker with a generated precache list (51 URLs; the console, the API and the Supabase chunk are left out), the offline fallback, and safe registration. PWA browser tests. |
| Nico | netlify-engineer | `netlify.toml` (`included_files` removed); the function import check, which now also covers disk reads; the CI workflow, including the non-blocking e2e job; the README with deploy steps and every environment variable. |
| Juno A | frontend-engineer | Public and diagnostic screens: home, intake, live run, report, sample, Meet the Crew, How it works, Resources, Guide, 404. The run driver is matched to Theo's error codes; approvals are grouped by role; the org chart scrolls by keyboard; the draft autosaves. |
| Juno B | frontend-engineer | Sign-in (email and password, Continue with Google, forgot and reset password) and the Agent Console screens, including the diff review and the Approve variants that commit without deploying. |
| Sable | ui-designer | Visual system and `app.css` / `print.css`: a calm, premium advisory look; a one-page printable scope summary; the B1 layout fix (no sideways scroll at 320 px). |
| Wren | ux-designer | Flows and all the wording (`site/content/copy.json`, `docs/design/flows-and-copy.md`): consent note, limit and cap screens, cost labels, the "Model usage only" headline, the console Approve wording. |
| Piper | qa-engineer | Playwright browser tests on desktop Chrome, iPhone 13 and Pixel 7 profiles: run limits, spend cap, auth, open-redirect cases, and console propose/approve/reject against the GitHub stand-in. Also axe accessibility checks and reflow at 320 to 1280 px. Found 4 bugs (B1–B4) in the first run and one stand-in fidelity bug in the final run. |
| Meta-agent | meta-agent | Updated the `netlify-platform-ops` skill note and indexed the design docs. |

## Which experts ran in parallel

1. **Wave 1, foundation (parallel):** Theo, Dana, Iris, Kit, Sable and Wren.
2. **Wave 2, building (parallel):** Juno A, Juno B, Ezra and Nico, with Rosa writing her test business at the same time.
3. **Wave 3, reviews (parallel):** Rook (security), Rosa (crew realism), Theo and Dana (each other's cost math, D-39), Sable (visual) and Wren (flow).
4. **Wave 4, fixes (parallel):** each owner fixed their own findings. Then Piper's first browser run.
5. **Wave 5, fixes (parallel):** Sable (B1), Juno B (B2), Juno A (B3) and Theo (B4); Ezra reviewed Piper's test hook; Nico added the CI job. Then Piper's final run.
6. **After the push:** the orchestrator fixed two problems that showed up only in GitHub Actions (see "Fixes after the first push").

## Where work was handed off

- Sable and Wren → Juno A and Juno B: designs, tokens and every piece of wording.
- Theo → Juno A: error codes and reasons; the run driver was rewritten to match them.
- Theo ↔ Dana: co-review of the cost math; the corrected annual-only figure ($50,000 a year → $4,166.59 a month).
- Theo → Iris: the report contract fields for the headline total and review hours.
- Juno B → Ezra: the console screens needed local stand-ins for Supabase, Claude and GitHub.
- Rosa → Iris: sample fixes A and B and the R2 wording; the sample was regenerated.
- Rook → Nico, Iris, Ezra, Theo, Juno A and Juno B: the 13 security findings, each sent to its owner.
- Piper → Sable (B1, layout), Juno B (B2, Approve wording), Juno A (B3, time estimate) and Theo (B4, spend-cap refund).
- Piper → Ezra: the dev stand-in's finish step now matches the real SQL, so a refund isn't undone.
- Orchestrator → Juno A: copy keys aligned with Wren's; a wage note that pointed at developers went to Dana.

## What was tested

- **Unit and contract tests (Vitest):** diagnostic service, contracts, economics, wages, crew assembly and rules, console approve, chat and policy, web auth and DOM safety.
- **Script tests (node:test):** wage fetch, economics golden cases, evals (13 known crew mistakes), console flow end to end on the stand-ins, function import check, input guard, GitHub stand-in.
- **Crew evals:** Bayside Keys and Rosa's Delray property manager, offline from recorded crew output.
- **Supabase migrations:**
  - 59 SQL checks;
  - a second run of every migration;
  - races: 12 parallel claims from one user (3 allowed) and 20 parallel claims from 20 users (15 allowed);
  - the promote-super-admin script;
  - all run as a non-superuser role, like Supabase's.
- **Browser tests (Playwright, Chromium):** desktop, iPhone 13 and Pixel 7 profiles across:
  - public pages, with axe accessibility checks, reflow, a one-page print and D-16 wording;
  - intake, a live run and the report;
  - per-user, global and spend limits;
  - sign-in and open-redirect cases;
  - the console, with 25 denied paths, a stale sign-in, a race and Reject;
  - the PWA.
- **Agent frontmatter check:** 51 agent and skill files, no `fable` alias (D-10).
- **Manual checks by the orchestrator:** no sideways scroll on `/sample/` at 320, 390, 768, 900 and 1280 px; a fresh-clone browser-test run.

## Latest test results (after the fixes, commit `86ad322`)

| Check | Local | GitHub Actions |
|---|---|---|
| Typecheck | pass | pass |
| Vitest | 437 / 437 | 437 / 437 (16 files) |
| node:test | 120 / 120 | 120 / 120 |
| Build and function-import check | pass | pass |
| Agent and skill frontmatter | n/a | 51 / 51 |
| Supabase migrations and SQL checks | 59 SQL checks, all checks passed | 59 SQL checks, all checks passed |
| Playwright e2e (3 profiles) | 410 passed, 0 failed, 7 skipped (fresh clone) | 410 passed, 0 failed, 7 skipped |

The 7 skips are intentional. The global-limit test and the print-to-PDF test run on desktop only, and the phone-only checks don't run on desktop.

GitHub Actions run: https://github.com/dgordo29/lumenAI-org-designer/actions/runs/49044451241

### Fixes after the first push

The first push (`1ca9ffc`) went red in CI, although everything passed locally:

1. **Supabase tests:** GitHub's Postgres requires a password, and the test-only role had none, so its first login was refused. `supabase/tests/run-tests.sh` now gives that role the throwaway test password when one is set (`666bed8`).
2. **Browser tests:** a fresh clone has no generated agent and crew manifests (they aren't in git), so the dev server's functions failed to load. `npm run dev` and the Playwright servers now generate them first (`86ad322`). This also fixes `npm run dev` on a fresh clone.

Neither problem affected the deployed app, whose Netlify build generates the manifests itself.

## Still left for you

1. **Launch blocker: wages.** The sample shows a real BLS wage only for Tampa 43-3031; every other role says "not loaded yet". After deploying, run the wage-refresh workflow under GitHub Actions and merge the pull request it opens. *Update 2026-12-13:* run #1 fetched all 528 cells but could not open the pull request because the Actions pull-request permission was off. The workflow now also rebuilds the sample in the same pull request; turn the permission on and run it again.
2. **Confirm D-27:** a run stopped mid-way because the diagnostics spend cap was reached is refunded. This is currently an orchestrator call.
3. **Confirm D-32:** the extra console deny paths (`src/web/console*`, `src/web/lib/console/**`, `site/console/**`).
4. **Accept or reject T20:** a site script you approve runs with your signed-in session.
5. **Decide:** should a run stopped for `unsafe_output` count against the user, with no refund?
6. **Before launch:**
   - Run live sweeps of crew steps 2 and 4; their prompts changed and are unmeasured.
   - Record a live crew run for the sample (D-15).
   - Add the office manager and marketing assistant roles to the sample.
7. **Netlify and Supabase setup:**
   - Set the environment variables listed in the README and `.env.example`.
   - ~~Replace `YOUR-PROJECT-REF` in `site/_headers`.~~ Done on 2026-12-13: the CSP now names `rehqyzgjicsxbvmcogxe.supabase.co`.
   - Match the Supabase password minimum to the sign-in screen (8).
8. **Manual checks:** install on a real iPhone; a VoiceOver, TalkBack and keyboard-only pass.
9. **Update CLAUDE.md:** it still says 14 agents and D-01..D-30, and lists the old caps (30 a day, 600 a month, $168) instead of D-42's.
10. **Optional:**
    - Pin GitHub Actions to commit SHAs.
    - Add a Host check to the dev server.
    - Add a zod schema for `pricing.json`.
    - Reconcile stale spend reservations.
11. **Earlier open questions:**
    - Supabase free-tier pause.
    - `diagnostic_runs` purge.
    - Model fallback off.
    - Deploy-status token.
    - MCP preview.
    - Console MFA.
