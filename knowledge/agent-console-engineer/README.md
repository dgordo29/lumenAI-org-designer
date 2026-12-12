# Knowledge: agent-console-engineer

Reference notes and worked examples for the Agent Console: streaming chat with the Claude API, the `propose_change` tool, and atomic GitHub commits to `main` on Approve (D-12, D-14). Read `docs/decisions.md` and `docs/05-agent-console.md` first; decisions win over anything here.

## docs/ (official sources, retrieved 2026-12-11)
- [docs/messages-api.md](docs/messages-api.md): request/response shape, roles, `system`, `max_tokens`, no prefill on 5.x, every `stop_reason` incl. `refusal` + `stop_details`.
- [docs/models.md](docs/models.md): `claude-opus-5-5` / `claude-sonnet-5-5` / `claude-haiku-5-5` IDs, prices, 1M context, 128K output, thinking/effort defaults, which models reject forced `tool_choice`.
- [docs/streaming-sse.md](docs/streaming-sse.md): SSE event order, `text_delta` / `input_json_delta` / thinking deltas, mid-stream `error` events, recovery.
- [docs/tool-use.md](docs/tool-use.md): tool definitions, `tool_choice` options and the Opus/Sonnet 5.5 restriction, the `tool_result` loop, client vs server tools.
- [docs/claude-errors-and-rate-limits.md](docs/claude-errors-and-rate-limits.md): HTTP error types, SDK retry rules, RPM/ITPM/OTPM, spend caps.
- [docs/typescript-sdk.md](docs/typescript-sdk.md): `@anthropic-ai/sdk` client, `messages.stream()`, timeouts (10 min default, retried twice), `streamIdleTimeout`.
- [docs/github-contents-api.md](docs/github-contents-api.md): get / create-or-update file contents, `sha` requirement, base64, 409/422, 1 MB / 100 MB limits.
- [docs/github-git-data-api.md](docs/github-git-data-api.md): ref → commit → blobs → tree (`base_tree`) → commit → `PATCH ref force:false`; commits API reads.
- [docs/github-rate-limits-and-pat.md](docs/github-rate-limits-and-pat.md): primary/secondary limits, backoff headers, fine-grained PAT permission per endpoint.

## examples/
- [examples/01-contents-single-file.mjs](examples/01-contents-single-file.mjs): real Contents API GET of `CLAUDE.md` (base64 with newlines, blob `sha` verified locally) and the PUT body for an update. PUT not sent.
- [examples/02-atomic-commit.mjs](examples/02-atomic-commit.mjs) + [examples/02-atomic-commit.test.mjs](examples/02-atomic-commit.test.mjs): shared `validateProposal()` (allow/deny list from D-12, D-22 and doc 05 §4.1, limits, text-only) and the Git Data API atomic commit, tested with a mocked fetch.
- [examples/03-sse-parser.mjs](examples/03-sse-parser.mjs) + [examples/03-sse-parser.test.mjs](examples/03-sse-parser.test.mjs) + [examples/03-sse-fixtures.mjs](examples/03-sse-fixtures.mjs): dependency-free SSE decoder and message accumulator, tested against the documented example streams.

## How examples were verified (2026-12-11, Node v22.23.5, no dependencies)
- `node examples/01-contents-single-file.mjs`: the GET ran for real through `gh api` (size 4886, sha `fa77454923facc6f1779b0250bb234c02a9c9bae`, matching `git hash-object CLAUDE.md`). **Not run:** the PUT, because it would commit to `main` (production deploy) and no write token exists here.
- `node --test examples/02-atomic-commit.test.mjs` → 13 passed, 0 failed (re-run 2026-12-12 after the D-31/D-32 deny rules; earlier 12 passed on 2026-12-11 after D-22). Every GitHub response is **mocked** (shapes and SHAs from the GitHub docs examples); nothing was sent to GitHub.
- `node --test examples/03-sse-parser.test.mjs` → 9 passed, 0 failed. Fixtures are the docs' recorded streams copied verbatim by script; only the refusal case is constructed (from the Messages API reference shape). No Claude API call was made (no key available).

## Contradictions and open points found
- Forced `tool_choice` returns 400 on **both** Opus 5.5 and Sonnet 5.5 (Haiku 5.5 accepts it). Doc 05 names Opus, D-08 names Sonnet; both are correct, and the console must use `auto` + `strict` on every model.
- Resolved by D-21: D-09's "hard SDK timeout of 45 s" wasn't a hard bound with the SDK defaults (timeouts are retried twice). The SDK client is now created with `maxRetries: 0` and `timeout: 45_000`; our own code does any retrying. Keep an overall `AbortSignal` deadline for streamed console turns.
- Env var names (D-41): the PAT is `GITHUB_TOKEN`; console chat uses its own Anthropic key, `ANTHROPIC_API_KEY_CONSOLE`. Console access is Supabase sign-in + `super_admin` (D-40), not a password.
- Resolved by D-22: doc 05's deny rule `/secret|credential|token/i` blocked two allow-listed files (`.claude/skills/design-tokens/SKILL.md`, `.claude/skills/secrets-least-privilege/SKILL.md`). The word rule is gone; the deny-list now matches secret file paths and names (env files, key/cert files, token/credential files, Netlify config and `.netlify/`). Example 02 implements those rules and tests that both skill files are allowed.
- `_headers` / `_redirects` sit in the allow-listed publish dir (`site/`), so the deny rule must match the basename anywhere, not only at the repo root (example 02 does; D-22 states this explicitly).
- Haiku 5.5 pricing is listed as "from $0.10 / $0.50"; doc 05 states it as a flat price.
