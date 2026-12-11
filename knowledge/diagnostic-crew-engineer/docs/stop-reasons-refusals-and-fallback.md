# Stop reasons, refusals and fallback
Source: https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons ,
https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback ,
https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-sonnet-5-5
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-21, D-27

## stop_reason values (every successful response has one)
| Value | Meaning | What to do |
|---|---|---|
| `end_turn` | Finished naturally | Use the response |
| `max_tokens` | Hit your `max_tokens` | Raise it or continue; output may be incomplete |
| `stop_sequence` | Hit one of `stop_sequences` | Read `stop_sequence` |
| `tool_use` | Calling a tool | Run it, return the result |
| `pause_turn` | Server-tool loop hit its iteration limit (default 10) | Send content back to continue |
| `refusal` | Classifier declined | Read `stop_details`; retry on a fallback model |
| `model_context_window_exceeded` | Response filled the context window | Treat as truncated |
- `stop_details` is `null` for everything except `refusal`.
- Empty `end_turn` responses can happen (mostly after tool results); not relevant to the crew
  (no tools), but a parse of an empty text should fail cleanly.

## Refusal response shape
HTTP 200, `stop_reason: "refusal"`, `content` may be empty, and:
```json
"stop_details": { "type": "refusal", "category": "cyber", "explanation": "…" }
```
- Categories: `cyber`, `cryptanalysis`, `bio`, `frontier_llm`, `reasoning_extraction`,
  `general_harms`. `category`/`explanation` can both be `null` (normal, permanent).
- `explanation` text is not stable: display it, don't parse it.
- A refusal can arrive before any output or mid-stream; discard partial output.
- Billing: a refusal before any output is billed only for `bio`, `frontier_llm`,
  `reasoning_extraction` (as of Sept 2026). Mid-stream refusals bill input + streamed output.
- `reasoning_extraction` comes from prompts asking for the model's reasoning in the output (a
  `reasoning`/`thinking` JSON field, `<thinking>` scratchpads). No fallback fixes it: change the
  prompt. Short explanations and evidence are fine.

## Fallback options
| Option | Where | Notes |
|---|---|---|
| Server-side fallback (beta) | Claude API, Google Cloud (Anthropic managed) | `fallbacks: "default"` + beta header `server-side-fallback-2026-07-01`; or a list of up to 3 `{model}` entries |
| SDK middleware | any platform | `BetaRefusalFallbackMiddleware` with a shared `BetaFallbackState` |
| Manual retry | raw HTTP | use fallback credit to avoid paying the cache twice |
- Only a safety-classifier decline triggers fallback; 429/529/5xx are returned as-is.
- The response's top-level `model` names who served it; a `fallback` content block
  (`{type:"fallback", from, to, trigger:{type:"refusal", category}}`) marks the handoff, and
  `usage.iterations` has a `fallback_message` entry. Each attempt is billed per the rules above
  and counts against its own model's rate limits.
- Non-streaming: a mid-output decline omits the partial output; the fallback answers fresh.
- Sticky routing: later requests with the same prefix may go straight to the fallback (~1 h).
- **Claude Haiku 5.5 has no server-side fallback and no fallback credit.** Use the SDK
  middleware or a manual retry.
- **Sonnet 5.5 server-side fallback retries only `cyber` and `frontier_llm` declines, on
  Claude Sonnet 5.** It does not retry `bio`, `reasoning_extraction` or `general_harms`.

## max_tokens with structured outputs (Sonnet 5.5 guide)
- At `low`/`medium` effort with structured outputs, the model occasionally keeps thinking until
  it reaches `max_tokens`. "Treat any response whose `stop_reason` is `"max_tokens"` as failed,
  even if its text holds valid JSON, and retry." Set `max_tokens` high enough for thinking + JSON,
  but no higher than one attempt is worth.

## What this means for LumenAI
- Every crew step checks `stop_reason === "end_turn"` before parsing (the crew specs already say
  so). `refusal`, `max_tokens` and `model_context_window_exceeded` become resumable step errors;
  the run is charged once at `/start` (D-11), so a resume doesn't spend quota. D-21/D-27: the step
  runner retries `max_tokens` (up to 2 retries per step) but **never retries a `refusal`**; a run
  stopped by a refusal is not refunded.
- D-08 says Sonnet steps "may use the server-side fallbacks beta". That's accurate, but expect
  little from it: the categories a business description is most likely to trip
  (`general_harms`) are not retried on Sonnet 5.5. A `fallback` block and a different `model`
  must be handled (read only `text` blocks; log `res.model`). The fallback model is Sonnet 5, not
  a Fable/Mythos model, so D-10 holds.
- Haiku steps 3 and 5: no server-side fallback (matches the crew specs). If a client-side retry
  is added later, it must target an allowed model (Sonnet 5.5), and it costs a full extra call.
- Log `stop_details.category` (not the explanation, not the description) to spot prompt problems.
- `examples/02-crew-step-runner.mjs` implements and tests all of this with a mocked client.
