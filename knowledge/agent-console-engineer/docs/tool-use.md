# Claude tool use: definitions, tool_choice, the tool_result loop
Source: https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview, https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools, https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls, https://platform.claude.com/docs/en/api/errors
Retrieved: 2026-12-11

## Client tools vs server tools
- **Client tools** (your own, plus Anthropic-schema tools like `bash`, `text_editor`, memory) run in **your** code. Claude returns `stop_reason: "tool_use"` with `tool_use` blocks; you run them and send `tool_result` blocks back.
- **Server tools** (`web_search`, `web_fetch`, `code_execution`, `tool_search`, MCP connector, advisor) run on Anthropic's side; results appear in the same response. They can cause `pause_turn` and extra per-use charges.

## Defining a tool
| Field | Rule |
|---|---|
| `name` | must match `^[a-zA-Z0-9_-]{1,128}$` |
| `description` | detailed plain text: what, when (and when not), each parameter, caveats; aim for 3–4+ sentences |
| `input_schema` | JSON Schema object |
| `input_examples` | optional; each must validate against the schema (~100–200 tokens each) |
| optional | `cache_control`, `strict`, `defer_loading`, `allowed_callers` |
- Docs advice: ask for "an explanation", not "reasoning", in parameters; asking for step-by-step reasoning can trigger a `reasoning_extraction` refusal.
- Tool definitions, `tool_use` and `tool_result` blocks all count as input tokens; using tools adds a hidden system prompt (286 tokens on the 5.5 models with `auto`/`none`).

## tool_choice
| Value | Behavior |
|---|---|
| `{"type":"auto"}` | Claude decides (default when tools are given) |
| `{"type":"any"}` | must call some tool |
| `{"type":"tool","name":"..."}` | must call that tool |
| `{"type":"none"}` | no tools (default when no tools) |
- `disable_parallel_tool_use: true` (shown on `auto`) asks for at most one tool call per turn.
- **Restriction:** Claude Opus 5.5, Sonnet 5.5, Fable 5.2/5.1 and Mythos 5.2/5.1 don't support forced tool use. `any` / `tool` return 400 with the message `tool_choice: type "tool" and "any" are not supported for this model.` Use `auto` with **strict tool use** (schema-valid inputs) or structured outputs.
- Manual extended thinking (`thinking: {type:"enabled"}`) also blocks `any`/`tool`. On models that do accept forcing (e.g. Haiku 5.5), a forced call skips thinking and emits no text before the `tool_use`.

## The loop (client tools)
1. Response has `stop_reason: "tool_use"` and blocks `{type:"tool_use", id, name, input}`.
2. Next request: previous messages + the response `content` **unchanged** as `assistant`.
3. Then a `user` message with **one `tool_result` per `tool_use`**, even on failure: `{type:"tool_result", tool_use_id, content?, is_error?}`. `content` is a string or blocks (`text`, `image`, `document`, `search_result`); it may be omitted.
4. Send the same `tools` again. Repeat while `stop_reason` is `tool_use`.
- `tool_result` blocks must come **first** in that user message; text before them is a 400. Text after them is allowed but can cause empty `end_turn` replies, so avoid it.
- Errors: return `is_error: true` with a short message (e.g. "path not allowed"). Claude may retry, so cap retries in your loop. Never send `is_error` for server tools.
- Thinking blocks in an assistant turn must be sent back exactly as received, including empty ones, or you get 400.

## What this means for LumenAI
- The console offers exactly one tool, `propose_change` (doc 05 §3.3), with `strict: true` and `tool_choice: {type:"auto"}` on every model. This is required on Opus 5.5 and Sonnet 5.5 and harmless on Haiku 5.5.
- `propose_change` is a client tool whose "execution" is only server-side validation plus storing a pending proposal in Blobs. It never touches GitHub; Approve is a separate human step (D-12).
- If the console later adds read-only `read_file`, cap the loop (doc 05 suggests ≤ 6 iterations) and return `is_error: true` for denied paths instead of throwing.
- Strict schemas don't enforce length or count limits that matter here; the server enforces ≤ 20 files, ≤ 200 KB per file and the path policy (doc 05 §4.1).
- No server tools and no MCP connector: agents get no live access to outside systems (doc 05 §8, D-02).
