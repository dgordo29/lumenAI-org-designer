# Expert roster

Who designs, builds, tests, deploys and runs LumenAI Org Designer, and which skills each expert needs.

**Architecture decision (fixed):** a PWA on Netlify, made of:
- a static front end
- Netlify Functions for the Claude API calls, the GitHub commits and the diagnostic crew
- a build-time BLS wage snapshot
- Supabase Auth, plus two small Supabase tables (`profiles`, `diagnostic_runs`) for roles and run limits (D-43)

There are no other servers. Every role below works inside that boundary. An expert who proposes a database, a container or an extra backend has to bring the proposal to the orchestrator as an architecture change.

## Two kinds of agents: keep them separate

| | **Build team** | **Diagnostic crew** |
|---|---|---|
| What they are | Claude Code subagents that design, build, test and deploy the app | Runtime agents inside the product that analyze a visitor's business |
| Where they live | `.claude/agents/*.md` (YAML frontmatter + system prompt) | Markdown specs in `crew/` (prompt, model, inputs, output JSON schema, rules), loaded by Netlify Functions |
| Who runs them | Developers in Claude Code, and the owner through the **Agent Console** | The Netlify Functions of the diagnostic pipeline, in a fixed order, once per run |
| What they can touch | The repository (in the console, only allow-listed paths and only after the owner clicks Approve) | Nothing outside their own JSON output. No tools, no repo, no business systems |
| Output | Code, docs, reviews, commits | One schema-valid JSON object per step |
| Count | 15 (13 required + 2 added: frontend-engineer, supabase-auth-engineer, D-47) | 5 |

The Agent Console lists and chats with the **build team** only. Crew agents never appear in `.claude/agents/`, and build-team agents never run in the visitor's diagnostic. Build-team agents that work on the crew (the diagnostic-crew engineer and the small-business operations analyst) edit the crew's prompts and schemas as ordinary source files.

---

## Part 1: Build team (Claude Code subagents)

The `name` column is the file name in `.claude/agents/` and the `name` frontmatter field. Persona is the agent's first name; models and personalities are in [agent-brains.md](agent-brains.md).

| # | Agent (`name`) | Persona | One-line job | Owns docs |
|---|---|---|---|---|
| 1 | `orchestrator` | **Marlow** | Runs the team. Turns goals into tasks, assigns each to the right expert, sequences handoffs, enforces the architecture decision and definition of done, and reports status to the owner. | README, roadmap |
| 2 | `meta-agent` | **Quill** | Builds and improves the other agents. Writes and revises `.claude/agents/*.md` files (prompts, tools, model), keeps them consistent with this roster, and tunes them from review feedback. Owns `scripts/check-agent-frontmatter.py`, which CI runs on every push (D-25). | this roster, `.claude/agents/` |
| 3 | `software-architect` | **Theo** | Owns the system design. Covers repo layout, module boundaries, the function and API contracts, data shapes, the step pipeline and timeouts. Reviews every change that crosses a boundary. | 04-architecture |
| 4 | `bls-data-engineer` | **Dana** | Owns the BLS Public Data API v1 integration. Builds and maintains the build-time fetch script, the wage snapshot and its schema (44 occupations × 12 areas, D-19), the 25-queries-a-day budget (23 planned), the monthly and manual refresh (D-29) and fallbacks. | 02-bls-oews-data-plan |
| 5 | `pwa-mobile-engineer` | **Kit** | Makes the app an installable, fast, offline-capable PWA on iPhone and Android. Owns the manifest, service worker, caching rules, install UX and mobile performance. | 03-pwa-installability |
| 6 | `frontend-engineer` *(added)* | **Juno** | Turns Sable's and Wren's designs into accessible HTML/CSS/JS. Builds the intake form, pipeline progress, org chart renderer, role cards, cost table and console UI. | — |
| 7 | `security-engineer` | **Rook** | Owns the threat model and every security control. Covers console access (Supabase sign-in + `super_admin`, D-40), sessions, fine-grained token scope, path allow-list, CSP, rate limits, prompt-injection defenses and secrets handling. Can veto a release. | security sections of 05/06 |
| 8 | `agent-console-engineer` | **Ezra** | Builds the Agent Console's Netlify Functions. Covers the agent manifest, streaming chat with the Claude API, the `propose_change` flow, and atomic GitHub commits on Approve that trigger a redeploy. | 05-agent-console |
| 9 | `diagnostic-crew-engineer` | **Iris** | Designs, prompts and tests the five runtime crew agents and their JSON output schemas, and keeps every step valid, bounded and fast enough for the function time limit. Runs the per-step effort sweep before launch (D-20). | crew prompts and schemas |
| 10 | `smb-operations-analyst` | **Rosa** | Checks that the crew's role verdicts, connector picks and approval gates are realistic for a business of 5 to 50 people. Owns the eval set of sample businesses and the readiness rubric. | 01-use-case-and-market, eval set |
| 11 | `ui-designer-apple-liquid-glass` | **Sable** | Designs the visual language: Apple-style Liquid Glass materials, type, color, iconography, motion and components, in light and dark mode, while keeping contrast accessible. Role cards are opaque; glass is for navigation, toolbars, tab bars and sheets only, and must pass contrast without `prefers-reduced-transparency` (D-24). | design tokens, visual specs |
| 12 | `ux-designer-apple-hig` | **Wren** | Designs flows and interaction by Apple's Human Interface Guidelines. Covers intake, waiting on the crew, reading the report, install prompts, sign-in and quota, console review/approve, and plain-language copy. | flows, wireframes, UX copy |
| 13 | `qa-engineer` | **Piper** | Owns quality. Covers the test strategy, unit/integration/E2E suites, LLM fixtures, accessibility audits, mobile device checks and release sign-off. | 07-testing-and-accessibility |
| 14 | `netlify-engineer` | **Nico** | Owns the platform. Covers `netlify.toml`, builds, deploy previews, Functions config and limits, environment variables and secrets, Blobs stores, rate-limit rules, Supabase Auth setup, scheduled jobs, the deploy-ignore rule that saves deploy credits (D-17) and the CI that ships to `main`. | 06-access-and-cost-control (platform parts) |
| 15 | `supabase-auth-engineer` *(added, D-47)* | **Hollis** | Owns Supabase Auth: email and password plus Google sign-in, the `profiles` and `diagnostic_runs` tables with row level security, the `service_role`-only run-ledger functions, and the token, role and recent-sign-in checks in every function. All work reviewed by the security-engineer. | 08-auth-and-roles |

### Why only one added role

- **Added: `frontend-engineer`.** The required roster designs the UI (Sable, Wren) and makes it installable (PWA), but nobody writes the product's screens. The org chart renderer, role cards and accessible cost table are the core of the product and a full-time job. Folding them into the PWA role would overload it.

**Considered and not added** (already covered by a required role):

| Role | Covered by |
|---|---|
| Accessibility specialist | Wren (design), the frontend engineer (build) and QA (audit), all against WCAG 2.2 AA |
| Unit-economics / pricing engineer | The cost math is plain code with golden tests: inputs from bls-data-engineer and the crew engineer, review from the architect |
| Prompt-injection / AI red-teamer | The security engineer, with injection test cases run by QA |
| DevOps / SRE | The netlify-engineer (there are no servers to operate) |
| Technical writer | Each agent maintains the doc it owns; the orchestrator keeps the README |
| Product manager | The owner and the orchestrator |

### How the team works together

```mermaid
flowchart LR
  Owner([Owner]) --> ORC[orchestrator]
  ORC --> ARC[software-architect]
  ORC --> META[meta-agent]
  ARC --> BLS[bls-data-engineer]
  ARC --> CREW[diagnostic-crew-engineer]
  ARC --> CON[agent-console-engineer]
  ARC --> NET[netlify-engineer]
  WREN[ux-designer-apple-hig · Wren] --> SABLE[ui-designer-apple-liquid-glass · Sable]
  SABLE --> FE[frontend-engineer]
  FE --> PWA[pwa-mobile-engineer]
  CREW <--> SMB[smb-operations-analyst]
  SEC[security-engineer] -. reviews .-> CON
  SEC -. reviews .-> NET
  SEC -. reviews .-> CREW
  ARC --> AUTH[supabase-auth-engineer · Hollis]
  SEC -. reviews .-> AUTH
  QA[qa-engineer] -. gates release .-> ORC
```

**Required review pairs** (no merge without both):

| Change | Review |
|---|---|
| Anything in the console's chat, approve or GitHub path | agent-console-engineer + security-engineer |
| Crew prompts and schemas | diagnostic-crew-engineer + smb-operations-analyst |
| Wage snapshot or cost math | bls-data-engineer + software-architect |
| UI | frontend-engineer + Wren and Sable |
| Sign-in, roles, RLS, SQL migrations, token checks | supabase-auth-engineer + security-engineer (D-47) |
| Every release | qa-engineer sign-off |

---

## Part 2: Diagnostic crew (runtime agents inside the product)

The crew runs in this order, one short Netlify Function call per step. Each step reads earlier steps' outputs from Netlify Blobs and returns one JSON object validated by zod. **No crew agent produces money figures.** Costs are computed in code from the wage snapshot and `pricing.json`.

| Step | Crew agent | One-line job | Main output |
|---|---|---|---|
| 1 | **Process Archaeologist** (Margo) | Digs the business's real processes and recurring tasks out of the owner's plain-language description, with volumes and frequency, and flags what is missing or assumed. | process and task inventory, assumptions, clarifying gaps |
| 2 | **Org Designer** (Felix) | Groups those tasks into roles and draws a synthetic org chart, marking each role as agent-staffed, human-staffed or hybrid, and maps each role to a BLS SOC occupation. | org chart nodes/edges, role verdicts with reasons, SOC codes |
| 3 | **Connector Architect** (Bridget) | Names the tools and connectors each agent role would need (and whether an MCP server exists), and lists the data access and permissions it implies. | connectors per role, access scopes, MCP availability |
| 4 | **Approval Officer** (Grace) | Places human-approval gates wherever a mistake is costly or hard to undo: money movement, external messages, legal/tax, hiring and refunds. Rates each role's readiness. | approval checkpoints per role, readiness scores, risks |
| 5 | **Unit Economist** (Penny) | Estimates each agent role's workload (task volume, tokens per task, human review minutes) so code can compare monthly agent cost with the local median wage. | volume and token assumptions per role (numbers in, no dollars out) |

The crew is part of the product, not the build team. It is designed and tested by `diagnostic-crew-engineer` and checked for realism by `smb-operations-analyst`. Its specs live in `crew/`, never in `.claude/agents/`.

---

## Part 3: Skills, and which agents share them

Skills are listed once. "Primary" means the agent owns the skill and is the reviewer of record. "Shared" agents need working fluency.

### 3.1 Build-team skill matrix

| Skill | What it covers | Primary | Shared with |
|---|---|---|---|
| **Team orchestration** | Task breakdown, sequencing, handoffs, status, definition of done | orchestrator | meta-agent |
| **Agent authoring** | Claude Code subagent format, prompt design, tool and model choice, agent evals | meta-agent | diagnostic-crew-engineer, orchestrator |
| **System architecture** | Module boundaries, contracts, data flow, trade-off records | software-architect | netlify-engineer, agent-console-engineer, diagnostic-crew-engineer |
| **TypeScript / Node** | Typed, tested code for functions, scripts and shared libraries | software-architect | bls-data-engineer, agent-console-engineer, diagnostic-crew-engineer, frontend-engineer, netlify-engineer, qa-engineer |
| **Schema design and validation (zod / JSON Schema)** | Strict input/output contracts, versioning, validation at every boundary. Schemas sent to Claude carry no min/max keywords; zod enforces bounds after parsing (D-23) | software-architect | diagnostic-crew-engineer, agent-console-engineer, bls-data-engineer, qa-engineer |
| **Netlify Functions** | v2 API, the 60 s sync / 15 min background / 30 s scheduled limits, streaming, config | netlify-engineer | agent-console-engineer, diagnostic-crew-engineer, software-architect, security-engineer |
| **Netlify Blobs** | Stores, strong consistency, `onlyIfMatch`/`onlyIfNew` conditional writes, retention | netlify-engineer | agent-console-engineer, diagnostic-crew-engineer, software-architect |
| **Netlify platform ops** | `netlify.toml`, builds, deploy previews, env vars and secrets, Supabase Auth, rate-limit rules | netlify-engineer | security-engineer, pwa-mobile-engineer |
| **CI/CD (GitHub Actions)** | Lint/test/build pipelines, scheduled jobs, PR checks, the frontmatter check (D-25), the wage refresh with a manual trigger (D-29) | netlify-engineer | qa-engineer, bls-data-engineer |
| **Claude API** | Messages API, structured outputs, `strict` tools, streaming, effort (`high` for every crew step, D-20), refusals, fallbacks, caching, token cost, `maxRetries: 0` with our own step retries (D-21) | agent-console-engineer, diagnostic-crew-engineer | meta-agent, software-architect, security-engineer |
| **Prompt engineering** | System prompts, few-shot examples, keeping outputs bounded and consistent | diagnostic-crew-engineer | meta-agent, agent-console-engineer |
| **LLM evaluation** | Eval sets, rubrics, record/replay fixtures, regression runs within a budget | diagnostic-crew-engineer | qa-engineer, smb-operations-analyst, meta-agent |
| **GitHub REST API** | Git Data API atomic commits, Contents API, fine-grained PATs, GitHub Apps, rulesets | agent-console-engineer | security-engineer, netlify-engineer |
| **BLS Public Data API** | v1 limits (25/day, 25 series/query; 44 occupations × 12 areas = 22 queries + 1 probe, D-19), OEWS series IDs, area/SOC codes, error handling | bls-data-engineer | — |
| **Wage data engineering** | Snapshot schema, provenance (series ID, data year, source), suppressed cells, OEWS spreadsheet and PayCrunch fallbacks | bls-data-engineer | software-architect, qa-engineer |
| **Unit economics (cost math in code)** | Token pricing, monthly cost formulas, ranges and assumptions, golden tests | bls-data-engineer, diagnostic-crew-engineer | software-architect, smb-operations-analyst, qa-engineer |
| **Small-business operations** | How 5–50-person firms really run bookkeeping, scheduling, service, sales, admin; realistic volumes | smb-operations-analyst | diagnostic-crew-engineer, ux-designer-apple-hig |
| **Business tools and MCP connectors** | QuickBooks/Xero, Google/Microsoft 365, CRMs, POS, help desks; MCP availability and scopes | smb-operations-analyst | diagnostic-crew-engineer, security-engineer |
| **AI risk and approval design** | Where humans must approve; reversibility and error cost; readiness rubric | smb-operations-analyst | diagnostic-crew-engineer, security-engineer |
| **Application security** | Threat modeling, OWASP Top 10 and LLM Top 10, auth, sessions, CSRF, CSP | security-engineer | agent-console-engineer, netlify-engineer, frontend-engineer |
| **Secrets and least privilege** | Env-var secrets, token scoping and expiry, allow-/deny-lists (secret files matched by path and name, not words, D-22), audit logs, kill switch | security-engineer | agent-console-engineer, netlify-engineer |
| **Prompt-injection defense** | Treat model output as untrusted, enforce controls server-side, injection test cases | security-engineer | agent-console-engineer, diagnostic-crew-engineer, qa-engineer |
| **Abuse and cost control** | Quotas, spend caps, rate limits, input caps; retries and refunds (D-27); caps from the per-run estimate (D-20) | security-engineer, netlify-engineer | diagnostic-crew-engineer |
| **PWA (manifest, service worker, caching)** | Installability on iOS/Android, offline sample report, update flow, never caching `/api/*` | pwa-mobile-engineer | frontend-engineer, netlify-engineer |
| **Mobile web performance** | Core Web Vitals, small bundles, image/icon pipeline, real-device testing | pwa-mobile-engineer | frontend-engineer, qa-engineer |
| **Front-end engineering (HTML/CSS/JS)** | Semantic markup, responsive layout, no-framework or light-framework components | frontend-engineer | pwa-mobile-engineer, agent-console-engineer |
| **Data visualization (org chart, cost comparison)** | Tree layout, readable on a phone, table alternative to every chart | frontend-engineer | ui-designer-apple-liquid-glass, ux-designer-apple-hig |
| **Accessibility (WCAG 2.2 AA)** | Semantics, ARIA tree/table patterns, focus, live regions, contrast, 24 px targets, reduced motion | ux-designer-apple-hig, qa-engineer | frontend-engineer, ui-designer-apple-liquid-glass, pwa-mobile-engineer |
| **Apple Human Interface Guidelines** | Navigation, controls, sheets, feedback, platform conventions on iOS | ux-designer-apple-hig | ui-designer-apple-liquid-glass, pwa-mobile-engineer |
| **Visual design: Liquid Glass** | Materials, translucency, depth, type scale, color tokens, light/dark, motion; glass on controls and navigation only, opaque role cards (D-24) | ui-designer-apple-liquid-glass | frontend-engineer |
| **Design systems and tokens** | Tokens as CSS custom properties, component specs, handoff | ui-designer-apple-liquid-glass | frontend-engineer, ux-designer-apple-hig |
| **UX writing** | Plain-language copy, honest cost framing ("ranges, not savings promises"), error and empty states. The banned-words list covers claims and marketing copy, not control labels (D-28) | ux-designer-apple-hig | smb-operations-analyst, ui-designer-apple-liquid-glass |
| **Test automation** | Vitest, MSW, Playwright (mobile emulation, offline), axe (gate: zero serious or critical violations), Lighthouse CI | qa-engineer | frontend-engineer, pwa-mobile-engineer, agent-console-engineer |
| **Supabase Auth** | Email and password and Google sign-in, redirect URLs, publishable vs secret keys, `getClaims`, roles read from `profiles`, recent sign-in from `amr` (D-40, D-43) | supabase-auth-engineer | security-engineer, netlify-engineer, frontend-engineer |
| **Postgres row level security** | RLS policies, least-privilege grants, the sign-up trigger, `service_role`-only functions, advisory locks, SQL tests on local Postgres | supabase-auth-engineer | security-engineer |
| **Technical writing** | Keeping owned docs in `docs/` accurate and cited | orchestrator | every agent, for the doc it owns |

### 3.2 Skills by agent (the same data, read the other way)

| Agent | Primary skills | Shared skills |
|---|---|---|
| orchestrator | Team orchestration, technical writing | Agent authoring |
| meta-agent | Agent authoring | Team orchestration, Claude API, prompt engineering, LLM evaluation |
| software-architect | System architecture, TypeScript/Node, schema design | Netlify Functions, Netlify Blobs, Claude API, wage data, unit economics |
| bls-data-engineer | BLS Public Data API, wage data engineering, unit economics | TypeScript/Node, schema design, CI/CD |
| pwa-mobile-engineer | PWA, mobile web performance | Netlify platform ops, front-end engineering, accessibility, Apple HIG |
| frontend-engineer | Front-end engineering, data visualization | TypeScript/Node, PWA, mobile performance, accessibility, Liquid Glass, design tokens, app security, test automation |
| security-engineer | App security, secrets and least privilege, prompt-injection defense, abuse and cost control | Netlify Functions, Netlify platform ops, Claude API, GitHub REST API, business tools/MCP, AI risk |
| agent-console-engineer | Claude API, GitHub REST API | System architecture, TypeScript/Node, schema design, Netlify Functions, Netlify Blobs, prompt engineering, app security, secrets, prompt-injection defense, front-end engineering, test automation |
| diagnostic-crew-engineer | Claude API, prompt engineering, LLM evaluation, unit economics | Agent authoring, system architecture, TypeScript/Node, schema design, Netlify Functions, Netlify Blobs, small-business ops, business tools/MCP, AI risk, prompt-injection defense, abuse and cost control |
| smb-operations-analyst | Small-business operations, business tools and MCP, AI risk and approval design | LLM evaluation, unit economics, UX writing |
| ui-designer-apple-liquid-glass (Sable) | Liquid Glass visual design, design systems and tokens | Data visualization, accessibility, Apple HIG, UX writing |
| ux-designer-apple-hig (Wren) | Apple HIG, accessibility, UX writing | Small-business ops, data visualization, design tokens |
| qa-engineer | Test automation, accessibility | TypeScript/Node, schema design, CI/CD, LLM evaluation, wage data, unit economics, prompt-injection defense, mobile performance |
| netlify-engineer | Netlify Functions, Netlify Blobs, Netlify platform ops, CI/CD, abuse and cost control | System architecture, TypeScript/Node, GitHub REST API, app security, secrets, PWA |
| supabase-auth-engineer (Hollis) | Supabase Auth, Postgres row level security | Secrets and least privilege, app security, Netlify Functions, TypeScript/Node, test automation, technical writing |

### 3.3 Diagnostic-crew skills (runtime)

These skills are expressed in the crew's prompts and schemas, not in `.claude/agents/`. The last column shows which build-team agents must hold the same skill to design and check that crew agent.

| Skill | Process Archaeologist | Org Designer | Connector Architect | Approval Officer | Unit Economist | Build-team owners |
|---|:-:|:-:|:-:|:-:|:-:|---|
| Eliciting processes from plain language; spotting gaps and assumptions | ● | | | | | diagnostic-crew-engineer, smb-operations-analyst |
| Small-business operations knowledge (5–50 people) | ● | ● | ● | ● | ● | smb-operations-analyst |
| Task-to-role grouping and org design | | ● | | | | smb-operations-analyst |
| BLS SOC occupation mapping | | ● | | | ● | bls-data-engineer, smb-operations-analyst |
| Agent capability judgment (what agents can and can't do well today) | | ● | ● | ● | | diagnostic-crew-engineer, smb-operations-analyst |
| Business tools, connectors and MCP availability | | | ● | | | smb-operations-analyst, security-engineer |
| Data access and least-privilege scoping | | | ● | ● | | security-engineer |
| Risk, reversibility and approval-gate placement | | | | ● | | smb-operations-analyst, security-engineer |
| Readiness scoring with the rubric | | ● | | ● | | smb-operations-analyst |
| Workload and token estimation (volumes, tokens per task, review minutes) | | | | | ● | diagnostic-crew-engineer, bls-data-engineer |
| Strict JSON output against a zod schema, with no money figures | ● | ● | ● | ● | ● | diagnostic-crew-engineer, software-architect |
| Treating the business description as untrusted input (injection-resistant) | ● | ● | ● | ● | ● | security-engineer, diagnostic-crew-engineer |
| Honest uncertainty: state assumptions, never promise savings | ● | ● | ● | ● | ● | smb-operations-analyst, ux-designer-apple-hig |

---

## Next step

Done: Part 1 is fifteen `.claude/agents/*.md` files (the 15th, `supabase-auth-engineer`, added 2026-12-12 by D-47). When a role changes, the `meta-agent` updates its file. Each file needs:
- frontmatter with `name`, `description`, `tools` and `model` (never `fable`, D-10), checked in CI by `scripts/check-agent-frontmatter.py` (D-25)
- a system prompt built from the job line, the primary and shared skills, the owned docs and the review pairs above
- Sable's and Wren's personas, written into their prompts

Crew agents (Part 2) are specified in `crew/*.md` and maintained by `diagnostic-crew-engineer`.
