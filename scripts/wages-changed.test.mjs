import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wagesChanged } from './wages-changed.mjs';

const snap = (over = {}, entryOver = {}) => ({
  $schemaVersion: 1, generatedAt: '2026-12-13T03:23:00.681Z', queriesUsed: 24, complete: true,
  release: { label: 'May 2025', apiYear: '2025' },
  entries: [{ key: '43-3031|0045300', fetchedAt: '2026-12-13T03:23:00.681Z', published: true, medianHourly: 24.08, ...entryOver }],
  ...over,
});

test('a re-fetch with only new timestamps and query count is unchanged', () => {
  const later = snap({ generatedAt: '2026-12-13T03:53:13.982Z', queriesUsed: 23 }, { fetchedAt: '2026-12-13T03:53:13.982Z' });
  assert.equal(wagesChanged(snap(), later), false);
});

test('a different median, publication status or release is a change', () => {
  assert.equal(wagesChanged(snap(), snap({}, { medianHourly: 24.5 })), true);
  assert.equal(wagesChanged(snap(), snap({}, { published: false })), true);
  assert.equal(wagesChanged(snap(), snap({ release: { label: 'May 2026', apiYear: '2026' } })), true);
});

test('a seed replaced by real data is a change', () => {
  assert.equal(wagesChanged(snap({ seed: true, complete: false }), snap()), true);
});
