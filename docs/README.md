# LumenAI Org Designer: research pack

Background research for the team of expert agents that will build **LumenAI Org Designer**. It is an installable, mobile-friendly web app (PWA) on Netlify. A small-business owner describes their company in plain language. A crew of five AI agents then returns a synthetic org chart showing:

- which roles AI agents could staff
- which tools and connectors each agent would need
- where a human must approve
- what each agent role would cost per month, compared with the real local median wage for that job (BLS OEWS)

The app **scopes and qualifies** an AI deployment. It never performs one.

**Owner decisions are in [decisions.md](decisions.md) and override the research docs.** The build team is defined in [`.claude/agents/`](../.claude/agents), its skills in [`.claude/skills/`](../.claude/skills), and the runtime diagnostic crew in [`crew/`](../crew). Each build agent's reference notes and worked examples are in [`knowledge/<agent-name>/`](../knowledge). See [`CLAUDE.md`](../CLAUDE.md).

Research date: 2026-12-11. Every doc cites its sources with URLs. Re-check prices, model IDs and vendor MCP status before building, because they change often.

## Documents

| # | Doc | What it answers |
|---|-----|-----------------|
| 1 | [Use case and market](01-use-case-and-market.md) | How small businesses adopt AI agents in 2026. The shift from advice decks to agent delivery and outcome-based pricing. A role-by-role table (bookkeeping, scheduling, customer service, lead follow-up, marketing, reporting, office admin, AP/AR, HR, inventory) with what agents can and can't do, approval points, connectors, MCP status and SOC codes. An agent-readiness rubric. |
| 2 | [BLS OEWS data plan](02-bls-oews-data-plan.md) + [series plan JSON](data/oews-series-plan.json) | Series ID format, 44 occupations (D-19), the 10 largest Florida metros plus Florida statewide and national. A query budget that fits API v1's 25 queries a day. A build-time fetch script, snapshot schema, refresh schedule and fallbacks. |
| 3 | [PWA installability](03-pwa-installability.md) | What makes the app installable on Android and iPhone. Manifest, service worker and caching rules. Netlify `_headers`. When to use a native wrapper (TWA or Capacitor). |
| 4 | [Architecture](04-architecture.md) | Static site + Netlify Functions. The five-agent diagnostic as a sequence of short calls with state in Netlify Blobs. Zod schemas for each step. Cost arithmetic in code. Front-end rendering. |
| 5 | [Agent Console](05-agent-console.md) | A password-gated page that lists `.claude/agents`, lets the user chat with each agent, and commits agent-proposed changes to GitHub only after the user clicks Approve. Covers the security model, path allow-list, fine-grained token, long jobs and a threat model. |
| 6 | [Access and cost control](06-access-and-cost-control.md) | The public sample report (no API call). Sign-in. A server-side daily quota and spend caps. Cost per run and per month. Privacy and data retention. |
| — | [Decision log](decisions.md) | The owner's decisions (D-01 to D-29). These override the research docs. |
| — | [Agent brains](agent-brains.md) | Every build and crew agent's model, Claude API model ID, first name, personality and knowledge folder (D-30). |
| 7 | [Testing and accessibility](07-testing-and-accessibility.md) | Test pyramid, LLM fixtures and evals, prompt-injection cases, Playwright mobile and offline tests, a WCAG 2.2 AA checklist, CI pipeline and definition of done. |
| — | [Expert roster](expert-roster.md) | The build team (14 Claude Code subagents) and the five-agent diagnostic crew, kept separate. Gives each role a one-line job and a skill matrix showing which agents share each skill. |

## Decisions and facts every builder should know

**Netlify limits** (verified 2026-12; older docs that say 10 s or 26 s are out of date):

| Function type | Limit |
|---|---|
| Synchronous | 60 s, not configurable |
| Streaming | 60 s, 20 MB |
| Background | 15 min; returns 202 at once; input up to 256 KB |
| Scheduled | 30 s; UTC cron; published deploys only |

- **Netlify Blobs:** eventually consistent by default (up to 60 s). Use `consistency: "strong"` plus `onlyIfMatch` / `onlyIfNew` conditional writes for counters and state machines.
- **Diagnostic pipeline:** the browser calls `start`, then one step function per agent: Process Archaeologist → Org Designer → Connector Architect → Approval Officer → Unit Economist. Each step reads earlier outputs from Blobs (never from the client), makes one structured-output Claude call, validates it with zod and stores the result write-once.
  - Measure p95 per step early. Target p95 ≤ 30 s per step; a step that can't meet it moves to a background function with polling (D-09).
- **The model never does money math.** It picks roles, tasks, volumes and SOC codes. Code computes costs from `data/wages-snapshot.json` and a versioned `pricing.json`. Results are shown as ranges with their assumptions, never as headcount savings.
- **Wage data:** OEWS May 2025 (released 2026-05-15). The next release is due 2027-04-08.
  - Fetch hourly median (data type 08) only, with v1 and no key (D-03). Derive monthly as hourly × 173.33 and annual as hourly × 2,080, both flagged `derived` (D-04). This totals 22 queries, under the 25-a-day v1 limit.
  - A resume cursor carries unfinished work to the next day.
  - Refresh with a monthly GitHub Actions run that opens a PR (not a Netlify scheduled function, which is capped at 30 s).
  - Fallbacks, in order: BLS downloadable spreadsheets, then PayCrunch state JSON. PayCrunch is low fidelity, annual-only, and covers only 21 of the original 40 occupations for Florida (the 4 added by D-19 are unchecked). Its file is `https://paycrunch.co/api/v1/state-wages.json`. As of 2026-12-11 it is no longer listed on mcp-api.netlify.app.
- **Claude API:** called only from Netlify Functions, with the key in a secret environment variable.
  - Diagnostic crew: `claude-sonnet-5-5` ($2 / $10 per million tokens) by default, and `claude-haiku-5-5` ($0.10 / $0.50) for the Connector Architect and Unit Economist steps (D-08). No `fable` alias anywhere (D-10).
  - Forced `tool_choice` returns a 400 on Sonnet 5.5. Use structured outputs (`output_config.format`) or `strict: true` tools with `tool_choice: auto`.
  - Always check for `stop_reason: "refusal"`.
- **Estimated cost per diagnostic** (estimate, not a measurement): about $0.11–$0.28 with the D-08 model mix at effort `high` (D-20); monthly cap 600 runs and $168. A per-user quota alone doesn't cap total spend, so the 30-a-day global cap, a monthly cap and an Anthropic Console spend limit also apply (D-11).
- **Sign-in:** Supabase Auth (D-07). Live runs: 3 per user per day and 30 per day in total, resetting at midnight America/New_York, plus a monthly cap (D-11).
- **Agent Console security:**
  - Single admin password stored as an Argon2id hash, with a signed `__Host-` HttpOnly session cookie.
  - Fine-grained PAT for this one repository with Contents read/write only, and an expiry (D-14).
  - Default-deny path allow-list: `site/**`, `src/**`, `docs/**`, `.claude/agents/**`, `.claude/skills/**`, `crew/**`. A hard deny-list covers `netlify/**`, `netlify.toml`, `scripts/**`, `package.json`, lockfiles and `.github/**`, so agents can never weaken the gate.
  - Changes are committed atomically through the Git Data API, straight to `main` (D-12). The push triggers the Netlify redeploy.
  - Also: a `CONSOLE_ENABLED` kill switch and an audit log.
- **PWA:** stay a PWA. iOS 26 opens Home Screen sites as web apps by default. Chrome no longer requires a service worker to install. Ship a hand-written `sw.js` that precaches the app shell, sample report and wage snapshot, and never caches `/api/*`, POST requests or console routes. A Trusted Web Activity is the optional path to Google Play.
- **Accessibility:** WCAG 2.2 AA. The org chart is a nested list or ARIA tree with a table alternative. Step progress is announced in a polite live region. Targets are at least 24 px.

## Open items to verify at build time

- Column names and special codes in the OEWS spreadsheet files (check the "Field Descriptions" sheet in `oesm25ma.zip`).
- Vendor MCP server status for Zendesk, Intercom, Mailchimp, Bill.com and Outlook.
- Claude API prices and model IDs (check the [pricing page](https://platform.claude.com/docs/en/about-claude/pricing)).
- Real p95 latency of each diagnostic step against the 60 s function limit.
- Some Florida metro and occupation wage cells are suppressed in OEWS. Fall back to the Florida statewide figure and label it in the UI.
