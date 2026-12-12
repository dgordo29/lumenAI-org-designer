# orchestrator knowledge folder

Reference notes from the official Claude Code docs (code.claude.com/docs, retrieved 2026-12-11) on delegating to subagents and running them in parallel, plus two worked examples of planning and routing for LumenAI.

## docs/
- `docs/subagent-delegation.md`: how the main thread picks and briefs a subagent, exactly what context a subagent starts with, what comes back (scanning, partial output, errors), resuming with `SendMessage`.
- `docs/parallel-and-background-subagents.md`: foreground vs background (background is the default), fork mode and waiting, background tool set, the 20-concurrent and 3-deep nesting limits, forks.
- `docs/main-thread-agent.md`: `claude --agent orchestrator`: system-prompt replacement, `Agent(type, ...)` spawn allowlist, `--agents`, model resolution order.
- `docs/agent-teams.md`: experimental agent teams vs subagents, how subagent definitions apply to teammates (skills are not), limits, and why the build team keeps them off.
- `docs/worktrees-parallel-work.md`: `--worktree`, `isolation: worktree`, base branch (`fresh` vs `head`), what isolation enforces and shares.
- `docs/coordination-hooks.md`: `SubagentStart`, `SubagentStop`, `TaskCreated`, `TaskCompleted`, `TeammateIdle`, stop decision control.
- `docs/cli-flags.md`: CLI flags and environment variables relevant to running the team.

## examples/
- `examples/01-parallel-plan-sample-report.md`: a full plan for "ship the public sample report page" (D-15): tasks, waves that launch in parallel, dependencies, review pairs, routed handoffs, status line.
- `examples/02-handoff-and-routing.md`: a well-formed expert handoff (Done / Checks / Needs / Open questions) and the orchestrator's routing decision, including a request declined because it breaks D-15/D-11.

## How examples were verified
Both examples are plans, not code, so they can't be executed. They were checked by hand against `docs/decisions.md` (D-01..D-16; re-checked 2026-12-11 against D-17..D-29, which changed only example 01's D-16 row for the D-28 control-label exemption), the review-pair table in `docs/expert-roster.md` and the handoff format in `.claude/agents/orchestrator.md`. Every agent name used as an owner or reviewer was checked by script (`test -f .claude/agents/<name>.md` for all 10 → all `ok`, 2026-12-11). Paths under `crew/fixtures/`, `evals/` and `src/lib/schemas/` (now `tests/evals/` and `netlify/functions/_lib/schemas/`, D-31, D-48), and the timings and test counts in example 02, are illustrative.

## Findings worth knowing (from the official docs)
- Subagents Claude spawns start **in the background** by default; the orchestrator must wait for every completion notification before routing dependent work.
- The orchestrator's brief is the expert's only task context (plus CLAUDE.md and preloaded skills).
- Agent teams (if ever enabled) let experts message each other directly and **don't apply `skills:`**, both at odds with how this team is set up.
- The official docs accept a `fable` model alias; D-10 forbids it.
- Resolved by D-48 (2026-12-12): the sample is `site/sample/report.json`, served at `/sample/report.json`; doc 04 now agrees. Round three also added the 15th agent (`supabase-auth-engineer`, D-47), moved enforcing code to `netlify/functions/_lib/` (D-31) and created `docs/build-plan.md` (orchestrator-owned).
