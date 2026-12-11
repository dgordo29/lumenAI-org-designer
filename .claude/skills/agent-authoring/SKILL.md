---
name: agent-authoring
description: "Write and improve Claude Code subagents and skills for this repo. Use when creating or editing files in .claude/agents/ or .claude/skills/."
user-invocable: false
---
# Agent authoring

**Subagents** (`.claude/agents/<name>.md`), per https://code.claude.com/docs/en/sub-agents:
- The YAML frontmatter must start on line 1. Required fields: `name` (kebab-case, no `:`) and `description` (when to delegate). Optional fields used here: `tools`, `model`, `skills`, `color`, `effort`.
- `model`: `opus`, `sonnet`, `haiku` or `inherit` only. **Never `fable`** (decision D-10).
- `skills`: preloads each listed skill's full content at startup (up to 32). List only the skills the agent needs. Every name must match a folder in `.claude/skills/`.
- Leave `Agent` out of `tools` for specialists, so handoffs stay with the orchestrator. Only `orchestrator` gets `Agent`.
- Body = system prompt. Sections: role, personality (the Agent Console shows it), what you own, how you work, hard rules, handoff format.

**Skills** (`.claude/skills/<name>/SKILL.md`), per https://code.claude.com/docs/en/skills:
- Frontmatter: `name`, `description` (key use first; the listing is capped at 1,536 characters), `user-invocable: false` for background knowledge.
- Don't set `disable-model-invocation: true` on a skill an agent preloads: preloading would be blocked.
- Keep the body short; preloaded content costs tokens on every turn. Under 500 lines; move long reference material to supporting files.

**Keep in sync:** `docs/expert-roster.md` is the source of truth for roles and skill sharing. Change the roster first, then the files. Run `claude plugin validate .claude/agents` to catch frontmatter that doesn't parse. CI runs `python3 scripts/check-agent-frontmatter.py` on every push and fails on `model: fable` or any broken agent or skill frontmatter (D-25).
