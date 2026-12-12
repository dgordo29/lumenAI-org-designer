// Rook W3-12: the dev GitHub mock never serves a file reached through a symlinked folder outside the repo.
// Run: node --test scripts/dev-mock-github.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createGitHubMock } from './dev-mock-github.mjs';

test('contents: a file under a symlinked parent folder that points outside the repo is not found', async () => {
  const base = mkdtempSync(path.join(tmpdir(), 'ghmock-'));
  try {
    const root = path.join(base, 'repo');
    const outside = path.join(base, 'home');
    mkdirSync(path.join(root, 'site'), { recursive: true });
    mkdirSync(outside, { recursive: true });
    writeFileSync(path.join(outside, 'private.md'), 'not for the mock');
    writeFileSync(path.join(root, 'site', 'ok.md'), 'hello');
    symlinkSync(outside, path.join(root, 'site', 'link'));
    const mock = createGitHubMock({ repo: 'o/r', token: 't', root });
    const get = (p) => mock.handle(new Request(`http://127.0.0.1/repos/o/r/contents/${p}?ref=main`, { headers: { authorization: 'Bearer t' } }));
    assert.equal((await get('site/ok.md')).status, 200);
    assert.equal((await get('site/link/private.md')).status, 404);
    assert.equal((await mock.handle(new Request('http://127.0.0.1/repos/o/r/contents/site/ok.md?ref=main'))).status, 401);
  } finally { rmSync(base, { recursive: true, force: true }); }
});
