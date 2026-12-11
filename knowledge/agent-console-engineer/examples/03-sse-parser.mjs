// 03-sse-parser.mjs
//
// What it shows: a dependency-free parser for Claude Messages API streaming (SSE),
// in two layers:
//   1. SSEDecoder: bytes/text chunks -> {event, data} records (any chunk boundaries,
//      including splits inside a multi-byte UTF-8 character or between \r and \n).
//   2. MessageAccumulator: Claude stream events -> the final Message object, the same
//      shape client.messages.create() returns.
//
// Why it's good:
// - Follows the documented event order: message_start, content_block_start /
//   content_block_delta* / content_block_stop per block, message_delta, message_stop.
// - text_delta is appended; input_json_delta partial strings are concatenated and
//   JSON.parse'd ONCE at content_block_stop (the docs: partial JSON while streaming,
//   final tool_use.input is always an object). A tool call is only "complete" then.
// - thinking_delta / signature_delta are accumulated so thinking blocks can be sent
//   back unchanged on the next turn (required with tool use).
// - `ping` and unknown event types are ignored (the docs say new types may be added).
// - An `error` event that arrives after HTTP 200 (e.g. overloaded_error) throws a
//   StreamError carrying the error type, so the caller never mistakes a half message
//   for a finished one. A stream that ends without message_stop is flagged incomplete.
//
// In LumenAI: console-chat uses the SDK's messages.stream() in production; this
// parser documents the wire format, and the same accumulation rules apply to the
// browser side reading the console's own SSE. Use it to test proposal handling:
// only act on a propose_change block after its content_block_stop.
//
// Run the tests: node --test 03-sse-parser.test.mjs
// Docs: https://platform.claude.com/docs/en/build-with-claude/streaming

export class StreamError extends Error {
  constructor(type, message) { super(`${type}: ${message}`); this.type = type; }
}

/** Incremental SSE decoder (WHATWG event-stream rules, minus `id`/`retry`, which Claude doesn't use). */
export class SSEDecoder {
  #text = new TextDecoder("utf-8");
  #buf = "";
  #event = "";
  #data = [];

  /** Feed a string or Uint8Array chunk; returns the records completed by it. */
  push(chunk) {
    this.#buf += typeof chunk === "string" ? chunk : this.#text.decode(chunk, { stream: true });
    const out = [];
    let m;
    // A line ends at \n, \r\n or \r. Keep a trailing lone \r: it may be half of \r\n.
    const lineRe = /\r\n|\n|\r(?!$)/g;
    let start = 0;
    while ((m = lineRe.exec(this.#buf)) !== null) {
      this.#line(this.#buf.slice(start, m.index), out);
      start = lineRe.lastIndex;
    }
    this.#buf = this.#buf.slice(start);
    return out;
  }

  /** Call when the body ends. Flushes a final event that had no trailing blank line. */
  end() {
    const out = [];
    const rest = this.#buf + this.#text.decode();
    this.#buf = "";
    // A trailing \r was held back in case \n followed; at the end it is a line ending.
    if (rest.endsWith("\r")) this.#line(rest.slice(0, -1), out);
    // Any other unterminated text is a line cut off mid-way (truncated body): drop it.
    // Lenient: the docs' printed examples omit the final blank line, so dispatch an
    // event whose data lines were all complete.
    if (this.#data.length) this.#line("", out);
    return out;
  }

  #line(line, out) {
    if (line === "") {
      if (this.#data.length) out.push({ event: this.#event || "message", data: this.#data.join("\n") });
      this.#event = "";
      this.#data = [];
      return;
    }
    if (line.startsWith(":")) return; // comment
    const i = line.indexOf(":");
    const field = i === -1 ? line : line.slice(0, i);
    let value = i === -1 ? "" : line.slice(i + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") this.#event = value;
    else if (field === "data") this.#data.push(value);
  }
}

/** Builds the final Message from Claude stream events. */
export class MessageAccumulator {
  message = null;
  done = false;
  #partialJson = new Map(); // index -> accumulated partial_json string

  /** Apply one decoded SSE record ({event, data}). */
  apply({ event, data }) {
    const evt = JSON.parse(data);
    const type = evt.type ?? event;
    switch (type) {
      case "message_start":
        this.message = { ...evt.message, content: [] };
        return;
      case "content_block_start": {
        this.#need();
        const block = structuredClone(evt.content_block);
        this.message.content[evt.index] = block;
        if (block.type === "tool_use" || block.type === "server_tool_use") {
          this.#partialJson.set(evt.index, "");
          delete block.input; // stays absent until the JSON is complete at content_block_stop
        }
        return;
      }
      case "content_block_delta": {
        const block = this.#block(evt.index);
        const d = evt.delta;
        if (d.type === "text_delta") block.text += d.text;
        else if (d.type === "input_json_delta") this.#partialJson.set(evt.index, this.#partialJson.get(evt.index) + d.partial_json);
        else if (d.type === "thinking_delta") block.thinking += d.thinking;
        else if (d.type === "signature_delta") block.signature = d.signature;
        return; // unknown delta types are ignored
      }
      case "content_block_stop": {
        const block = this.#block(evt.index);
        if (this.#partialJson.has(evt.index)) {
          const raw = this.#partialJson.get(evt.index);
          block.input = raw === "" ? {} : JSON.parse(raw); // throws on malformed JSON
          this.#partialJson.delete(evt.index);
        }
        return;
      }
      case "message_delta":
        this.#need();
        Object.assign(this.message, evt.delta); // stop_reason, stop_sequence (and stop_details when present)
        if (evt.usage) this.message.usage = { ...this.message.usage, ...evt.usage };
        return;
      case "message_stop":
        this.done = true;
        return;
      case "ping":
        return;
      case "error":
        throw new StreamError(evt.error?.type ?? "error", evt.error?.message ?? "");
      default:
        return; // new event types may be added: ignore
    }
  }

  /** Final result. `complete` is false if message_stop never arrived. */
  result() {
    const openToolBlocks = [...this.#partialJson.keys()];
    return { message: this.message, complete: this.done && openToolBlocks.length === 0 };
  }

  #need() { if (!this.message) throw new Error("event before message_start"); }
  #block(i) {
    this.#need();
    const b = this.message.content[i];
    if (!b) throw new Error(`delta for unknown block index ${i}`);
    return b;
  }
}

/** Convenience: parse a whole stream given as chunks (strings or Uint8Arrays). */
export function parseClaudeStream(chunks) {
  const dec = new SSEDecoder();
  const acc = new MessageAccumulator();
  for (const c of chunks) for (const rec of dec.push(c)) acc.apply(rec);
  for (const rec of dec.end()) acc.apply(rec);
  return acc.result();
}

/** Tool calls that are safe to act on (complete JSON). */
export function toolUses(message, name) {
  return (message?.content ?? []).filter((b) => b?.type === "tool_use" && b.input !== undefined && (!name || b.name === name));
}

// Verified: node --test 03-sse-parser.test.mjs -> 9 passed, 0 failed, 2026-12-11,
//   against the documented example streams in 03-sse-fixtures.mjs.
