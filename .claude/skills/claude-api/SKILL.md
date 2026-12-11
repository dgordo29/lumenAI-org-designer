---
name: claude-api
description: "Claude API rules for this app: models, structured outputs, streaming, effort, refusals, fallbacks, caching and token cost. Use when writing any code that calls Claude from a Netlify Function."
user-invocable: false
---
# Claude API

Calls happen **only in Netlify Functions**, with `ANTHROPIC_API_KEY` from env. Use the official SDK, `@anthropic-ai/sdk`.

- **Models.** Diagnostic crew (D-08): `claude-sonnet-5-5` ($2/$10 per MTok) by default; `claude-haiku-5-5` ($0.10/$0.50) for the Connector Architect and Unit Economist steps. Agent Console aliases: `opus` → `claude-opus-5-5` ($4/$20), `sonnet` → `claude-sonnet-5-5`, `haiku` → `claude-haiku-5-5`, `inherit` → `CONSOLE_DEFAULT_MODEL`. **`fable` is rejected (D-10).** Use exact IDs, with no date suffixes.
- **Structured output.** `output_config: { format: { type: "json_schema", schema } }`, then validate with zod. The schema sent carries no `minimum`/`maximum`/`exclusive*`/`multipleOf`/`minLength`/`maxLength`/`maxItems` or `minItems` above 1; zod enforces those bounds after parsing (D-23). **Forced `tool_choice` (`any`/`tool`) returns a 400** on Sonnet 5.5 and Opus 5.5 (Haiku 5.5 accepts it, but we never use it). Use `tool_choice: auto` with `strict: true` tools. No assistant prefill (400).
- **Thinking and effort.** Sonnet 5.5 and Opus 5.5 can't disable thinking with `{type:"disabled"}` (400). Control depth with `output_config.effort` (`low`/`medium`/`high`). Opus 5.5 defaults to `medium` and Sonnet 5.5 to `high`, so set effort explicitly. **All five crew steps run at `high` (D-20)**; Sonnet steps also use adaptive thinking and end the system prompt with "Think the problem through before you answer." Each step's effort is swept on the sample businesses before launch. Thinking tokens are billed as output.
- **Always check `stop_reason`** before reading content: `refusal` (read `stop_details`), `max_tokens` (truncated, so don't parse it), `end_turn`.
- **Fallbacks.** Sonnet/Opus can use `betas: ["server-side-fallback-2026-07-01"]` with `fallbacks: "default"`. Haiku 5.5 has no server-side refusal fallback.
- **Client (D-21).** Create the SDK client with `maxRetries: 0` and `timeout: 45_000`, so one attempt never runs past 45 s. Our step runner retries instead: each attempt is a separate `/api/diagnostic/step` call, up to 2 retries per step, on timeout, network error, 429/500/529, `max_tokens` or validation failure; never on `refusal`.
- **Streaming** for chat (`client.messages.stream(...)`, `.finalMessage()`), with the same client settings.
- **Caching.** Put the stable system prompt first and mark it with `cache_control`. Verify with `usage.cache_read_input_tokens`.
- **Cost** comes from `response.usage` × `data/pricing.json`, computed in code and added to the spend ledger for every call, retries included. Estimated cost per run: $0.11–$0.28 (D-20).
