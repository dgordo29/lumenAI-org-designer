// Tests for scripts/netlify-ignore.sh (D-17) in a throwaway git repo. Run: node --test scripts/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const script = path.resolve(import.meta.dirname, 'netlify-ignore.sh');
const dir = mkdtempSync(path.join(tmpdir(), 'nl-ignore-'));
const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim();
git('init', '-q'); git('config', 'user.email', 't@example.invalid'); git('config', 'user.name', 't');
const commit = (file) => { mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); writeFileSync(path.join(dir, file), String(Math.random())); git('add', '-A'); git('commit', '-qm', file); return git('rev-parse', 'HEAD'); };
const run = (base, head) => spawnSync('bash', [script], { cwd: dir, env: { ...process.env, CACHED_COMMIT_REF: base ?? '', COMMIT_REF: head } }).status;

const c0 = commit('site/index.html');

test('skips docs-only, knowledge-only, .claude-only and crew-only commits', () => {
  for (const f of ['docs/a.md', 'knowledge/x/docs/n.md', '.claude/skills/design-tokens/SKILL.md', 'crew/01-process-archaeologist.md']) {
    const before = git('rev-parse', 'HEAD');
    assert.equal(run(before, commit(f)), 0, f);
  }
});

test('builds when any other path changes', () => {
  const before = git('rev-parse', 'HEAD');
  commit('docs/b.md');
  assert.equal(run(before, commit('site/app.js')), 1);
  const b2 = git('rev-parse', 'HEAD');
  assert.equal(run(b2, commit('netlify.toml')), 1);
  const b3 = git('rev-parse', 'HEAD');
  assert.equal(run(b3, commit('README.md')), 1);
});

test('builds on first deploy, equal refs or unknown base', () => {
  const head = git('rev-parse', 'HEAD');
  assert.equal(run('', head), 1);
  assert.equal(run(head, head), 1);
  assert.equal(run('0123456789abcdef0123456789abcdef01234567', head), 1);
  assert.ok(c0);
});
