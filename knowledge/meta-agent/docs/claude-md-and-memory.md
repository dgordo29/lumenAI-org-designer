# CLAUDE.md, rules and memory
Source: https://code.claude.com/docs/en/memory (sections "CLAUDE.md vs auto memory", "CLAUDE.md files", "Import additional files", "How CLAUDE.md files load", "Auto memory"), https://code.claude.com/docs/en/sub-agents#enable-persistent-memory
Retrieved: 2026-12-11

## CLAUDE.md vs auto memory
| | CLAUDE.md | Auto memory |
|---|---|---|
| Written by | you | Claude |
| Holds | instructions and rules | learnings, corrections, project context |
| Loaded | every session | first 200 lines / 25 KB of `MEMORY.md` |
Both are **context, not enforced configuration**. To block an action no matter what, use a `PreToolUse` hook.

## Locations (load order, broadest first)
Managed policy (`/etc/claude-code/CLAUDE.md` on Linux) → user `~/.claude/CLAUDE.md` → project `./CLAUDE.md` or `./.claude/CLAUDE.md` → local `./CLAUDE.local.md` (gitignore it). Files above the working directory load at launch; files in subdirectories load when Claude first reads/edits a file there. All found files are **concatenated**, not overridden. Block-level HTML comments are stripped before injection. Files over 4 MiB are skipped.

## Writing guidance (official)
- Concrete, verifiable instructions ("Run `npm test` before committing").
- **Under 200 lines** per CLAUDE.md; longer files reduce adherence.
- Multi-step procedures or area-specific rules → a skill or a path-scoped rule in `.claude/rules/` (with `paths:` frontmatter).
- Contradictory instructions → Claude may pick one arbitrarily; audit periodically.
- `@path/to/file` imports another file (relative to the importing file, max 4 hops). Imports don't reduce context cost. Backticks keep `@x` literal.
- Add to CLAUDE.md when Claude repeats a mistake, a review catches something it should know, or you repeat a correction.

## Who sees CLAUDE.md
- Every non-fork subagent loads all CLAUDE.md levels the main conversation loads, except built-in Explore/Plan/web-fetch and agents with `omitClaudeMd: true`.
- A `--agent` main session still loads CLAUDE.md, even with `omitClaudeMd`.
- Agent-team teammates load CLAUDE.md like a normal session.

## Auto memory
- Stored under `~/.claude/projects/<project>/memory/`; note types `user`, `feedback`, `project`, `reference`. Topic files load on demand; `MEMORY.md` is the index.
- Subagent memory (`memory:` field) is part of auto memory: if auto memory is off (`autoMemoryEnabled` / `CLAUDE_CODE_DISABLE_AUTO_MEMORY`), the field does nothing.

## What this means for LumenAI
- `CLAUDE.md` (67 lines) is under the 200-line target and reaches every expert, which is why rules that must reach all agents (D-01..D-16 pointer, no `fable`, two agent groups) belong there rather than copied into 14 agent bodies.
- Agent bodies should hold only role-specific instructions; don't duplicate CLAUDE.md text (it costs tokens twice and drifts).
- CLAUDE.md is advisory. Hard limits for the product (console allow/deny lists, quotas) are enforced in server code (D-11, D-12), and any hard limit for the build team needs a hook in `.claude/settings.json` (human-only change).
- Don't set `omitClaudeMd: true` on build-team agents: they would lose the decisions pointer.
