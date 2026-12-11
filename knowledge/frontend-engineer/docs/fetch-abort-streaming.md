# fetch with AbortController, timeouts and streaming reads
Source: https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static
https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/any_static
https://developer.mozilla.org/en-US/docs/Web/API/Streams_API/Using_readable_streams
Browser support data: https://github.com/mdn/browser-compat-data (api/AbortSignal.json, api/ReadableStream.json)
Retrieved: 2026-12-11

## Timeouts: `AbortSignal.timeout(ms)`
- Returns a signal that aborts after `ms` of **active** time. The timer pauses in a suspended worker or while the page is in the bfcache.
- On timeout, `fetch` rejects with a `DOMException` named **`TimeoutError`**. A user or browser stop gives **`AbortError`**. A network failure gives **`TypeError`**.
- Support (BCD): Chrome 124 (103–123 always threw `AbortError`), Firefox 100, Safari 16.
- Remove your own `abort` listeners when done; listeners keep the signal alive.

## Combining signals: `AbortSignal.any([a, b])`
- Aborts when any input aborts (e.g. user "Cancel" plus timeout). `signal.reason` tells you which.
- There is no unsubscribe, and aborting the combined signal doesn't abort the inputs.
- Support (BCD): Chrome 116, Firefox 124, Safari 17.4. For older iOS, fall back to one `AbortController` plus `setTimeout`.

```js
const user = new AbortController();
const signal = AbortSignal.any([user.signal, AbortSignal.timeout(15000)]);
try {
  const res = await fetch('/api/diagnostic/start', { method: 'POST', body, signal, headers });
} catch (err) {
  if (err.name === 'TimeoutError') showTimeout();
  else if (err.name === 'AbortError') showCancelled();
  else showNetworkError(); // TypeError
}
```
Note: `fetch` resolves on HTTP 4xx/5xx. Check `res.ok` / `res.status` yourself (e.g. 429 quota reached).

## Reading a streamed response
- `res.body` is a `ReadableStream`. `const reader = res.body.getReader()` **locks** it (one reader at a time; `reader.releaseLock()` to release).
- `await reader.read()` returns `{ value, done }`. `value` is a `Uint8Array` chunk; `done: true` means closed (`value` undefined).
- Decode bytes with a single `TextDecoder` and `decode(chunk, { stream: true })` so multi-byte characters split across chunks decode correctly. Chunks are arbitrary: **buffer and split on your own delimiter** (e.g. newline-delimited JSON).
- Async iteration (`for await (const chunk of res.body)`) works where supported. BCD: Chrome 124, Firefox 110, **Safari 27**. Use the `getReader()` loop for older iOS.
- Stop early: abort the fetch's signal (pending `read()` rejects with the abort reason), or `reader.cancel()` / `stream.cancel()` to discard queued chunks.
- A `Response` body can be read once. `stream.tee()` gives two branches if you need two readers. `pipeThrough(new TextDecoderStream())` is the transform-stream alternative.

## What this means for LumenAI
- Each crew step targets p95 ≤ 30 s with a 45 s hard timeout server-side (D-09). The client timeout should be a bit larger than the server's (e.g. 50 s per step request), so the server reports its own timeout as a clean JSON error instead of the client hanging up first.
- If live progress is streamed (Netlify Functions support streaming, see the netlify-functions skill), use newline-delimited JSON events (`{"step":2,"status":"done"}`), parsed with the buffered reader. If a step moves to a background function (D-09), poll instead. The UI component is the same either way: a list of five steps.
- Treat every streamed string as untrusted model output: `textContent` only.
- Always handle the four outcomes visibly: done, timeout, cancelled, network error. Also handle HTTP errors: 401 (sign in), 429 (quota, "Resets at midnight Eastern", D-11).
