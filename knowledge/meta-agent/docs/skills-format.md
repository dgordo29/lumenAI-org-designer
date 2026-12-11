# Skills: SKILL.md format, invocation control and progressive disclosure
Source: https://code.claude.com/docs/en/skills (sections "Choose where skills load", "Configure skills", "Frontmatter reference", "Add supporting files", "Control who invokes a skill", "Skill content lifecycle", "Run skills in a subagent", "Skill descriptions are cut short"), https://code.claude.com/docs/en/sub-agents#preload-skills-into-subagents
Retrieved: 2026-12-11

## Where skills live
| Location | Path |
|---|---|
| Project | `.claude/skills/<skill-name>/SKILL.md` |
| Personal | `~/.claude/skills/<skill-name>/SKILL.md` |
| Nested | `<subdir>/.claude/skills/<skill-name>/SKILL.md` (loads once Claude works on files in `<subdir>`) |
| Plugin | `<plugin>/skills/<skill-name>/SKILL.md` → `/plugin-name:skill-name` |
| Enterprise | managed settings directory |
Reserved folder names: `synced` and `anthropic-skills`. Older `.claude/commands/*.md` still work (no `name`/`paths`).

## Frontmatter (all optional; lowercase-hyphen names, except `when_to_use`)
Opening `---` must be line 1, or the whole file is content. If YAML doesn't parse, the skill **still loads with no fields set**. Unknown fields are ignored silently. Booleans accept `true/false/yes/no/on/off/1/0`.

| Field | Meaning |
|---|---|
| `name` | Command name in the `/` menu; defaults to the directory name |
| `description` | **Recommended.** What it does and when to use it. Combined `description` + `when_to_use` is **truncated at 1,536 characters** in the listing (configurable with `skillListingMaxDescChars`). Put the key use first. `<`/`>` display as `&lt;`/`&gt;` |
| `when_to_use` | Extra trigger text, appended to description, counts toward the cap |
| `argument-hint` | Autocomplete hint, e.g. `[issue-number]` |
| `arguments` | Named positional args for `$name` substitution |
| `disable-model-invocation` | `true` → Claude can't load it on its own; also **can't be preloaded into subagents**. Default `false` |
| `user-invocable` | `false` → hidden from `/` menu, only Claude invokes. For background knowledge. Default `true` |
| `allowed-tools` | Tools usable without a prompt while the skill is active (space/comma string or list) |
| `disallowed-tools` | Tools removed while active |
| `model` | Model for the turn when run with `/name` (or the fork's model with `context: fork`) |
| `effort` | `low`, `medium`, `high`, `xhigh`, `max` |
| `context` | `fork` → run in a subagent |
| `agent` | Subagent type for `context: fork` |
| `background` | With `context: fork`; `false` waits for the result. Default `true` |
| `hooks` | Hooks while the skill is active |
| `paths` | Globs that activate the skill |
| `shell` | `bash` or `powershell` for `` !`cmd` `` injection |
| `metadata`, `license`, `compatibility` | Accepted, not acted on (Agent Skills spec fields) |
Outside Claude Code (claude.ai upload, Skills API) only `name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools` are allowed; others are a hard error.

## Who invokes it
| Frontmatter | User can | Claude can | In context |
|---|---|---|---|
| (default) | yes | yes | description always; full skill when invoked |
| `disable-model-invocation: true` | yes | not on its own | description not in context |
| `user-invocable: false` | no | yes | description always; full skill when invoked |

## Progressive disclosure and supporting files
- Normal sessions: only the **description** sits in context; the full `SKILL.md` loads when invoked, then **stays in context** for the rest of the session (re-attached after compaction, first 5,000 tokens each, 25,000 total).
- Subagents with `skills:` get the **full content at startup** instead.
- Keep `SKILL.md` **under 500 lines**; move detail into sibling files (`reference.md`, `examples.md`, `scripts/`) and link them from `SKILL.md` so Claude knows when to read them. Scripts are executed, not loaded. `${CLAUDE_SKILL_DIR}` points at the skill's folder.
- "Keep the body itself concise ... every line is a recurring token cost."
- If many skills overflow the listing budget (1 % of the context window), the least-used descriptions are dropped first.

## Substitutions
`$ARGUMENTS`, `$ARGUMENTS[N]`, `$N`, `$name`, `${CLAUDE_SESSION_ID}`, `${CLAUDE_EFFORT}`, `${CLAUDE_SKILL_DIR}`, `${CLAUDE_PROJECT_DIR}`, plugin-only `${CLAUDE_PLUGIN_ROOT}`, `${CLAUDE_PLUGIN_DATA}`.

## What this means for LumenAI
- All 34 repo skills are background knowledge preloaded by agents, so they use `user-invocable: false` and must **never** set `disable-model-invocation: true` (that would block preloading).
- Because preloading injects full text into every listing agent, a 300-line skill shared by 8 agents costs 8× on every turn. Move long reference material (e.g. BLS series tables) into a supporting file the skill links to.
- Descriptions: lead with the use ("Use when ..."), stay far under 1,536 chars, avoid angle brackets.
- `allowed-tools` in a repo skill grants itself tool access even in untrusted `-p` runs; don't add it to build-team skills without security-engineer review.
