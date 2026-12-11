# Claude streaming: SSE events, accumulation, errors
Source: https://platform.claude.com/docs/en/build-with-claude/streaming, https://platform.claude.com/docs/en/api/errors
Retrieved: 2026-12-11

## Turning it on
- Set `"stream": true` on `POST /v1/messages` (or call `client.messages.stream()` in the TS SDK). The response is server-sent events: each event has an SSE `event:` name and a JSON `data:` line whose `type` matches the name.

## Event order (every stream)
1. `message_start`: a `Message` with empty `content` and `stop_reason: null`; carries initial `usage`.
2. For each content block: `content_block_start` (with `index` and an empty block), any number of `content_block_delta`, then `content_block_stop`. `index` = position in the final `content` array.
   Some blocks arrive whole with no deltas: `redacted_thinking`, server tool results (e.g. `web_search_tool_result`), and `fallback` blocks.
3. One or more `message_delta`: top-level changes, mainly `delta.stop_reason`, `delta.stop_sequence` and cumulative `usage.output_tokens`.
4. `message_stop`.
- `ping` events can appear anywhere. **New event types may be added**: ignore unknown ones instead of failing.

## Delta types
| `delta.type` | Updates | How to accumulate |
|---|---|---|
| `text_delta` | `text` block | `text += delta.text` |
| `input_json_delta` | `tool_use.input` | `json += delta.partial_json`; `JSON.parse` once at `content_block_stop` (the final `input` is always an object; the first delta may be `""`) |
| `thinking_delta` | `thinking` block | append `delta.thinking` |
| `signature_delta` | `thinking` block | set `signature`; arrives just before `content_block_stop` |

- The API buffers each `input` key/value until complete, then emits it as several `input_json_delta` chunks, so there can be pauses during tool calls.
- `content_block_start` for `tool_use` already carries `id`, `name` and `input: {}`.

## Documented tool-use stream (abridged)
```
event: content_block_start
data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_01T1x1fJ34qAmk2tNTrN7Up6","name":"get_weather","input":{}}}
event: content_block_delta
data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\"location\":"}}
...
event: message_delta
data: {"type":"message_delta","delta":{"stop_reason":"tool_use","stop_sequence":null},"usage":{"output_tokens":89}}
```
(Full sequence is the fixture in `examples/03-sse-parser.test.mjs`. Note the docs' example request uses `claude-opus-5` with `tool_choice: {"type":"any"}`, which would return 400 on Opus 5.5 / Sonnet 5.5.)

## Errors in the middle of a stream
- An error can arrive **after** the HTTP 200 as an SSE event:
  `event: error` / `data: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}` (would be HTTP 529 non-streaming).
- With the SDK, your code doesn't see the event: the stream ends and an error is thrown. The SDK **does not retry** an error inside a stream.
- Recovery for Claude 4.6+: keep the partial text, then send a new request with a **user** message containing the partial response and "continue from where you left off" (no assistant prefill). `tool_use` and `thinking` blocks can't be partially recovered; resume only from text.

## SDK helpers (TypeScript)
- `client.messages.stream({...})` exposes events (`stream.on("text", ...)`) and accumulation (`await stream.finalMessage()` returns the same `Message` as `create()`).
- `client.messages.create({..., stream: true})` returns a lighter async iterable of raw events with no accumulation.
- Cancel with `break` or `stream.controller.abort()` / `stream.abort()`.

## What this means for LumenAI
- `console-chat` (doc 05 §3.4) streams text deltas to the browser and only acts on `propose_change` after `content_block_stop` (or `finalMessage()`), when the input JSON is complete. Never validate or store a half-parsed proposal.
- If the stream ends with `max_tokens` or an `error` event, any open `tool_use` block is discarded; the UI shows "truncated, ask to continue".
- Re-emit to the browser in the app's own small SSE format (`{type:"text"}`, `{type:"proposal"}`, `{type:"error"}`); never forward Anthropic error bodies to the client.
- The Netlify 60 s ceiling (D-09, doc 05 §6) applies to the whole streamed turn: abort the Claude stream around 50 s and send `{type:"truncated"}`.
