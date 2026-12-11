# Subagent file format: every frontmatter field
Source: https://code.claude.com/docs/en/sub-agents (sections "Choose the subagent scope", "Write subagent files", "Frontmatter reference", "Subagent files Claude Code skips")
Retrieved: 2026-12-11

## File and location
- One Markdown file per agent: YAML frontmatter between `---` lines, then the system prompt as Markdown. The body becomes the agent's system prompt; it does **not** get the Claude Code system prompt (only environment details are appended).
- Scopes, highest priority first: managed settings → `--agents` CLI JSON → `.claude/agents/` (project) → `~/.claude/agents/` (user) → plugin `agents/`. Same `name` in two scopes: the higher one wins.
- `.claude/agents/` is scanned **recursively**; subfolders don't change the identity (only `name` does). Two files in one directory with the same `name`: only one loads (`/doctor` reports it).
- Claude Code watches `.claude/agents/` and picks up edits within seconds, no restart (except `--add-dir` dirs and `--disable-slash-commands`).

## Frontmatter fields (exact names; camelCase for multi-word)
Unknown fields are **ignored silently**. `claude --debug` logs `does not recognize or apply` for misspelled top-level fields (v2.1.296+).

| Field | Req. | Allowed values / format |
|---|---|---|
| `name` | **yes** | Unique id, ≤ 256 chars, no `:`, must not start with `-`. Filename needn't match. Hooks see it as `agent_type`. |
| `description` | **yes** | When Claude should delegate. "use proactively" encourages delegation. |
| `tools` | no | Comma-separated string (`Read, Grep, Bash`) or YAML list. Omitted → inherits every tool available to subagents. `Agent(a, b)` limits spawnable types (main-thread `--agent` only). Use `skills`, not `Skill`, to preload. |
| `disallowedTools` | no | Same format; removed first, then `tools` is resolved. `Bash(git push *)` still removes all of Bash. `mcp__server` / `mcp__*` for MCP. |
| `model` | no | `sonnet`, `opus`, `haiku`, `fable`, a full id such as `claude-opus-5-5`, or `inherit`. Omitted → subagent model order (ends at the main conversation's model). |
| `permissionMode` | no | `default`, `acceptEdits`, `auto`, `dontAsk`, `bypassPermissions`, `plan`, or `manual` (= `default`). Ignored for plugin agents. |
| `maxTurns` | no | Integer; output returned marked partial at the limit. |
| `autoCompactWindow` | no | Plain integer ≥ `100000` (v2.1.296+). |
| `skills` | no | List of skill names to preload in full at startup (first 32 distinct). Can't preload skills with `disable-model-invocation: true`. Missing ones are skipped with a debug-log warning. |
| `mcpServers` | no | List of server names (strings) or inline `{name: {type, command, ...}}` definitions. Ignored for plugin agents. |
| `hooks` | no | Lifecycle hooks scoped to this agent (`PreToolUse`, `PostToolUse`, `Stop`→`SubagentStop`). Ignored for plugin agents. |
| `memory` | no | `user`, `project`, or `local`. |
| `background` | no | `true` keeps it in the background even when Claude asks to wait. |
| `omitClaudeMd` | no | `true` → start without user/project/local CLAUDE.md (v2.1.271+). Ignored as main-session agent. |
| `effort` | no | `low`, `medium`, `high`, `xhigh`, `max` (model-dependent). |
| `isolation` | no | `worktree` only. |
| `color` | no | `red`, `blue`, `green`, `yellow`, `purple`, `orange`, `pink`, `cyan`. |
| `initialPrompt` | no | Auto-submitted first turn when run as main session agent. Ignored for plugin agents. |
| `experimental` | no | Map; only key `cacheTtl`: `5m` or `1h` (v2.1.248+). |

## Files Claude Code skips (project/user/managed dirs)
- No `name` → treated as documentation.
- Opening `---` not on **line 1** → treated as documentation (no frontmatter).
- `name` starting with `-`, containing `:`, or > 256 chars → skipped, error in debug log.
- `name` without `description` → skipped.
- YAML that doesn't parse → skipped, parse error in debug log.
(A *plugin* agent with bad/missing name or unparsable YAML still loads, under its filename.)

Check a directory before a session: `claude plugin validate .claude/agents` finds frontmatter that doesn't parse; it does **not** flag a parsable file with no `name`.

## Minimal valid file (official example)
```markdown
---
name: code-reviewer
description: Reviews code for quality and best practices
tools: Read, Glob, Grep
model: sonnet
---

You are a code reviewer. ...
```

## What this means for LumenAI
- Every build-team file must start `---` on line 1 and have `name` (= the filename stem, by repo convention, so the roster and the console match) and `description`.
- `model`: **only** `opus`, `sonnet`, `haiku` or `inherit` (D-10). The official docs list `fable` as valid; the repo forbids it, so the review checklist must reject it even though Claude Code would accept it.
- `color` must be one of the 8 listed values; anything else is silently ignored. Current files use valid colors.
- Specialists keep `Agent` out of `tools`; only `orchestrator` has it.
- Since unknown fields are silently ignored, a typo like `allowedTools:` or `disallowed-tools:` (skill-style spelling) in an agent file does nothing. Use `disallowedTools`.
