---
name: typescript-node
description: "TypeScript and Node conventions for this repo's functions, scripts and shared libraries. Use when writing or reviewing TS/JS code."
user-invocable: false
---
# TypeScript / Node

- Node 22, ESM, TypeScript `strict: true`. Netlify Functions v2: `export default async (req: Request, context: Context) => Response` plus `export const config`.
- Keep handlers thin: parse → authorize → call `netlify/functions/_lib` → respond (D-31). Never import from `site/`, `src/`, `docs/`, `.claude/` or `crew/` in function code. Logic lives in pure functions that are easy to unit test.
- Validate all external input with zod. Return typed errors as `{ error: { code, message } }` with correct HTTP status codes.
- No secrets in code. Read them from `process.env` (or `Netlify.env`) in functions only, never in `site/`.
- Use the official SDKs: `@anthropic-ai/sdk`, `@netlify/blobs`, `@supabase/supabase-js`. Use `fetch` for the GitHub REST API (or Octokit).
- Lint (ESLint) and type-check in CI. Small modules, named exports, no default-export utilities except function handlers.
- Logs: structured JSON, no business descriptions, emails or tokens in logs.
