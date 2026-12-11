# GitHub Git Database API: atomic multi-file commits (+ commits API)
Source: https://docs.github.com/en/rest/git/refs, https://docs.github.com/en/rest/git/commits, https://docs.github.com/en/rest/git/blobs, https://docs.github.com/en/rest/git/trees, https://docs.github.com/en/rest/commits/commits (all API version 2026-03-10)
Retrieved: 2026-12-11

## The six-call sequence
| # | Call | Key fields | Permission |
|---|---|---|---|
| 1 | `GET /repos/{o}/{r}/git/ref/heads/main` | → `object.sha` (head commit). 404 if the ref doesn't exist | Contents: read |
| 2 | `GET /repos/{o}/{r}/git/commits/{head}` | → `tree.sha` | Contents: read |
| 3 | `POST /repos/{o}/{r}/git/blobs` (per file, optional) | `{content, encoding: "utf-8"|"base64"}` (default `utf-8`) → `sha`; 201 | Contents: write |
| 4 | `POST /repos/{o}/{r}/git/trees` | `{base_tree, tree:[{path, mode, type, sha|content}]}` → `sha`; 201 | Contents: write |
| 5 | `POST /repos/{o}/{r}/git/commits` | `{message, tree, parents:[head]}` → `sha`; 201 | Contents: write |
| 6 | `PATCH /repos/{o}/{r}/git/refs/heads/main` | `{sha, force: false}` → 200 | Contents: write (+ Workflows: write if the commit touches workflows) |

Headers on every call: `Accept: application/vnd.github+json`, `Authorization: Bearer <token>`, `X-GitHub-Api-Version: 2026-03-10`.

## Tree rules that matter
- `mode`: `100644` file, `100755` executable, `040000` subdirectory, `160000` submodule, `120000` symlink. **The API accepts all of them**, so the server must pin `100644`.
- `type`: `blob`, `tree` or `commit`.
- Each entry uses **either** `sha` **or** `content`; both is an error. `content` makes GitHub write the blob for you (so step 3 is optional).
- `sha: null` **deletes** the path. Deleting a path that doesn't exist **returns an error**.
- **Always set `base_tree`** to the head commit's tree. Without it the new tree has only the listed entries and the commit shows every other file as deleted.
- Error codes: 403, 404, **409** conflict, **422** validation failed / spammed.

## Commit rules
- `parents` omitted or empty creates a **root commit**: always pass `[head]`.
- `author` defaults to the authenticated user and now; if `author` is given, `name` and `email` are required. `committer` defaults to `author`.
- Response includes `verification` (unsigned API commits show `verified: false, reason: "unsigned"`).

## Ref update rules
- `force` defaults to `false`: "make sure the update is a fast-forward update ... not overwriting work". If `main` moved past `head` between steps 1 and 6, the PATCH fails (409/422) instead of clobbering the other commit.
- `Delete a reference` returns 422 for the default branch.

## Size and limits
- Get a blob supports blobs up to **100 MB**; Get a tree with `recursive` returns ≤ 100,000 entries / 7 MB, else `truncated: true`.
- Each POST/PATCH costs **5 points** toward secondary rate limits and counts as content creation (see github-rate-limits-and-pat note).

## Commits API (read side, for status and audit)
- `GET /repos/{o}/{r}/commits?sha=main&path=...&since=...&per_page≤100`: list commits (Contents: read).
- `GET /repos/{o}/{r}/commits/{ref}`: one commit with file list; > 300 changed files are paginated, up to 3,000.
- `GET /repos/{o}/{r}/compare/{base}...{head}`: compare; default list is limited to 250 commits.

## What this means for LumenAI
- This is the Approve path (D-12): one atomic commit straight to `main`, one Netlify production build. Before step 1 the server re-runs the same `validateProposal()` used at proposal time (allow/deny list, ≤ 20 files, ≤ 200 KB each, ≤ 1 MB total, text only), checks `contentHash`, and compare-and-sets the Blobs status `pending → committing` (doc 05 §3.5, §4.1).
- Freshness: after step 1, re-read each touched path at `head` and compare to `baseBlobShas`; unrelated new commits on `main` are fine because the new commit is parented on the current head.
- A failure at steps 3–5 leaves only unreferenced objects, never a half-applied `main`. A failure at step 6 (non-fast-forward) marks the proposal **stale**; never retry with `force: true`.
- Pin `mode: "100644"` and `type: "blob"` for every entry; never let model input choose mode or type.
- Tested sequencing with a mocked fetch: `examples/02-atomic-commit.mjs` + `02-atomic-commit.test.mjs`.
