# meta-agent knowledge folder

Reference notes from the official Claude Code docs (code.claude.com/docs, retrieved 2026-12-11) and checked examples for building and reviewing `.claude/agents/*.md` and `.claude/skills/*/SKILL.md`.

## docs/
- `docs/subagent-file-format.md`: every subagent frontmatter field with its exact allowed values, scopes and priority, and the cases where Claude Code skips a file.
- `docs/subagent-tools-models-context.md`: how the model is chosen, effort, tool inheritance and the background tool set, permission modes, skills preload, `memory:` scopes, startup context.
- `docs/skills-format.md`: SKILL.md locations, every frontmatter field, `user-invocable` vs `disable-model-invocation`, the 1,536-char description cap, supporting files and progressive disclosure.
- `docs/settings-and-permissions.md`: settings scopes and precedence, list merging, permission tiers, `Agent(name)` deny rules.
- `docs/claude-md-and-memory.md`: CLAUDE.md locations, load order, size guidance, imports, auto memory and subagent memory.
- `docs/plugin-validate.md`: `claude plugin validate`: what a directory run checks, verdicts and exit codes, plugin manifest rules, plugin-agent field limits.

## examples/
- `examples/01-new-role-plugin/agents/sample-report-curator.md`: **example 1**, a correct subagent file for a hypothetical new role (not in the roster).
- `examples/01-new-role-plugin/skills/sample-report-regeneration/SKILL.md` (+ `reference.md`): **example 2**, a correct preloadable skill with a supporting file.
- `examples/01-new-role-plugin/.claude-plugin/plugin.json`: wrapper so `claude plugin validate` checks the two files above while Claude Code never loads them into this repo's sessions (a `.claude/` folder under `knowledge/` could load as a nested skill dir).
- `examples/03-new-agent-review-checklist.md`: **example 3**, the review checklist for new or changed agents and skills.
- `examples/03-check-frontmatter.py`: the scriptable part of the checklist (what `claude plugin validate` misses, plus repo rules).

## How examples were verified (2026-12-11, Claude Code 2.1.346, PyYAML 6.0.3)

1. **Plugin layout**: `claude plugin validate knowledge/meta-agent/examples/01-new-role-plugin --strict` →
   ```
   Validating plugin manifest: .../01-new-role-plugin/.claude-plugin/plugin.json
   Provides:
     > skills: lumenai-example-role:sample-report-regeneration
     > agents: lumenai-example-role:sample-report-curator
   ...
   √ Validation passed            (exit 0, also without --strict)
   ```
   The same run printed informational "plugin directory" (marketplace catalog) checks: README too short, LICENSE missing, no icon. They don't change the verdict and don't apply: this example isn't submitted anywhere.
2. **`.claude` layout** (how the files would sit in the repo): copied the agent to a scratch `repo/.claude/agents/` and the skill folder to `repo/.claude/skills/`, then `claude plugin validate repo/.claude --strict` → `√ Validation passed`, exit 0.
3. **YAML parse**: `python3 -c 'import yaml ...'` on the agent frontmatter →
   `{'name': 'sample-report-curator', 'description': 'Regenerates and checks the public sample report (site/sample/report.json) ...', 'tools': 'Read, Write, Edit, Glob, Grep, Bash', 'model': 'sonnet', 'effort': 'medium', 'color': 'green', 'skills': ['sample-report-regeneration', 'unit-economics', 'ux-writing']}`;
   on the skill → `{'name': 'sample-report-regeneration', 'description': 'Rebuild and check site/sample/report.json ...', 'user-invocable': False}`.
   `plugin.json` parses with `json.load`.
4. **Checker script** `03-check-frontmatter.py`:
   - example files in the scratch `.claude` layout (real repo skills copied beside the new one) → `2 passed, 0 failed`, exit 0;
   - the real repo (`.claude/agents/*.md .claude/skills/*/SKILL.md`) → `48 passed, 0 failed`, exit 0;
   - four deliberately broken agents → `0 passed, 4 failed`, exit 1 (bad YAML; frontmatter on line 2; no `name`; `model: fable` + `color: magenta`).
5. **What `claude plugin validate` catches** (same four broken files, `.claude` layout): only the bad-YAML file fails (`YAML frontmatter failed to parse ... this agent does not load at all`), exit 1. It reported **nothing** for frontmatter on line 2, the missing `name`, `model: fable` or `color: magenta`. That is why the checklist runs both tools.
6. Repo baseline: `claude plugin validate .claude/agents` and `claude plugin validate .claude` (repo root) → `√ Validation passed`, exit 0.

## Notes for the owner / orchestrator
- The official docs list `fable` as a valid `model` value and `--model` alias. D-10 forbids it; nothing in Claude Code or `plugin validate` enforces D-10, so the checklist and the script do. Since D-25 the repo's version of the script (`scripts/check-agent-frontmatter.py`) runs in CI (`.github/workflows/ci.yml`) on every push and fails on `model: fable` or any other broken agent or skill frontmatter; `examples/03-check-frontmatter.py` is the reference for it.
- `.claude/skills/agent-authoring/SKILL.md` matches the official docs on every point checked (required fields, aliases, 32-skill preload, 1,536-char cap, `disable-model-invocation` blocking preload, 500-line guidance).
