# Example 3: review checklist for a new or changed build-team agent or skill

What this shows: the short list meta-agent runs before committing any change under `.claude/agents/` or `.claude/skills/`. Why it's good: each item is checkable, cites where the rule comes from (official docs or a decision), and the first block is automated by two commands, so a human reviews only what a script can't judge.

## A. Run these (automated)
- [ ] `claude plugin validate .claude` → `√ Validation passed` (catches YAML that doesn't parse; covers `agents/` and `skills/`).
- [ ] `python3 -I knowledge/meta-agent/examples/03-check-frontmatter.py --skills-dir .claude/skills .claude/agents/*.md .claude/skills/*/SKILL.md` → `N passed, 0 failed`. It checks what validate misses (below).
- [ ] CI is green: `.github/workflows/ci.yml` runs `python3 scripts/check-agent-frontmatter.py` on every push (D-25), so a broken frontmatter or `model: fable` fails the build even if this checklist is skipped.

## B. Agent file (`.claude/agents/<name>.md`)
- [ ] Frontmatter starts on **line 1**; otherwise Claude Code treats the file as documentation. *(sub-agents docs)*
- [ ] `name` and `description` present; `name` equals the filename stem, no `:`, ≤ 256 chars. *(docs + repo convention)*
- [ ] `description` says **when to delegate** in one or two sentences ("Use when ..."). Combined descriptions stay well under the 15,000-token warning.
- [ ] `model` is `opus`, `sonnet`, `haiku` or `inherit`. **Never `fable`**, even though Claude Code accepts it. *(D-10)*
- [ ] `color` is one of red, blue, green, yellow, purple, orange, pink, cyan; `effort` (if set) is low/medium/high/xhigh/max. Bad values are ignored silently.
- [ ] Field names spelled exactly (`disallowedTools`, `maxTurns`, camelCase). Unknown fields are ignored silently.
- [ ] `tools` is the smallest set that does the job; **no `Agent`** unless it's the orchestrator; no `SendMessage` (keeps handoffs with the orchestrator).
- [ ] Every `skills:` entry exists as `.claude/skills/<name>/SKILL.md`; only the skills the role needs (each is preloaded in full).
- [ ] Body has `## Personality`, Role (what it owns), How you work, the shared rules block and the **Handoff format** (Done / Checks / Needs / Open questions).
- [ ] No runtime crew role in `.claude/agents/`, no build role in `crew/`. *(CLAUDE.md)*
- [ ] No `memory:` or `isolation:` without a stated reason (memory adds Read/Write/Edit; worktrees branch from `origin`'s default branch).

## C. Skill (`.claude/skills/<name>/SKILL.md`)
- [ ] Frontmatter on line 1; `name` equals the folder name.
- [ ] `description` leads with the use case, ≤ 1,536 chars with `when_to_use`, no `<` or `>`.
- [ ] `user-invocable: false` for background knowledge; **no `disable-model-invocation: true`** on any skill an agent preloads.
- [ ] Body short (well under 500 lines); long reference moved to a linked supporting file.
- [ ] Used by at least one agent's `skills:` list. *(meta-agent rule)*

## D. Repo consistency
- [ ] `docs/expert-roster.md` changed **first** (role, skills matrix, review pairs), then the files, all in one commit.
- [ ] The agent's `knowledge/<name>/` folder exists or is requested from the orchestrator.
- [ ] Decisions D-01..D-29 respected; anything that would change one goes to the owner as a question.
- [ ] Commit message says what changed and what evidence prompted it (one change at a time).

Verified: section A commands run on 2026-12-11 against the repo (`claude plugin validate .claude` → `√ Validation passed`, exit 0; the script → `48 passed, 0 failed`, exit 0) and against the examples and four deliberately broken agent files; full output in `knowledge/meta-agent/README.md`. Sections B–D are manual; each rule was checked against the official pages cited in `docs/`.
