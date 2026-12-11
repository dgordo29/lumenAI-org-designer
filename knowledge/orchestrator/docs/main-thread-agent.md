# Running a subagent as the main thread (`claude --agent`)
Source: https://code.claude.com/docs/en/sub-agents (sections "Invoke subagents explicitly", "Restrict which subagents can be spawned", "Disable specific subagents", frontmatter `initialPrompt`/`omitClaudeMd`/`mcpServers`), https://code.claude.com/docs/en/cli-reference (`--agent`, `--agents`)
Retrieved: 2026-12-11

## Starting the session
```bash
claude --agent orchestrator          # this repo's documented way to run team work
```
- The main thread takes on that agent's **tool restrictions and model**.
- Unless the agent's prompt is empty, its markdown body **replaces the default Claude Code system prompt entirely** (like `--system-prompt`).
- `CLAUDE.md` files and project memory **still load**, even if the agent sets `omitClaudeMd` (that field is ignored in main-session mode).
- With `-p`, a custom agent with its own prompt also starts without the git status snapshot.
- The startup header shows `@<name>` so you can confirm it's active.
- Project default: `{"agent": "orchestrator"}` in `.claude/settings.json`. The `--agent` flag overrides the setting.
- `initialPrompt` (frontmatter) is auto-submitted as the first user turn **only** when the agent is the main session agent.
- Frontmatter `hooks` and `mcpServers` apply in main-session mode too (after the folder is trusted).
- `autoCompactWindow` has no effect in main-session mode.

## Controlling which experts the main thread can start
- `tools: Agent` (no parentheses) → may spawn any subagent type.
- `tools: Agent(worker, researcher), Read, Bash` → may spawn **only** the listed types. This allowlist works **only** for an agent running as the main thread via `--agent`; inside an ordinary subagent definition the type list is ignored.
- No `Agent` in `tools` → can't spawn subagents at all.
- To block specific agents while allowing the rest, use deny rules: `"permissions": {"deny": ["Agent(Explore)"]}` or `claude --disallowedTools "Agent(Explore)"`.
- The Task tool was renamed Agent in v2.1.63; `Task(...)` still works as an alias.

## Session-only agents (`--agents`)
`claude --agents '<json>'` defines subagents for one session (priority 2, above `.claude/agents/`). Each key is a name; values take `prompt` plus frontmatter fields (`description`, `tools`, `disallowedTools`, `model`, `permissionMode`, `mcpServers`, `hooks`, `maxTurns`, `autoCompactWindow`, `skills`, `initialPrompt`, `memory`, `effort`, `background`, `omitClaudeMd`, `isolation`). `color` and `experimental` are ignored there. With `-p`, the value can be a path to a JSON file (v2.1.281+).

## Model selection order for the experts it spawns
1. per-invocation `model` parameter on the Agent call (alias only),
2. the expert's `model` field (incl. `inherit`),
3. `CLAUDE_CODE_SUBAGENT_MODEL`,
4. the main conversation's model.
`CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1` overrides every expert's `model` field. A family alias such as `opus` resolves to the parent's exact version when the parent is the same family.

## What this means for LumenAI
- `claude --agent orchestrator` makes the orchestrator's body the whole system prompt, so its "How you work" steps and the handoff format are what drive the session; CLAUDE.md and `docs/decisions.md` (via CLAUDE.md's pointer) still load.
- Today the orchestrator has `tools: Agent, ...` (any type). A tighter, documented option is `Agent(software-architect, bls-data-engineer, ..., meta-agent)` listing the 13 experts, so it can't drift into built-in `general-purpose` agents for product work. That is a meta-agent change (it owns `.claude/agents/`), not something to do ad hoc.
- Model choices must stay on `opus`, `sonnet`, `haiku` or `inherit`. The official docs also list a `fable` alias and accept it in `--model`; **D-10 forbids it** — never pass it in a per-invocation `model` parameter either.
- Don't set `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` in this repo: it would silently override the roster's per-expert model picks.
