# CLI flags the orchestrator relies on
Source: https://code.claude.com/docs/en/cli-reference, https://code.claude.com/docs/en/sub-agents
Retrieved: 2026-12-11

| Flag | What it does (official) | Use here |
|---|---|---|
| `--agent <name>` | Run the session as that agent; overrides the `agent` setting | `claude --agent orchestrator` for team work |
| `--agents '<json>'` | Define session-only subagents; with `--print` may be a JSON file path (v2.1.281+); validated at startup | Quick experiments with a draft expert, without touching `.claude/agents/` |
| `--worktree`, `-w [name]` | Start in an isolated worktree at `<repo>/.claude/worktrees/<name>`; accepts `#<PR>` or a PR URL | Parallel sessions on overlapping files |
| `--permission-mode <mode>` | `default`, `acceptEdits`, `plan`, `auto`, `dontAsk`, `bypassPermissions`, or `manual` (= `default`) | `plan` to review a large plan first |
| `--model <alias or id>` | Session model: `sonnet`, `opus`, `haiku`, `fable`, or a full name | Use `opus`/`sonnet`/`haiku` only; **never `fable` (D-10)** |
| `--effort <level>` | `low`, `medium`, `high`, `xhigh`, `max`, `ultracode` (model-dependent) | Optional |
| `--allowedTools` / `--disallowedTools` | Allow without prompting / deny rules; a bare name removes the tool; `"Agent(Explore)"` blocks a subagent | Block unwanted agent types |
| `--tools` | Restrict built-in tools (`""`, `"default"`, or a list) | — |
| `--settings <file-or-json>` | Session-only settings; overrides file values, lists merge | e.g. `{"env":{"CLAUDE_CODE_FORK_SUBAGENT":"0"}}` to let Claude wait for experts |
| `--setting-sources user,project,local` | Load only those sources (teammates inherit the list) | — |
| `--add-dir <path>` | Extra working directories; most `.claude/` config is not discovered there (agents and skills are) | — |
| `--append-subagent-system-prompt[-file]` | Append text to every subagent's prompt, `-p` only (v2.1.205+ / v2.1.261+) | Headless runs only |
| `-p`, `--print` | Non-interactive; Claude can wait for subagents; no teammates | Scripted checks |
| `--max-turns <n>` | Turn limit, print mode only | — |
| `--debug`, `--debug-file` | Debug log (shows skipped agent files, unrecognized fields) | Diagnose an expert that didn't load |
| `--continue` / `--resume` | Resume the latest / a named session | Subagents can be resumed after a session resume |
| `--bare` | Skips discovery of hooks, skills, subagents, MCP, memory, CLAUDE.md | **Don't** use for team work: experts wouldn't load |

Related environment variables (set in settings `env`): `CLAUDE_CODE_FORK_SUBAGENT`, `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS`, `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`, `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`, `CLAUDE_CODE_SUBAGENT_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL_FORCE`, `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`.

## What this means for LumenAI
- The standard start is `claude --agent orchestrator`. Everything else is optional tuning.
- Model flags and per-invocation `model` parameters stay on the allowed aliases (D-10).
- Changing `.claude/settings.json` is a human-only change (console deny-list, D-12); session-only tweaks go through `--settings`.
