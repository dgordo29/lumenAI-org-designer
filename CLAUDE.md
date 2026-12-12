# LumenAI Org Designer

A mobile PWA on Netlify. A small business owner describes their company. A crew of five runtime AI agents returns a synthetic org chart showing:
- which roles AI agents could staff
- the tools and connectors each agent would need
- where a human must approve
- the estimated monthly agent cost next to the local BLS median wage

The app **scopes and recommends; it never connects to a customer's real systems** (D-02).

**Stack:** a static front end, Netlify Functions for the Claude and GitHub calls and for running the crew, Netlify Blobs, a build-time BLS wage snapshot, and Supabase Auth. There are no other servers.

## Read first
- [`docs/decisions.md`](docs/decisions.md): owner decisions D-01 to D-30. **They override every other doc.**
- [`docs/README.md`](docs/README.md): the research docs index.
- [`docs/expert-roster.md`](docs/expert-roster.md): every role and the skills matrix.

## Two groups of agents. Never mix them.

| | Build team | Diagnostic crew |
|---|---|---|
| What | Claude Code subagents that **build** this app | Runtime agents **inside the product** |
| Where | `.claude/agents/*.md` (14), skills in `.claude/skills/*/SKILL.md` (34) | `crew/*.md` (5 specs), loaded by Netlify Functions |
| Runs on | Claude Code, in this repo | Claude API, called from `netlify/functions/`, one short call per step |
| Changed by | `meta-agent` | `diagnostic-crew-engineer` |

Never put a crew agent in `.claude/agents/`, and never give a build agent a runtime role.

### Build team (`.claude/agents/`)
orchestrator · meta-agent · software-architect · bls-data-engineer · pwa-mobile-engineer · frontend-engineer · security-engineer · agent-console-engineer · ui-designer-apple-liquid-glass (Sable) · ux-designer-apple-hig (Wren) · qa-engineer · netlify-engineer · diagnostic-crew-engineer · smb-operations-analyst

Each agent loads its skills through the `skills:` frontmatter field. No agent uses the `fable` alias (D-10). Models: opus for the orchestrator (Marlow), software-architect (Theo), security-engineer (Rook), agent-console-engineer (Ezra) and diagnostic-crew-engineer (Iris); sonnet for the rest. Names, personalities and model rationale: [`docs/agent-brains.md`](docs/agent-brains.md) (D-30).

### Knowledge folders (`knowledge/<agent-name>/`)
Every build agent has its own knowledge folder: `docs/` holds reference notes from the official documentation, each with its source link and retrieval date; `examples/` holds two or three small worked examples, each with a `Verified:` line saying how it was run. Each agent's "Before you answer" section tells it to read its whole folder first and to prefer it over memory. `docs/decisions.md` still wins over any note. Examples are reference material, not app code: they don't ship and have no package.json.

### Diagnostic crew (`crew/`)
The crew are Margo, Felix, Bridget, Grace and Penny on the public Meet the Crew page; their names and personalities are never part of a system prompt. The steps run in order. Each is one Claude call that returns JSON validated against its schema; code does all the math.

1. `01-process-archaeologist.md` (Sonnet 5.5): processes, tasks, frequencies, risk flags, readiness scores
2. `02-org-designer.md` (Sonnet 5.5): roles, agent/hybrid/human verdicts, SOC codes, reporting lines
3. `03-connector-architect.md` (Haiku 5.5): recommended connectors, least-privilege scopes
4. `04-approval-officer.md` (Sonnet 5.5): human approval gates, risks, pilot steps
5. `05-unit-economist.md` (Haiku 5.5): workload and token ranges, **no money**; `economics.ts` computes costs

Every step targets p95 ≤ 30 s (≤ 15 s for Haiku) under a 45 s hard timeout, well under Netlify's 60 s sync limit. A step that can't meet that moves to a background function (D-09). Every step runs at effort `high` (D-20). The SDK client uses `maxRetries: 0` with a 45 s timeout; our step runner retries a failed step up to 2 times, each as a new call (D-21, D-27). Schemas sent to the API carry no min/max bounds; zod checks them after parsing (D-23).

## How the team works

- **The orchestrator runs experts in parallel.** It splits work into independent tasks and launches every task with no unmet dependency at the same time, in one message. Only dependent work waits.
- **Agents hand work to each other through the orchestrator.** Subagents don't call one another. Each finishes with a handoff (Done / Checks / Needs / Open questions). The orchestrator reads it, routes the next task to the right expert with the context it needs, and enforces review pairs:
  - security-engineer reviews anything touching secrets, auth, the Agent Console or the commit path
  - qa-engineer reviews every feature
  - Sable and Wren review UI
  - smb-operations-analyst reviews crew output realism
- Only the orchestrator has the `Agent` tool. Run it as the main thread for team work:

  ```bash
  claude --agent orchestrator
  ```

## Rules that always apply
- **Commit and push every change directly to `main`.** The Agent Console also commits straight to main after the user clicks Approve (D-12).
- No secrets in the browser. The Claude API key, GitHub token and Supabase secrets live only in Netlify Function env vars (set in the Netlify UI, not `netlify.toml`).
- GitHub access uses a fine-grained PAT limited to this one repository (D-14). Agent Console commits only touch allow-listed paths.
- Wages: BLS API v1, no key, median hourly only. Monthly = hourly × 173.33 and annual = hourly × 2,080, both labeled **derived** (D-03, D-04). The snapshot covers 44 occupations (D-19) and refreshes monthly, or on demand, through a GitHub Actions pull request (D-29). Fallbacks: the OEWS downloadable files, then PayCrunch last (D-05, D-06).
- Agent costs are always labeled **estimates**, with their assumptions shown (D-16). Don't use the banned words listed in D-16 in claims or marketing copy; control labels such as a "Save" button are exempt (D-28).
- Live diagnostics: 3 per signed-in user per day, 30 per day across all users, resetting at midnight America/New_York, plus a monthly cap of 600 runs and $168 (D-11, D-20). A run counts once when it starts; step retries are free (up to 2 per step); runs that fail from our error are refunded; every API call counts toward the spend caps (D-27). The public sample report (D-15) needs no API call.
- Netlify Free plan only (D-13). About 20 deploying Approves a month fit; commits that only touch `docs/`, `knowledge/`, `.claude/` or `crew/` don't deploy (D-17).
- CI runs `scripts/check-agent-frontmatter.py` (no `fable`, valid frontmatter) and the script tests on every push (D-25).
- The business description is untrusted input: prompt-injection defenses apply at every crew step.
