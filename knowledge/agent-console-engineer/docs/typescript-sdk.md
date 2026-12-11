# @anthropic-ai/sdk (TypeScript) basics: client, streaming, timeouts, retries
Source: https://platform.claude.com/docs/en/api/sdks/typescript (redirects to https://platform.claude.com/docs/en/cli-sdks-libraries/sdks/typescript), https://platform.claude.com/docs/en/api/errors
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-21

## Install and requirements
- `npm install @anthropic-ai/sdk`. TypeScript ≥ 5.0. Runtimes: Node.js 20 LTS or later, Deno ≥ 1.28, Bun ≥ 1.0 (browsers also supported, but this app never calls Claude from the browser).

## Client
```ts
import Anthropic from "@anthropic-ai/sdk";
const client = new Anthropic({            // apiKey defaults to process.env.ANTHROPIC_API_KEY
  timeout: 45_000,                        // default is 10 minutes
  maxRetries: 0,                          // default is 2
});
const msg = await client.messages.create({
  model: "claude-sonnet-5-5", max_tokens: 1024,
  messages: [{ role: "user", content: "Hello, Claude" }],
});
console.log(msg._request_id);
```
- Types: `Anthropic.MessageCreateParams`, `Anthropic.Message`.
- Per-request override: second argument `{ timeout, maxRetries, signal }`.

## Streaming
- `client.messages.stream({...})`: event helpers + accumulation; `await stream.finalMessage()` gives the full `Message`.
- `client.messages.create({..., stream: true})`: raw async iterable of events, less memory, no accumulation.
- Cancel: `break` out of the loop, `stream.controller.abort()`, or pass an `AbortSignal` (`signal`). Aborting throws `APIUserAbortError`.

## Timeouts (exact docs behavior)
- Default request timeout **10 minutes**; set `timeout` (ms) on the client or per request. On timeout the SDK throws `APIConnectionTimeoutError`.
- **Timed-out requests are retried twice by default.** So `timeout: 45_000` with default retries can take ~135 s plus backoff.
- A started stream fails after **5 minutes with no data** (`streamIdleTimeout`, ms or `null`). Node's own `fetch` also has a 5-minute body limit (raise it with an undici `Agent` `bodyTimeout`).
- The SDK refuses a **non-streaming** request it expects to exceed ~10 minutes (large `max_tokens`); passing `stream: true` or an explicit `timeout` disables that check.

## Errors
- Everything thrown for failed connections or error responses is a subclass of `Anthropic.APIError`, with `status` and `headers` (e.g. `err.headers?.get("retry-after")`); both `undefined` if no response arrived.
- `AnthropicError` is the parent (e.g. the SDK refusing a long non-streaming request). `APIUserAbortError` is a deliberate abort.
- The errors page maps each HTTP status to an SDK class per language (the retrieved Python tab: `BadRequestError` 400, `AuthenticationError` 401, `RateLimitError` 429, `InternalServerError` 5xx, etc.). In TypeScript, branching on `err.status` from `APIError` is the safe, documented approach; `APIConnectionTimeoutError` is the documented timeout class.

## Retries
- Retries connection errors, timeouts, 408, 409, 429, 5xx; honors `x-should-retry` and `retry-after`, else short exponential backoff. Configure with `maxRetries`.

## Tool helpers
- `client.beta.messages.toolRunner()` with `betaZodTool` (zod) or JSON Schema runs a tool loop automatically. The console should **not** use it for `propose_change`: the server must validate and store the proposal itself, never "run" it.

## What this means for LumenAI
- D-09 says "hard SDK timeout of 45 s". With the SDK's default 2 retries, a 45 s timeout does **not** bound the call to 45 s and can blow through Netlify's 60 s limit. Set `maxRetries: 0` (or 1 with a shorter timeout) and also enforce an overall deadline with `AbortSignal.timeout(...)`. Resolved by D-21 (2026-12-11): the SDK client is created with `maxRetries: 0` and `timeout: 45_000`; retries are our own code's job.
- For console chat, use `messages.stream()` and abort at ~50 s (doc 05 §6) rather than relying on SDK timeouts.
- `ANTHROPIC_API_KEY` is read only inside Netlify Functions; never construct the client in front-end code (D-13: env var scopes are a paid feature, so all env vars are visible to builds and functions).
