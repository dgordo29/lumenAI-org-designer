# Validating agents and skills with `claude plugin validate`
Source: https://code.claude.com/docs/en/plugins/cli-reference (section "plugin validate"), https://code.claude.com/docs/en/plugins/manifest-reference (sections "Manifest file", "Validate the manifest", "Fields", "name"), https://code.claude.com/docs/en/plugins/components (section "Agents"), https://code.claude.com/docs/en/sub-agents#check-an-agents-directory-before-a-session
Retrieved: 2026-12-11

## Command
```bash
claude plugin validate <path> [--strict] [--json]
```
- `--strict`: warnings (unrecognized fields, missing metadata) fail the run. `--json`: one JSON object (v2.1.259+). Local CLI help (v2.1.346) also lists `--profile directory`.

## What a directory run checks
Given a directory, it picks by what it finds:
1. `.claude-plugin/marketplace.json` → marketplace (plus plugin.json if both exist, v2.1.289+);
2. else `.claude-plugin/plugin.json` → plugin manifest and its components;
3. else component files by directory name: a dir named `skills`, `agents` or `commands` → files inside; a dir named `.claude` → its `skills`, `agents`, `commands`; any other dir → those three under its `.claude`.
- Symlinks are not followed (warnings or an error if the named dir is a link).
- Not read: a `SKILL.md` at the plugin root; plugin files listed by a marketplace from other dirs.
- It does **not** flag an agent file whose YAML parses but has no `name`.

## Output and exit codes
| Exit | Verdict line | Meaning |
|---|---|---|
| 0 | `Validation passed` / `Validation passed with warnings` | loads |
| 1 | `Validation failed` (or `... (--strict treats warnings as errors)`) | error, or warning under `--strict` |
| 2 | `Unexpected error during validation: <reason>` | validator failed (nothing on stdout) |
`--json` fields: `success`, `strict`, `target`, `manifest`, `contents` (per-file `errors`/`warnings`/`notes`), `provides`, `advice`, `hosts`. "Advice" about a README install line never changes the verdict.

## Plugin manifest basics
- `.claude-plugin/plugin.json`; **`name` is the only required key** (kebab-case; no spaces, `@`, `:`). Missing `version`/`description`/`author` → warnings.
- Names starting `claude-`, `anthropic-`, or equal to `claude`, `claude-code`, etc. → error; `claude` as a whole word elsewhere → warning.
- Components sit at the plugin root (`agents/`, `skills/`, `commands/`, `hooks/`), not inside `.claude-plugin/`.
- Plugin agents support `name`, `description`, `model`, `effort`, `maxTurns`, `autoCompactWindow`, `tools`, `disallowedTools`, `skills`, `memory`, `background`, `omitClaudeMd`, `isolation` (`"worktree"` only), `color`, `experimental.cacheTtl`; they **ignore** `permissionMode`, `hooks`, `mcpServers`, `initialPrompt`. Their names are scoped: `my-plugin:agent`.

## Observed in this container (2026-12-11, Claude Code 2.1.346)
`claude plugin validate .claude/agents` (repo root) →
```
Validating components in: /home/user/lumenAI-org-designer/.claude/agents

√ Validation passed
```
See `examples/README` in this folder for runs on the example files, including a deliberately broken file.

## What this means for LumenAI
- Run `claude plugin validate .claude/agents` **and** `claude plugin validate .claude/skills` (or `claude plugin validate .claude` for both) after every agent/skill change. Validate also catches broken YAML that would make Claude Code silently skip an agent.
- Validate doesn't check repo rules: no `fable`, `name` = filename, `skills:` entries exist, `Agent` only on orchestrator, `## Personality` present. Those stay on the review checklist (`examples/03-new-agent-review-checklist.md`).
