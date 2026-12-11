# Parallel work with git worktrees
Source: https://code.claude.com/docs/en/worktrees, https://code.claude.com/docs/en/common-workflows (sections "Run parallel sessions with worktrees", "Delegate research to subagents", "Plan before editing")
Retrieved: 2026-12-11

## Parallel sessions
- `claude --worktree <name>` (or `-w`) creates `.claude/worktrees/<name>/` on a new branch `worktree-<name>` and starts Claude there. A second terminal with another name gives a second isolated session. No name → a generated one.
- Needs a git repo with at least one commit; interactive runs need workspace trust (`-p` skips it).
- Tip from the docs: add `.claude/worktrees/` to `.gitignore`.

## Isolating subagents
- Add `isolation: worktree` to an agent's frontmatter, or ask Claude to "use worktrees for your agents".
- The worktree branches from the **default branch on the remote** (`worktree.baseRef: "fresh"`, default), **not** the parent session's `HEAD`. Set `"worktree": {"baseRef": "head"}` in settings to branch from current local work (needed when the subagent must see unpushed changes). A branch name is not accepted.
- When the subagent finishes: clean status and no new commits → Claude Code may remove the worktree right away; changes, untracked files or commits → it stays until the periodic sweep (`cleanupPeriodDays`). Claude Code locks the worktree during the agent's first run.
- A subagent in a worktree takes its CLAUDE.md/instruction files from the **main conversation**, not the worktree branch.
- In an agent team, a named spawn with `isolation` only in frontmatter still runs in the main working directory.

## What isolation enforces
While a session (or subagent) is isolated, Claude Code blocks: `Edit`/`Write`/`NotebookEdit` to paths in the main checkout; Bash/PowerShell/Monitor commands whose working directory resolves to the main checkout; and git redirects visible in the command text (`git -C`, `--git-dir`, `GIT_DIR`, `cd` into main). It does **not** catch writes via `cp`/redirects or git inside scripts.

## What worktrees share with the main checkout
- the `.git` directory (commits from a worktree land in the same repo);
- project-scope plugins;
- "don't ask again" Bash approvals (saved to the main checkout's `.claude/settings.local.json`);
- untracked `.claude/skills`, `.claude/agents`, `.claude/commands` when the worktree has none of its own.

## Related workflow tips
- Delegate exploration to a subagent so only findings return ("use a subagent to investigate how our auth system handles token refresh").
- `claude --permission-mode plan` (or Shift+Tab) to review a plan before edits.

## What this means for LumenAI
- Default practice: give parallel experts **disjoint files** (e.g. Wren writes `docs/` flow specs while bls-data-engineer writes `scripts/fetch-oews.mjs`). That needs no worktrees.
- Use worktrees only when two experts must touch overlapping files at once. Because worktrees branch from `origin`'s default branch by default, an expert in a worktree **won't see unpushed work** unless `worktree.baseRef` is `"head"`.
- Worktree branches conflict with "commit and push every change directly to `main`" (CLAUDE.md). If worktrees are used, the orchestrator must merge the branch into `main` itself after the review pair passes, then push; never leave work stranded on a `worktree-*` branch.
- The isolation checks don't stop `cp` or shell redirects, so they are not a security boundary; the console path's real controls remain the server-side allow/deny lists (D-12).
