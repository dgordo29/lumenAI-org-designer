# Settings scopes, precedence and permission rules
Source: https://code.claude.com/docs/en/settings (sections "Settings files and who they affect", "Settings precedence", "Lists merge instead of overriding"), https://code.claude.com/docs/en/permissions (sections "Permission system", "Agent (subagents)"), https://code.claude.com/docs/en/sub-agents#disable-specific-subagents
Retrieved: 2026-12-11

## Settings files
| Scope | File | Affects |
|---|---|---|
| User | `~/.claude/settings.json` | You, every project on this machine |
| Shared project | `.claude/settings.json` | Everyone in the repo (commit it) |
| Project local | `.claude/settings.local.json` | You, this project; kept out of git when Claude Code creates it |
| Managed | `managed-settings.json`, MDM, server-managed | Everyone the org deploys it to |

## Precedence (highest first)
1. Managed settings (nothing overrides a managed key).
2. Command line `--settings <file-or-json>` (one session).
3. Project local.
4. Shared project.
5. User.
Environment variables are not a level; each variable/key pair has its own rule. An `env` block inside a settings file follows the levels above.
**Lists merge**: `permissions.allow`/`deny` from several files combine (exceptions: `fallbackModel`, `modelPicker`, `availableModels`, `modelSettings`).

## Permission tiers (Manual mode)
| Tool type | Asks? | "Don't ask again" |
|---|---|---|
| Read-only (Read, Grep) | no, inside working dirs | n/a |
| Bash | yes, except built-in read-only commands | permanent per repo + command |
| File edits | yes | until session end |
| WebFetch | yes, except preapproved doc domains | permanent per repo + domain |
| WebSearch | yes | permanent per repo |
Permanent approvals are written to `.claude/settings.local.json` at the git root (resolved through worktrees to the main checkout).

## Rules for subagents
- Deny a subagent: `{"permissions": {"deny": ["Agent(Explore)", "Agent(my-custom-agent)"]}}` or `claude --disallowedTools "Agent(Explore)"`. Works for built-in and custom agents. `"Agent(fork)"` stops forks.
- Bash deny rules such as `Bash(git push *)` apply to the main thread **and** subagents; a `disallowedTools` entry with a specifier instead removes the whole tool from that agent.
- Plugin agents ignore `permissionMode`; use settings rules instead (they apply to the whole session).

## Useful keys seen in the docs
`agent` (default main-thread agent), `env` (e.g. `CLAUDE_CODE_FORK_SUBAGENT`, `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`), `worktree.baseRef` (`fresh`/`head`), `hooks`, `permissions.allow/deny`, `cleanupPeriodDays`, `skillListingBudgetFraction`, `skillListingMaxDescChars`, `skillOverrides`.

## What this means for LumenAI
- `.claude/settings*` is on the Agent Console's **hard deny-list** (D-12): permissions, hooks and env for the build team can only change through a normal human commit, never from the console. meta-agent edits `.claude/agents/**` and `.claude/skills/**` only.
- Personal approvals land in `.claude/settings.local.json`; never commit that file.
- To stop a built-in agent from doing product work, the owner can add `Agent(general-purpose)` to `permissions.deny` in `.claude/settings.json` — a proposal for the owner, not something meta-agent commits from the console.
