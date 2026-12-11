# Claude Messages API: request, response, stop reasons
Source: https://platform.claude.com/docs/en/api/messages/create, https://platform.claude.com/docs/en/build-with-claude/working-with-messages, https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons
Retrieved: 2026-12-11

## Endpoint and required fields
- `POST /v1/messages`. The API reference page is labeled "API version 2026-10-21"; the `anthropic-version` header is listed as optional (the SDK sets it).
- Required body fields: `model`, `max_tokens`, `messages`.
- `max_tokens`: maximum tokens to generate; the model may stop earlier. Each model has its own maximum (128K for the 5.5 models, see models note). `0` is allowed and only pre-warms the prompt cache.
- **Thinking tokens count toward `max_tokens` and are billed as output.** Opus 5.5 thinks even when the request has no `thinking` field, so never size `max_tokens` for "just the answer".

## Roles and messages
- `messages` is an array of `{role, content}`, roles `user` and `assistant`. Content is a string or an array of blocks. Consecutive same-role turns are merged.
- The API is **stateless**: send the full history each time. To continue, append the response `content` **unchanged** as an `assistant` message (it may hold `thinking` and `tool_use` blocks that must go back as they came), then the next `user` message.
- **Prefill is not supported** on Claude 4.6 and later (all 5.x models): ending `messages` with an `assistant` turn returns 400 `invalid_request_error`. Use the system prompt or structured outputs instead.
- Mid-conversation system messages (`role: "system"` right after a user turn, never first) work on Opus 5.5, Sonnet 5.5 and Haiku 5.5. They have the same authority as top-level `system` and don't break the cached prefix.

## Other request fields used by the console
| Field | Notes |
|---|---|
| `system` | String or array of `{type:"text", text, cache_control?}`. `cache_control: {type:"ephemeral", ttl?: "5m"|"1h"}`. |
| `tools`, `tool_choice` | See tool-use note. |
| `stream` | `true` gives SSE. In the TS SDK prefer `messages.stream()`. |
| `output_config.effort` | `low`, `medium`, `high`, `xhigh`, `max`. |
| `output_config.format` | `{type:"json_schema", schema}` structured output. |
| `metadata.user_id` | Opaque ID only (uuid/hash, ≤512 chars). Docs: no name, email or phone. |

## Response shape
```json
{ "id": "msg_...", "type": "message", "role": "assistant",
  "content": [{"type": "text", "text": "Hello!"}],
  "model": "claude-opus-5-5", "stop_reason": "end_turn", "stop_sequence": null,
  "usage": {"input_tokens": 12, "output_tokens": 6} }
```
- `content` can start with a `thinking` block (empty `thinking` text unless a summary is requested). **Find blocks by `type`, never by position.**
- `usage` also carries `cache_creation_input_tokens` and `cache_read_input_tokens`; `output_tokens` is non-zero even for an empty reply.
- SDK responses expose `_request_id` (from the `request-id` header) for logs.

## stop_reason values
| Value | Meaning | Console action |
|---|---|---|
| `end_turn` | Natural finish | Use the reply |
| `max_tokens` | Hit `max_tokens` | Show "truncated"; a cut-off `tool_use` block is unusable, so never store a partial proposal |
| `stop_sequence` | A custom stop sequence fired | Not used |
| `tool_use` | Claude called a client tool | Validate `propose_change` input server-side |
| `pause_turn` | Server-tool loop hit its iteration limit (default 10) | Not expected: console uses no server tools |
| `refusal` | Classifier declined; HTTP 200, not an error | Show a clear message; read `stop_details` |
| `model_context_window_exceeded` | Response filled the context window | Treat as truncated |

- In non-streaming mode `stop_reason` is always set; in streaming it is `null` in `message_start` and set in `message_delta`.
- **Refusal:** `stop_details = {type:"refusal", category, explanation}`. Categories: `cyber`, `bio`, `frontier_llm`, `reasoning_extraction`, `general_harms`, `cryptanalysis`, or `null`. `explanation` text is not stable, so don't match on it. Retrying on another model usually works; Haiku 5.5 has no server-side fallback. For `reasoning_extraction`, change the prompt instead (don't ask for "step-by-step reasoning" in tool parameters).
- Empty `end_turn` replies (2–3 tokens) usually come from adding text right after `tool_result` blocks. Don't do that; don't resend the empty reply unchanged.

## What this means for LumenAI
- Console chat: `max_tokens` around 8,000 with `output_config.effort` from the agent's frontmatter (doc 05 §3.1). Because Opus thinking is always on, budget for thinking inside those 8,000.
- Check `stop_reason` before trusting output: only `end_turn` or `tool_use` produce a stored proposal; `refusal` and `max_tokens` produce a UI message and nothing is written to Blobs (matches D-08/D-09 guidance for the crew too).
- System prompts come from the bundled agent file, never from the client; strip any client-sent `system`/`tool_use` blocks.
- `metadata.user_id`, if used, must be a hashed session ID: no personal data.
- No `fable` model anywhere (D-10), even though the API lists `claude-fable-5-2`.
