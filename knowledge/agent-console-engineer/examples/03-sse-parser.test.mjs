// 03-sse-parser.test.mjs
//
// Tests 03-sse-parser.mjs against the documented example streams (03-sse-fixtures.mjs,
// copied verbatim from https://platform.claude.com/docs/en/build-with-claude/streaming).
// Only the refusal case is constructed: its message_delta follows the stop_reason /
// stop_details shape in the Messages API reference, because the streaming page has no
// recorded refusal stream.
// Run: node --test 03-sse-parser.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseClaudeStream, toolUses, StreamError, SSEDecoder, MessageAccumulator } from "./03-sse-parser.mjs";
import { BASIC_TEXT_STREAM, TOOL_USE_STREAM, THINKING_STREAM, ERROR_EVENT } from "./03-sse-fixtures.mjs";

test("basic text stream: text, stop_reason and merged usage", () => {
  const { message, complete } = parseClaudeStream([BASIC_TEXT_STREAM]);
  assert.equal(complete, true);
  assert.equal(message.model, "claude-opus-5-5");
  assert.deepEqual(message.content, [{ type: "text", text: "Hello!" }]);
  assert.equal(message.stop_reason, "end_turn");
  assert.equal(message.stop_sequence, null);
  assert.deepEqual(message.usage, { input_tokens: 25, output_tokens: 15 }); // message_delta usage overrides output_tokens
});

test("tool-use stream: text block, then tool_use input parsed at content_block_stop", () => {
  const { message, complete } = parseClaudeStream([TOOL_USE_STREAM]);
  assert.equal(complete, true);
  assert.equal(message.content[0].text, "Okay, let's check the weather for San Francisco, CA:");
  const [call] = toolUses(message, "get_weather");
  assert.equal(call.id, "toolu_01T1x1fJ34qAmk2tNTrN7Up6");
  assert.deepEqual(call.input, { location: "San Francisco, CA" });
  assert.equal(message.stop_reason, "tool_use");
  assert.equal(message.usage.output_tokens, 89);
});

test("same result for every possible split point of the tool-use stream", () => {
  const expected = parseClaudeStream([TOOL_USE_STREAM]);
  for (let i = 1; i < TOOL_USE_STREAM.length; i++) {
    const got = parseClaudeStream([TOOL_USE_STREAM.slice(0, i), TOOL_USE_STREAM.slice(i)]);
    assert.deepEqual(got, expected, `split at ${i}`);
  }
});

test("thinking stream as bytes, split inside multi-byte UTF-8 characters", () => {
  const bytes = new TextEncoder().encode(THINKING_STREAM);
  const expected = parseClaudeStream([bytes]);
  const think = expected.message.content[0];
  assert.equal(think.type, "thinking");
  assert.match(think.thinking, /1071 = 2 × 462 \+ 147/);
  assert.match(think.thinking, /GCD\(1071, 462\) = 21\.$/);
  assert.match(think.signature, /^EqQBCgIYAhIM/);
  assert.equal(expected.message.content[1].text, "The greatest common divisor of 1071 and 462 is **21**.");
  for (let i = 1; i < bytes.length; i += 7) {
    assert.deepEqual(parseClaudeStream([bytes.slice(0, i), bytes.slice(i)]), expected, `byte split at ${i}`);
  }
});

test("CRLF line endings, including a chunk boundary between \\r and \\n", () => {
  const crlf = BASIC_TEXT_STREAM.replace(/\n/g, "\r\n");
  const expected = parseClaudeStream([BASIC_TEXT_STREAM]);
  const cut = crlf.indexOf("\r\n") + 1; // ends with a lone \r
  assert.deepEqual(parseClaudeStream([crlf.slice(0, cut), crlf.slice(cut)]), expected);
  // Bare \r line endings, ending in \r, are valid SSE too.
  assert.deepEqual(parseClaudeStream([BASIC_TEXT_STREAM.replace(/\n/g, "\r")]), expected);
});

test("mid-stream error event (after HTTP 200) throws StreamError with the error type", () => {
  const firstTwoEvents = BASIC_TEXT_STREAM.split("\n\n").slice(0, 2).join("\n\n") + "\n\n";
  assert.throws(() => parseClaudeStream([firstTwoEvents, ERROR_EVENT]), (e) => e instanceof StreamError && e.type === "overloaded_error");
});

test("truncated stream: incomplete, and a half-streamed tool call is never returned", () => {
  const cut = TOOL_USE_STREAM.indexOf('"partial_json":" CA\\"}"'); // before the last JSON chunk
  const { message, complete } = parseClaudeStream([TOOL_USE_STREAM.slice(0, cut)]);
  assert.equal(complete, false);
  assert.equal(toolUses(message).length, 0);
  assert.equal(message.content[1].input, undefined);
});

test("ping, comments and unknown event types are ignored", () => {
  const extra = ": keep-alive comment\n\nevent: future_event\ndata: {\"type\": \"future_event\", \"x\": 1}\n\n";
  const withExtras = BASIC_TEXT_STREAM.replace("event: ping", extra + "event: ping");
  assert.deepEqual(parseClaudeStream([withExtras]), parseClaudeStream([BASIC_TEXT_STREAM]));
});

test("refusal (constructed from the API reference shape) surfaces stop_reason and stop_details", () => {
  const dec = new SSEDecoder();
  const acc = new MessageAccumulator();
  const start = BASIC_TEXT_STREAM.split("\n\n")[0] + "\n\n";
  const refusal = 'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"refusal","stop_sequence":null,"stop_details":{"type":"refusal","category":"general_harms","explanation":null}},"usage":{"output_tokens":3}}\n\nevent: message_stop\ndata: {"type":"message_stop"}\n\n';
  for (const rec of [...dec.push(start + refusal), ...dec.end()]) acc.apply(rec);
  const { message, complete } = acc.result();
  assert.equal(complete, true);
  assert.equal(message.stop_reason, "refusal");
  assert.equal(message.stop_details.category, "general_harms");
  assert.equal(toolUses(message).length, 0);
});
