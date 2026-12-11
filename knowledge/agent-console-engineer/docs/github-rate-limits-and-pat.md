# GitHub REST rate limits and fine-grained PAT permissions
Source: https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api, https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens, https://docs.github.com/en/rest/repos/contents, https://docs.github.com/en/rest/git/refs (API version 2026-03-10)
Retrieved: 2026-12-11

## Primary rate limits
- Unauthenticated: 60 requests/hour per IP.
- Authenticated user (PAT, plus GitHub Apps / OAuth apps acting for the user): **5,000 requests/hour**, shared across all of that user's tokens and apps.
- GitHub App installation tokens: at least 5,000/hour (scales with repos/users, max 12,500; 15,000 on Enterprise Cloud).
- `GITHUB_TOKEN` in Actions: 1,000/hour per repository.

## Secondary rate limits
- ≤ 100 concurrent requests (REST + GraphQL combined).
- ≤ 900 points/minute per REST endpoint. Most `GET`/`HEAD`/`OPTIONS` = 1 point; most `POST`/`PATCH`/`PUT`/`DELETE` = **5 points**.
- ≤ 90 s CPU time per 60 s real time.
- **Content creation:** generally ≤ 80 content-generating requests/minute and ≤ 500/hour (web UI included); some endpoints lower.
- No way to query secondary-limit status; limits can change without notice.

## Headers and backoff
- `x-ratelimit-limit`, `x-ratelimit-remaining`, `x-ratelimit-used`, `x-ratelimit-reset` (UTC epoch seconds), `x-ratelimit-resource`. Values can vary between regions, so don't depend on exact counts.
- Over a limit you get **403 or 429**. Primary: wait until `x-ratelimit-reset`. Secondary: honor `retry-after` if present; else if remaining is 0 wait for reset; otherwise wait ≥ 1 minute, then exponential backoff with a retry cap. Continuing while limited can get the integration banned.
- `GET /rate_limit` doesn't count against the primary limit.

## Fine-grained PAT permissions per endpoint used by the console
| Endpoint | Permission |
|---|---|
| `GET /repos/{o}/{r}/contents/{path}` | Contents: read |
| `PUT` / `DELETE /repos/{o}/{r}/contents/{path}` | Contents: write (plus Workflows: write to touch `.github/workflows`) |
| `GET /repos/{o}/{r}/git/ref/{ref}`, `GET .../git/commits/{sha}`, `GET .../git/trees/{sha}`, `GET .../git/blobs/{sha}` | Contents: read |
| `POST .../git/blobs`, `POST .../git/trees`, `POST .../git/commits` | Contents: write |
| `PATCH .../git/refs/{ref}`, `POST .../git/refs` | Contents: write (or Contents + Workflows write) |
| `GET /repos/{o}/{r}/commits`, `GET .../commits/{ref}` | Contents: read |
- All listed endpoints work with fine-grained PATs, GitHub App user tokens and installation tokens.
- Metadata: read is the baseline permission a fine-grained token always has on selected repos (per doc 05 §4.4).

## What this means for LumenAI
- One Approve = about 2 GETs + 1 freshness GET per touched file + up to N blob POSTs + tree, commit, ref = roughly 6–45 calls. With inline tree `content` (no blob POSTs) it's ~5 + N. Far below 5,000/hour; the 80/minute content-creation limit is the only one a burst could approach, and the console's 1 admin and ≤ 20 files per proposal keep it well clear. Prefer inline `content` to cut POSTs.
- D-14 is confirmed by the docs: **Contents: read and write** on this one repo covers every endpoint above. **Do not** grant Workflows; without it the token can't change `.github/workflows/**` even if the deny-list had a bug.
- Env var name: decisions.md D-12/D-14 uses `GITHUB_TOKEN_CONSOLE`; doc 05 §4.2/§5.2 sketches still say `GITHUB_TOKEN`. Use `GITHUB_TOKEN_CONSOLE` (decisions win) and fix doc 05 when it's next touched.
- On 403/429 from GitHub during Approve, set the proposal back to `pending` (or `failed` with reason) and tell the admin to retry later; never loop.
