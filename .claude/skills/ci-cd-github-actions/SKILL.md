---
name: ci-cd-github-actions
description: "GitHub Actions for LumenAI: PR checks, the monthly wage-snapshot refresh that opens a PR, nightly evals. Use when writing or changing workflows in .github/workflows/."
user-invocable: false
---
# CI/CD with GitHub Actions

- `ci.yml` on every push and PR: install, lint, type-check, `python3 scripts/check-agent-frontmatter.py` (D-25: frontmatter on line 1, required fields, allowed `model`/`color`, no `fable`, every `skills:` entry exists), the repo's script tests, unit tests, integration tests (mocked Claude and GitHub), build. Must pass before merge.
- `refresh-wages.yml` (D-05): cron on the 3rd of each month at 11:17 UTC, plus daily from April 8 to May 20, plus `workflow_dispatch` so the owner can run it once from Actions → *Refresh wage snapshot* → *Run workflow* (D-29). Runs `scripts/fetch-oews.mjs` (BLS v1, no key, D-03), validates, writes a diff report, and **opens a PR**. Never pushes to `main` directly.
- `evals.yml`: nightly or manual. Live Claude calls with a hard budget (about $2), using the `ANTHROPIC_API_KEY` secret. Never runs on PRs from forks.
- Scheduled workflows in public repos are disabled after 60 days without activity; the monthly PR keeps the repo active.
- Least privilege: set `permissions:` per workflow (`contents: write` and `pull-requests: write` only where the refresh job needs them). Pin actions by SHA.
- Cache npm. Fail fast; upload Playwright traces only on failure.
