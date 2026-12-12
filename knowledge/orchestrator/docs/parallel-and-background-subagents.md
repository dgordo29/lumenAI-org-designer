# Running subagents in parallel, foreground and background
Source: https://code.claude.com/docs/en/sub-agents (sections "Run subagents in foreground or background", "Let subagents spawn their own subagents", "Concurrent subagent limit", "Fork the current conversation", "Available tools", "Common patterns")
Retrieved: 2026-12-11

## Foreground vs background
- **Foreground**: blocks the main conversation until done; permission prompts pass through to the user.
- **Background**: runs concurrently. Permission prompts surface in the main session, naming the subagent. A "for the rest of the session" answer applies to the whole session.
- **Default**: with nothing configured, a subagent Claude spawns from the main conversation (other than `web-fetch`) **starts in the background**. Its result reaches Claude as a **completion notification in a later turn**; Claude waits for it before reporting the result.
- `claude -p` and the Agent SDK: Claude can choose to wait.
- Interactive terminal / VS Code / desktop: Claude can only wait for a subagent if **fork mode is off** (`CLAUDE_CODE_FORK_SUBAGENT=0` in settings `env`, then restart). Fork mode is on by default (terminal since v2.1.232, everywhere since v2.1.302).
- `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1` makes Claude wait for every subagent and turns off background commands.
- `background: true` in an agent's frontmatter keeps it in the background even when Claude asks to wait.

## Background tool set
Background subagents keep: all MCP tools, `SubagentHandback`, `Read`, `Grep`, `Glob`, `LSP`, `Bash`, `PowerShell`, `Edit`, `Write`, `NotebookEdit`, `WebFetch`, `WebSearch`, `TodoWrite`, `Skill`, `ToolSearch`, `EnterWorktree`, `ExitWorktree`, `Monitor`, `TaskStop`, `SendMessage`, `Artifact`, `ListPlugins`, `ListSkills`, `SearchPlugins`, `SearchSkills`, `REPL`. Most other built-ins are removed silently. Every subagent also loses `AskUserQuestion`, `EnterPlanMode`, `ExitPlanMode` (unless `permissionMode: plan`), `Workflow`, `ScheduleWakeup` and others, and loses `Agent` at the depth limit.

## Parallel patterns (official)
- **Parallel research**: "Research the authentication, database, and API modules in parallel using separate subagents" — each explores independently, then Claude synthesizes.
- **Chain**: run subagents in sequence; Claude passes the relevant output of one to the next.
- **Isolate high-volume work**: tests, docs fetching, logs — only the summary returns.
- For work that must keep running or won't fit one context window, use separate sessions with cross-session messaging.

## Limits
| Limit | Default | Change with |
|---|---|---|
| Concurrent subagents | at least **20** at once; beyond that the spawn fails with `Concurrent subagent limit reached` (don't retry) | `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS` (v2.1.217+) |
| Nesting depth | **3 layers** below the main conversation; at the limit `Agent` is withheld | `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` (`1` turns nesting off) |
| Total subagents per session | no limit | — |

Resuming a finished subagent takes a fresh slot without checking the limit. Nested subagents run on their parent subagent's model unless they set `model`. To keep a subagent from spawning, omit `Agent` from its `tools`.

## Forks
- A fork inherits the full conversation and shares the prompt cache, so it is cheaper than a fresh subagent for tasks needing the same context. `/subtask <task>` starts one manually.
- A fork can't spawn further forks. Claude can pass `isolation: "worktree"` when spawning a fork.
- Stop forks only: `"Agent(fork)"` in `permissions.deny`.

## Viewing progress
`/tasks` lists running subagents with model and effort. Finished background subagents leave the panel; failed or stopped rows stay 30 s.

## What this means for LumenAI
- "Launch every ready expert in one message" works: each Agent call starts a background subagent, so independent experts (e.g. Wren and bls-data-engineer) run at the same time. The orchestrator must **wait for all completion notifications** before routing the next dependent step or reporting status.
- 14 experts at once (15 agents including the orchestrator, D-47) fits under the default 20-slot limit; there is no need to change it.
- The experts' tools (`Read, Write, Edit, Glob, Grep, Bash, WebFetch, WebSearch`) all survive the background filter, so running them in the background loses nothing.
- Experts don't list `Agent`, so they can't nest. Only the orchestrator delegates (CLAUDE.md: "Only the orchestrator has the Agent tool").
- Parallel experts editing the same file will collide. Give parallel tasks disjoint file sets, or use worktrees (see `worktrees-parallel-work.md`).
