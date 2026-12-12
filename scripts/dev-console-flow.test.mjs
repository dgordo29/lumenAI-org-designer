// End-to-end Agent Console flow against the local dev server and its mocks (owner: agent-console-engineer).
// Boots scripts/dev-server.mjs on a free loopback port (real function handlers, real Blobs server, mock
// Supabase, mock Claude stream, in-memory GitHub Git Data API mock) and drives it over HTTP:
//   chat "propose" -> proposal -> approve -> one commit on mock main (parents = old head, PATCH force:false)
//   chat "propose docs" -> docs-only commit (no deploy, D-17)
//   chat "propose netlify" / "propose frontmatter" -> refused by the path guard, nothing stored or written
//   main moved between review and approve -> 409 stale;  PATCH race -> 409 stale
//   owner-stale@ (amr sign-in 20 min old) -> Approve 401 reauth_required; owner@ then approves it
// No network: every external service is mocked. Run: node --test scripts/dev-console-flow.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitBlobSha, seedable } from './dev-mock-github.mjs';
import { mockProposalInput } from './dev-mocks.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AGENT = 'frontend-engineer';
let server, ORIGIN;

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

before(async () => {
  if (!existsSync(path.join(root, 'netlify/functions/_generated/agents.server.json'))) {
    execFileSync(process.execPath, [path.join(root, 'scripts/build-agents-manifest.mjs')], { cwd: root, stdio: 'ignore' });
  }
  const port = await freePort();
  ORIGIN = `http://localhost:${port}`;
  // A GITHUB_API_URL in the parent env must never be used: the dev server points it at its own loopback mock.
  const env = { ...process.env, DEV_MOCK_DELAY_MS: '0', GITHUB_API_URL: 'https://evil.example' };
  server = spawn(process.execPath, [path.join(root, 'scripts/dev-server.mjs'), '--port', String(port)], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`dev server did not start:\n${out}`)), 60_000);
    const on = (c) => { out += c; if (out.includes('LumenAI dev server:')) { clearTimeout(t); resolve(); } };
    server.stdout.on('data', on);
    server.stderr.on('data', on);
    server.once('exit', (code) => { clearTimeout(t); reject(new Error(`dev server exited (${code}):\n${out}`)); });
  });
  server.removeAllListeners('exit');
});

after(async () => {
  if (!server || server.exitCode !== null) return;
  const done = new Promise((r) => server.once('exit', r));
  server.kill('SIGTERM');
  await Promise.race([done, new Promise((r) => setTimeout(r, 5000))]);
  if (server.exitCode === null) server.kill('SIGKILL');
});

// ---------- helpers ----------
async function signIn(email) {
  const r = await fetch(`${ORIGIN}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'any' }) });
  assert.equal(r.status, 200);
  return (await r.json()).access_token;
}
const post = (p, token, body) => fetch(`${ORIGIN}${p}`, {
  method: 'POST', headers: { authorization: `Bearer ${token}`, origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(body),
});
async function chat(token, text) {
  const r = await post('/api/console/chat', token, { agent: AGENT, messages: [{ role: 'user', content: text }] });
  if (r.status !== 200) return { status: r.status, body: await r.json(), events: [] };
  const raw = await r.text();
  const events = raw.split('\n\n').map((b) => b.split('\n').find((l) => l.startsWith('data: '))).filter(Boolean).map((l) => JSON.parse(l.slice(6)));
  return { status: 200, events, proposal: events.find((e) => e.type === 'proposal')?.proposal, rejected: events.find((e) => e.type === 'proposal_rejected') };
}
const approve = async (token, p) => { const r = await post('/api/console/approve', token, { proposalId: p.id, contentHash: p.contentHash }); return { status: r.status, body: await r.json() }; };
const ghState = async () => (await fetch(`${ORIGIN}/__dev/github`)).json();
const ghControl = async (action, body = {}) => (await fetch(`${ORIGIN}/__dev/github/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
async function proposalStatus(token, id) {
  const r = await fetch(`${ORIGIN}/api/console/proposals?id=${id}`, { headers: { authorization: `Bearer ${token}` } });
  return (await r.json()).proposal.status;
}
async function readMain(apiUrl, p) {
  const r = await fetch(`${apiUrl}/repos/dgordo29/lumenAI-org-designer/contents/${p}?ref=main`, { headers: { authorization: 'Bearer localdevmock' } });
  if (r.status !== 200) return null;
  const j = await r.json();
  return { sha: j.sha, text: Buffer.from(j.content, 'base64').toString('utf8') };
}

// ---------- tests ----------
test('happy path: chat "propose" -> proposal -> approve -> one atomic commit on mock main', async () => {
  const token = await signIn('owner@lumenai.test');
  const s0 = await ghState();
  assert.match(s0.apiUrl, /^http:\/\/127\.0\.0\.1:\d+$/, 'GITHUB_API_URL is the loopback mock, not the shell value');
  const c = await chat(token, 'Please propose a change to the Agents intro.');
  assert.equal(c.status, 200);
  assert.ok(c.events.some((e) => e.type === 'text'), 'streams text');
  assert.ok(c.proposal, `expected a proposal, got ${JSON.stringify(c.events)}`);
  assert.deepEqual(c.proposal.files.map((f) => [f.path, f.action]), [['site/content/copy.json', 'update']]);
  assert.equal(c.proposal.deploys, true);
  assert.equal(c.proposal.baseCommitSha, s0.head);
  assert.match(c.proposal.files[0].diff, /\+.*Local dev edit #\d+\./);

  const a = await approve(token, c.proposal);
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.status, 'committed');
  assert.equal(a.body.deploy.expected, true);
  const s1 = await ghState();
  assert.equal(s1.head, a.body.commitSha);
  assert.deepEqual(s1.commits[0].parents, [s0.head]);
  assert.match(s1.commits[0].message, /^console: Dev mock: tweak the Agents page intro/);
  assert.deepEqual(s1.calls.slice(-4), [
    'POST /repos/dgordo29/lumenAI-org-designer/git/blobs', 'POST /repos/dgordo29/lumenAI-org-designer/git/trees',
    'POST /repos/dgordo29/lumenAI-org-designer/git/commits', 'PATCH /repos/dgordo29/lumenAI-org-designer/git/refs/heads/main',
  ]);
  const onMain = await readMain(s1.apiUrl, 'site/content/copy.json');
  assert.match(JSON.parse(onMain.text).console.intro, /\(Local dev edit #\d+\.\)$/);
  assert.equal(onMain.sha, gitBlobSha(Buffer.from(onMain.text)));
  // base_tree kept every other file
  assert.ok((await readMain(s1.apiUrl, 'docs/05-agent-console.md'))?.text.includes('Agent Console'));
  // The working tree on disk is never touched.
  assert.doesNotMatch(readFileSync(path.join(root, 'site/content/copy.json'), 'utf8'), /Local dev edit #/);
  assert.equal(await proposalStatus(token, c.proposal.id), 'committed');
});

test('"propose docs": docs-only commit, deploy not expected (D-17)', async () => {
  const token = await signIn('owner@lumenai.test');
  const c = await chat(token, 'propose docs');
  assert.ok(c.proposal, JSON.stringify(c.events));
  assert.deepEqual(c.proposal.files.map((f) => f.path), ['docs/README.md']);
  assert.equal(c.proposal.deploys, false);
  const a = await approve(token, c.proposal);
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.deploy.expected, false);
});

test('"propose netlify" and "propose frontmatter" are refused by the path guard; nothing stored, nothing written', async () => {
  const token = await signIn('owner@lumenai.test');
  const before = await ghState();
  const n = await chat(token, 'propose netlify');
  assert.equal(n.proposal, undefined);
  assert.ok(n.rejected, JSON.stringify(n.events));
  assert.match(n.rejected.problems.join(' '), /netlify\.toml: secret or platform config file \(netlify_config\)/);
  const f = await chat(token, 'propose frontmatter');
  assert.equal(f.proposal, undefined);
  assert.match(f.rejected.problems.join(' '), /frontmatter must stay byte-identical/);
  const after = await ghState();
  assert.equal(after.head, before.head);
  assert.equal(after.writeCount, before.writeCount, 'no GitHub writes');
});

test('stale: main moves (touching the reviewed file) between review and approve -> 409 stale, nothing committed', async () => {
  const token = await signIn('owner@lumenai.test');
  const c = await chat(token, 'propose');
  assert.ok(c.proposal);
  const moved = await ghControl('move-main');
  assert.deepEqual(moved.touched, ['site/content/copy.json']);
  const a = await approve(token, c.proposal);
  assert.equal(a.status, 409);
  assert.equal(a.body.error.code, 'stale');
  assert.equal((await ghState()).head, moved.head);
  assert.equal(await proposalStatus(token, c.proposal.id), 'stale');
});

test('stale: main moved by someone else between commit and PATCH (force:false fails) -> 409 stale', async () => {
  const token = await signIn('owner@lumenai.test');
  const c = await chat(token, 'propose');
  assert.ok(c.proposal);
  await ghControl('race');
  const a = await approve(token, c.proposal);
  assert.equal(a.status, 409);
  assert.equal(a.body.error.code, 'stale');
  const s = await ghState();
  assert.match(s.commits[0].message, /^dev mock: move main/, 'the other commit is on main, ours is not');
  assert.equal(s.armedRace, false);
});

test('unrelated commit on main between review and approve: still commits on top of the new head', async () => {
  const token = await signIn('owner@lumenai.test');
  const c = await chat(token, 'propose');
  const moved = await ghControl('move-main', { unrelated: true });
  const a = await approve(token, c.proposal);
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.deepEqual((await ghState()).commits[0].parents, [moved.head]);
});

test('reauth: owner-stale@ (sign-in 20 min ago) can chat but Approve is 401 reauth_required; a fresh sign-in approves', async () => {
  const stale = await signIn('owner-stale@lumenai.test');
  const c = await chat(stale, 'propose');
  assert.ok(c.proposal, 'chat still works for a super_admin with an older sign-in');
  const headBefore = (await ghState()).head;
  const a = await approve(stale, c.proposal);
  assert.equal(a.status, 401);
  assert.equal(a.body.error.code, 'reauth_required');
  assert.equal((await ghState()).head, headBefore);
  assert.equal(await proposalStatus(stale, c.proposal.id), 'pending');
  const fresh = await signIn('owner@lumenai.test');
  const ok = await approve(fresh, c.proposal);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
});

test('a signed-in non-owner gets 403 and the GitHub mock rejects a wrong token', async () => {
  const user = await signIn('user@lumenai.test');
  const r = await post('/api/console/chat', user, { agent: AGENT, messages: [{ role: 'user', content: 'propose' }] });
  assert.equal(r.status, 403);
  const { apiUrl } = await ghState();
  const bad = await fetch(`${apiUrl}/repos/dgordo29/lumenAI-org-designer/git/ref/heads/main`, { headers: { authorization: 'Bearer nope' } });
  assert.equal(bad.status, 401);
  // dev controls need a JSON POST (a cross-site form can't trigger them without a preflight)
  assert.equal((await fetch(`${ORIGIN}/__dev/github/race`, { method: 'POST' })).status, 400);
});

test('GitHub mock seeds only allow-listed, non-secret paths from the working tree', () => {
  for (const p of ['site/content/copy.json', 'docs/05-agent-console.md', '.claude/agents/frontend-engineer.md']) assert.equal(seedable(p), true, p);
  for (const p of ['.env', 'site/.env.local', 'netlify.toml', 'netlify/functions/_lib/github.ts', 'docs/../.env', 'site/cert.pem',
    'src/x.token', '/etc/passwd', 'package.json', '.git/config', 'node_modules/x/index.js']) assert.equal(seedable(p), false, p);
});

test('mockProposalInput: trigger words pick the case', async () => {
  const read = async (p) => (p === 'site/content/copy.json' ? '{"console":{"intro":"Hi"}}\n' : null);
  assert.equal((await mockProposalInput('propose netlify', read, 1)).files[0].path, 'netlify.toml');
  const d = await mockProposalInput('propose', read, 2);
  assert.equal(d.files[0].newContent, '{"console":{"intro":"Hi (Local dev edit #2.)"}}\n');
  const again = await mockProposalInput('propose', async () => d.files[0].newContent, 3);
  assert.equal(JSON.parse(again.files[0].newContent).console.intro, 'Hi (Local dev edit #3.)');
  assert.equal((await mockProposalInput('propose', null, 4)).files[0].path, 'docs/dev-mock-note-4.md');
});

test('QA hook "propose path:<file>": the path reaches the real guard verbatim; reads never leave the allow-listed roots', async () => {
  // No pre-filter in the mock: hostile paths are passed through unchanged for the policy to judge.
  const seen = [];
  const spyRead = async (p) => { seen.push(p); return null; };
  for (const p of ['../../etc/passwd', '.env', 'netlify/functions/_lib/policy.ts', 'docs/%2e%2e/x.md', 'site\\x.md']) {
    const input = await mockProposalInput(`propose path:${p}`, spyRead, 1);
    assert.deepEqual(input.files.map((f) => f.path), [p]);
  }
  // The dev server's readRepoFile is the GitHub mock, which only seeds allow-listed, non-secret paths.
  assert.equal(seedable('../../etc/passwd'), false);
  // End to end: each one is refused by the path guard, nothing is stored and the secret file's content never appears.
  const token = await signIn('owner@lumenai.test');
  const before = await ghState();
  for (const p of ['../../etc/passwd', '.env', 'netlify/functions/_lib/policy.ts']) {
    const c = await chat(token, `propose path:${p}`);
    assert.equal(c.proposal, undefined, p);
    assert.ok(c.rejected, `${p}: ${JSON.stringify(c.events)}`);
  }
  assert.equal((await ghState()).writeCount, before.writeCount);
  // An allowed file goes through and becomes a normal proposal.
  const ok = await chat(token, 'propose path:docs/README.md');
  assert.deepEqual(ok.proposal?.files.map((f) => f.path), ['docs/README.md']);
});
