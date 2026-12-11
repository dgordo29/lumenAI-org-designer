# Agent teams (experimental) vs subagents
Source: https://code.claude.com/docs/en/agent-teams, https://code.claude.com/docs/en/sub-agents (section "Subagent names")
Retrieved: 2026-12-11

## Status and enabling
- **Experimental, off by default.** Enable with `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` (shell or settings `env`).
- Only interactive sessions spawn teammates; with `-p` / Agent SDK a named subagent stays an ordinary subagent.
- Side effect: while enabled, **any subagent Claude spawns with a `name` launches as a teammate** (unless it's a fork or passes `isolation` on the call). Claude may name subagents on its own, so teams can form without being asked for.

## How it differs from subagents
| | Subagents | Agent teams |
|---|---|---|
| Context | Own window; result returns to caller | Own window; fully independent |
| Communication | Report back to caller (named ones can message each other) | Teammates message each other directly; user can talk to any teammate |
| Coordination | Main agent manages all work | Shared task list + mailbox; self-claiming |
| Token cost | Lower | Higher: each teammate is a full Claude instance |

Components: **team lead** (the main session, fixed for life), **teammates**, **task list** (`~/.claude/tasks/{team-name}/`), **mailbox** (`~/.claude/teams/{team-name}/inboxes/{agent}.json`). Dependent tasks unblock automatically when their prerequisite completes. There is no project-level team config file; `.claude/teams/teams.json` in a repo is not read.

## Subagent definitions as teammates
"Spawn a teammate using the security-reviewer agent type..." applies parts of the definition:
- `tools` (plus `SendMessage` and Task tools for in-process teammates), `model` (if the spawn prompt names none), `disallowedTools`, `effort`, `autoCompactWindow` (in-process), body (appended for in-process, replaces the default prompt for split-pane).
- **`skills` is NOT applied** in either display mode; teammates load skills from project/user settings instead.
- `mcpServers` applies only to split-pane teammates.

## Quality-gate hooks
`TeammateIdle`, `TaskCreated`, `TaskCompleted` — exit code 2 sends feedback and keeps the teammate working / blocks the task change (details in `coordination-hooks.md`).

## Best practices (official)
- Start with **3–5 teammates**; about 5–6 tasks per teammate.
- Give each teammate full task context in the spawn prompt (no lead history carries over).
- **Avoid file conflicts**: each teammate owns a different set of files.
- Tell the lead to wait for teammates before implementing itself.
- Start with research/review tasks before parallel implementation.

## Limitations
No session resumption for in-process teammates (`/resume`, `/rewind`); task status can lag; slow shutdown; one team per session; **no nested teams**; in-process teammates can't run background subagents; no per-teammate permission mode at spawn (they start in the lead's mode); split panes need tmux or iTerm2.

## What this means for LumenAI
- **Keep agent teams off** for the build team. With teams on, experts could message each other directly, which breaks the rule that every handoff goes through the orchestrator (CLAUDE.md, `team-orchestration` skill).
- Teams would also **drop each expert's preloaded `skills:`**, and the roster depends on those skills to carry domain rules (e.g. D-03/D-04 wage math, D-16 banned words).
- Teammates start in the lead's permission mode, so a lead in `bypassPermissions` would give every expert that mode — not acceptable for anything near the console commit path (D-12, D-14).
- If the owner ever wants teams, that is a process change for the owner to approve and for meta-agent to implement, not an orchestrator decision.
