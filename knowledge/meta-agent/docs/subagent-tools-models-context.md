# Subagent tools, model choice, skills preload, memory and context
Source: https://code.claude.com/docs/en/sub-agents (sections "Choose a model", "Choose an effort level", "Available tools", "Restrict which tools a subagent can use", "Permission modes", "Preload skills into subagents", "Enable persistent memory", "What loads at startup")
Retrieved: 2026-12-11

## Model resolution (first that applies)
1. Per-invocation `model` on the Agent call (alias only).
2. Agent file `model` (incl. `inherit`).
3. `CLAUDE_CODE_SUBAGENT_MODEL`.
4. Main conversation's model (or the spawning subagent's, for nested agents).
- `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1` makes Claude Code ignore every file's `model`.
- A family alias (`opus`) runs the parent's exact version when the parent is in the same family; use a full id to pin another version.
- An `availableModels` allowlist that blocks a subagent's model falls back (newest permitted in the family → `CLAUDE_CODE_SUBAGENT_MODEL` → parent model).
- No per-subagent thinking setting; subagents inherit the main conversation's extended-thinking config.

## Effort
`effort` field overrides the session level but not `CLAUDE_CODE_EFFORT_LEVEL`. Without it: env var → spawning agent's effort / a skill's turn effort → `CLAUDE_CODE_SUBAGENT_EFFORT` → session level (only if same model).

## Tools
- Subagents inherit built-in and MCP tools, minus: `Agent` (at the depth limit), `AskUserQuestion`, `EndConversation`, `EnterPlanMode`, `ExitPlanMode` (unless `permissionMode: plan`), `propose_skills`, `ScheduleWakeup`, `WaitForMcpServers`, `Workflow`.
- Background subagents (the default) keep only a fixed set: MCP tools, `SubagentHandback`, `Read`, `Grep`, `Glob`, `LSP`, `Bash`, `PowerShell`, `Edit`, `Write`, `NotebookEdit`, `WebFetch`, `WebSearch`, `TodoWrite`, `Skill`, `ToolSearch`, `EnterWorktree`, `ExitWorktree`, `Monitor`, `TaskStop`, `SendMessage`, `Artifact`, `ListPlugins`, `ListSkills`, `SearchPlugins`, `SearchSkills`, `REPL`. Others are removed without error.
- If no `tools` entry resolves, the subagent usually fails to launch ("Agent would be spawned with zero tools").
- `tools: Read, Grep, Glob, Bash` still lets the agent change files through Bash. For command-level limits, use `permissions.deny` rules like `Bash(git push *)` (they apply to the main thread and subagents).
- Withhold one server: `disallowedTools: mcp__github`; all MCP: `mcp__*`. Server names containing `__` need care (`mcp__reports__v2__*` in `tools`).

## Permission modes
Unset → inherits the main mode. If the main conversation is in `bypassPermissions`, `acceptEdits` or `auto`, the subagent runs in that mode regardless. In main `plan` mode, subagents stay in plan mode. In `default`/`dontAsk`, the subagent's own value applies (but it can't escalate to `bypassPermissions`).

## Skills preload
- `skills:` injects each listed skill's **full content** at startup (first 32). Without it, the agent can still discover and invoke project/user/plugin skills via the Skill tool. To block skill use entirely, omit `Skill` from `tools` or add it to `disallowedTools`.
- Skills with `disable-model-invocation: true` can't be preloaded.

## Persistent memory (`memory:`)
| Scope | Directory |
|---|---|
| `user` | `~/.claude/agent-memory/<agent>/` |
| `project` | `.claude/agent-memory/<agent>/` (shareable via git; recommended default) |
| `local` | `.claude/agent-memory-local/<agent>/` (not committed) |
When on: the prompt gets memory instructions plus the first 200 lines / 25 KB of `MEMORY.md`, and **Read, Write, Edit are added** to the tools (they work outside the memory dir too). No effect if auto memory is off.

## Startup context of a non-fork subagent
Own system prompt + environment, the delegation message, all CLAUDE.md levels (unless `omitClaudeMd`), git status, preloaded skills, sibling roster (only with `SendMessage` and named siblings). Not the parent's history, output style or context-window size.

## What this means for LumenAI
- Roster model picks are honored only while nobody sets `CLAUDE_CODE_SUBAGENT_MODEL_FORCE`; never set it.
- Keep `SendMessage` out of specialists' `tools` so they can't message siblings (handoffs go through the orchestrator).
- Adding `memory:` to an agent silently grants Read/Write/Edit; fine for current agents (they have them) but a read-only reviewer would gain write access. `project` memory writes to `.claude/agent-memory/`, which is **not** on the console allow-list (D-12 lists `.claude/agents/**` and `.claude/skills/**`), so console sessions couldn't commit it; decide with the owner before enabling.
- Skills are preloaded in full into every listed agent: keep each `SKILL.md` short and list only skills the agent needs (meta-agent rule).
