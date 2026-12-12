---
name: github-rest-api
description: "GitHub REST API for Agent Console commits: Git Data API atomic commits, Contents API, fine-grained PAT scope, rate limits. Use when writing or reviewing code that reads or writes the repo from a Netlify Function."
user-invocable: false
---
# GitHub REST API

- Auth: fine-grained PAT (D-14), this repo only, **Contents: Read and write** (plus automatic Metadata: Read), expiry ≤ 90 days, stored as the Netlify env var `GITHUB_TOKEN` (D-41; unrelated to the GitHub Actions built-in token of the same name). Headers: `Authorization: Bearer`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2026-03-10`.
- **Atomic multi-file commit to `main` (D-12):**
  1. `GET /repos/{o}/{r}/git/ref/heads/main` → head SHA. Reject if it differs from the proposal's base SHA (stale).
  2. `GET /git/commits/{sha}` → base tree SHA.
  3. `POST /git/trees` with `base_tree` (**without it, every unlisted file is deleted**) and entries `{path, mode: "100644", type: "blob", content}`.
  4. `POST /git/commits` with `{message, tree, parents: [head]}`.
  5. `PATCH /git/refs/heads/main` with `{sha, force: false}`. A 422 means `main` moved: re-validate and ask the user again.
- Contents API (`PUT /contents/{path}` with `sha`) is single-file only; don't use it for multi-file changes.
- Rate limits: 5,000 requests/hour; secondary limits matter more (about 80 content writes per minute). One commit per approval.
- Commit message: `console: <summary> (proposal <id>)` plus the approving session and the agent name.
