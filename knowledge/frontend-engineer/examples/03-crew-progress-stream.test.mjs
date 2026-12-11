// Tests for 03-crew-progress-stream.mjs with a mocked ReadableStream whose chunks split
// JSON lines and a multi-byte character at awkward places. Run: node --test 03-crew-progress-stream.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trackCrewProgress, readNdjson } from './03-crew-progress-stream.mjs';

function streamOf(chunks, { delayMs = 0, endless = false } = {}) {
  let i = 0;
  return new ReadableStream({
    async pull(controller) {
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      if (i < chunks.length) controller.enqueue(chunks[i++]);
      else if (!endless) controller.close();
    },
  });
}
const enc = new TextEncoder();
const lines = [1, 2, 3, 4, 5].flatMap((s) => [`{"step":${s},"status":"running"}\n`, `{"step":${s},"status":"done"}\n`]).join('');

test('5 steps complete even when chunks split lines arbitrarily', async () => {
  const bytes = enc.encode(lines);
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 7) chunks.push(bytes.slice(i, i + 7)); // 7-byte chunks
  const updates = [];
  const final = await trackCrewProgress(new Response(streamOf(chunks)), (p) => updates.push(p.map((x) => x.status).join(',')));
  assert.deepEqual(final.map((p) => p.status), ['done', 'done', 'done', 'done', 'done']);
  assert.equal(updates[0], 'pending,pending,pending,pending,pending');
  assert.equal(updates.length, 11); // initial + 10 events
});

test('multi-byte UTF-8 split across chunks decodes correctly', async () => {
  const b = enc.encode('{"step":1,"status":"done","note":"café ✓"}\n');
  const cut = b.indexOf(0xc3) + 1; // split inside "é"
  const out = [];
  for await (const e of readNdjson(streamOf([b.slice(0, cut), b.slice(cut)]))) out.push(e);
  assert.equal(out[0].note, 'café ✓');
});

test('garbled and unknown events are ignored; error stops tracking', async () => {
  const body = enc.encode('not json\n{"step":9,"status":"done"}\n{"step":1,"status":"done"}\n{"step":2,"status":"error","code":"timeout"}\n{"step":3,"status":"done"}\n');
  const final = await trackCrewProgress(new Response(streamOf([body])), () => {});
  assert.deepEqual(final.map((p) => p.status), ['done', 'error', 'pending', 'pending', 'pending']);
  assert.equal(final[1].code, 'timeout');
});

test('abort cancels a stalled stream', async () => {
  const ac = new AbortController();
  setTimeout(() => ac.abort(new DOMException('user cancel', 'AbortError')), 100);
  const t0 = Date.now();
  const final = await trackCrewProgress(
    new Response(streamOf([enc.encode('{"step":1,"status":"running"}\n')], { endless: true })), () => {}, { signal: ac.signal });
  assert.equal(final[0].status, 'running');
  assert.ok(Date.now() - t0 < 1000);
});
