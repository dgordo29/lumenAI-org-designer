# GitHub repository contents API: get and create-or-update a file
Source: https://docs.github.com/en/rest/repos/contents (API version 2026-03-10), https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens
Retrieved: 2026-12-11

## Get repository content
`GET /repos/{owner}/{repo}/contents/{path}?ref={branch|tag|sha}` (default `ref` = default branch)
- Fine-grained permission: **Contents: read** (none needed for public repos).
- Status codes: 200, 302, 304, 403, 404.
- File response fields: `type: "file"`, `encoding: "base64"`, `size`, `name`, `path`, `content`, `sha` (the **blob SHA**), `download_url`, URLs.
- `content` is base64 **with line breaks** (the real response for this repo's `CLAUDE.md` wraps every 60 chars). Decoders that ignore whitespace (Node `Buffer.from(s, "base64")`) are fine; strict decoders need `\n` removed first.
- The `sha` equals `git hash-object <file>` (sha1 of `blob <bytes>\0<content>`), so it can be checked locally.
- A directory returns an array; symlinks and submodules return special shapes. Reject anything that isn't `type: "file"`.
- Media types: `application/vnd.github.raw+json` returns raw bytes; `application/vnd.github.object+json` returns a consistent object (directory → `entries`).
- **Size limits:** ≤ 1 MB: everything works. 1–100 MB: only `raw` or `object` media types; with `object`, `content` is `""` and `encoding` is `"none"`. > 100 MB: not supported.

## Create or update file contents
`PUT /repos/{owner}/{repo}/contents/{path}`

| Body field | Rule |
|---|---|
| `message` | required commit message |
| `content` | required, **Base64** of the new file |
| `sha` | **required when updating**: the blob SHA of the file being replaced. Omit to create |
| `branch` | default: the default branch |
| `committer`, `author` | optional objects; if given, both `name` and `email` are required or you get **422** |

- Status codes: **200** (updated), **201** (created), 404, **409** (conflict), **422** (validation failed or endpoint spammed).
- Fine-grained permission: **Contents: write**; editing `.github/workflows/*` needs **Contents: write + Workflows: write**. Classic PATs need `repo` (+ `workflow`).
- **Serial only:** running this endpoint and "Delete a file" in parallel makes the requests conflict; GitHub says use them serially.
- Each PUT is **one commit for one file**.

## Delete a file
`DELETE /repos/{owner}/{repo}/contents/{path}` with `message` and required `sha`; same permission and serial-only rule.

## Conflict handling (practical)
- A stale or missing `sha` on update is rejected (409/422 class of errors), which is the endpoint's optimistic-concurrency check: re-GET, rebase the change, and ask the human again; never retry blindly with the new SHA.

## What this means for LumenAI
- The console's **Approve** path does **not** use this endpoint for multi-file proposals: N files would be N commits and N Netlify production builds, with a broken in-between state if one fails (doc 05 §4.2). Use the Git Data API (see github-git-data-api note).
- GET contents is the right tool for (a) rendering the diff against current `main` and (b) the freshness check: compare each touched file's current blob `sha` with the `baseBlobShas` stored with the proposal (doc 05 §4.1).
- Cap reads at the policy size (≤ 200 KB per file), far below the 1 MB limit, so the default JSON media type always works.
- The token needs only Contents: read/write (D-14). Not granting Workflows means even a policy bug can't write `.github/workflows/**`.
- A real GET against this repo is in `examples/01-contents-single-file.mjs`; the PUT is shown but not run (it would commit to `main`).
