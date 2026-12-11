/*
 * Example 3 (optional): read live progress for the 5 crew steps from a streamed response.
 *
 * What it shows, and why it's good:
 *  - Uses response.body.getReader() (works on older iOS Safari; async iteration of
 *    ReadableStream only arrived in Safari 27 per MDN BCD).
 *  - One TextDecoder with { stream: true } so multi-byte characters split across chunks
 *    decode correctly; buffers and splits on "\n" because chunk boundaries are arbitrary
 *    (newline-delimited JSON events).
 *  - Validates each event against the 5 known steps; ignores unknown/garbled lines rather
 *    than crashing; state is a fixed 5-item list so the UI can pre-render all rows
 *    (no layout shift, see docs/core-web-vitals.md).
 *  - Stops cleanly on abort (reader.cancel in finally).
 * Event format (illustrative contract, to be fixed by software-architect):
 *   {"step":1,"status":"running"} | {"step":1,"status":"done","ms":8123} | {"step":3,"status":"error","code":"timeout"}
 * Verified: node --test 03-crew-progress-stream.test.mjs -> 4 passed (Node 22 web streams;
 *   mocked stream, 7-byte chunks, split UTF-8, garbled lines, abort), 2026-12-11.
 *   Not run against a real Netlify streaming function (none exists yet).
 */
export const STEPS = [
  { step: 1, label: 'Mapping your processes' },
  { step: 2, label: 'Designing roles' },
  { step: 3, label: 'Choosing connectors' },
  { step: 4, label: 'Placing human approvals' },
  { step: 5, label: 'Estimating workload' },
];
const STATUSES = new Set(['pending', 'running', 'done', 'error']);

export async function* readNdjson(stream, { signal } = {}) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const onAbort = () => reader.cancel(signal.reason).catch(() => {});
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line) { try { yield JSON.parse(line); } catch { /* skip garbled line */ } }
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) { try { yield JSON.parse(buffer); } catch { /* ignore */ } }
  } finally {
    signal?.removeEventListener('abort', onAbort);
    reader.releaseLock();
  }
}

export function initialProgress() {
  return STEPS.map((s) => ({ ...s, status: 'pending' }));
}

export function applyEvent(progress, evt) {
  if (!evt || !Number.isInteger(evt.step) || !STATUSES.has(evt.status)) return progress;
  if (evt.step < 1 || evt.step > STEPS.length) return progress;
  return progress.map((p) => (p.step === evt.step ? { ...p, status: evt.status, ...(evt.code ? { code: String(evt.code) } : {}) } : p));
}

export async function trackCrewProgress(response, onUpdate, { signal } = {}) {
  let progress = initialProgress();
  onUpdate(progress);
  for await (const evt of readNdjson(response.body, { signal })) {
    const next = applyEvent(progress, evt);
    if (next !== progress) { progress = next; onUpdate(progress); }
    if (evt.status === 'error') break;
  }
  return progress;
}
