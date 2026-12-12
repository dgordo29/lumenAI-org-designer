// Approve / reject / proposals tests with a mocked GitHub Git Data API (no network).
import { describe, expect, test } from 'vitest';
import { MemoryKV } from '../netlify/functions/_lib/console-store.ts';
import { handleApprove, handleProposals, handleReject, handleAgents, type ConsoleDeps } from '../netlify/functions/_lib/console-handlers.ts';
import { createProposal, proposalHash } from '../netlify/functions/_lib/proposals.ts';
import { checkApiUrl, githubConfigFromEnv } from '../netlify/functions/_lib/github.ts';
import { AGENT_FILE, FakeGitHub, NOW, NOW_S, USER_ID, authDeps, req } from './helpers/console-fakes.ts';

async function setup(files: { path: string; newContent: string }[] = [{ path: 'site/index.html', newContent: '<h1>New</h1>\n' }], opts: { auth?: ReturnType<typeof authDeps> } = {}) {
  const kv = new MemoryKV();
  const gh = new FakeGitHub({ 'site/index.html': '<h1>Old</h1>\n', 'docs/a.md': 'A\n', '.claude/agents/frontend-engineer.md': AGENT_FILE });
  const created = await createProposal({ kv, github: gh.config(), now: () => NOW }, { agentName: 'frontend-engineer', createdBy: USER_ID, input: { summary: 'Change the title', files } });
  if (!created.ok) throw new Error(created.message);
  gh.calls.length = 0;
  const deps: ConsoleDeps = {
    kv, spendKv: new MemoryKV(), publicManifest: { agents: [] }, authDeps: opts.auth ?? authDeps(), now: () => NOW,
    env: { CONSOLE_ENABLED: 'true' }, github: () => gh.config(),
  };
  return { kv, gh, deps, record: created.record };
}

const approve = (body: unknown) => req('/api/console/approve', { method: 'POST', body });

describe('approve', () => {
  test('happy path: blob -> tree (base_tree) -> commit (parent = head) -> PATCH ref force:false; one commit on main', async () => {
    const { gh, deps, record, kv } = await setup();
    const headBefore = gh.head;
    const res = await handleApprove(approve({ proposalId: record.id, contentHash: record.contentHash }), deps);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ status: 'committed', proposalId: record.id, deploy: { expected: true, liveNow: false } });
    expect(body.commitSha).toBe(gh.head);
    expect(body.commitUrl).toBe(`https://github.com/owner/repo/commit/${gh.head}`);
    const writes = gh.writes.map((c) => `${c.method} ${c.path}`);
    expect(writes).toEqual([
      'POST /repos/owner/repo/git/blobs', 'POST /repos/owner/repo/git/trees', 'POST /repos/owner/repo/git/commits', 'PATCH /repos/owner/repo/git/refs/heads/main',
    ]);
    const tree = gh.writes[1]!.body;
    expect(tree.base_tree).toBeTruthy();
    expect(tree.tree).toEqual([{ path: 'site/index.html', mode: '100644', type: 'blob', sha: expect.stringMatching(/^[0-9a-f]{40}$/) }]);
    expect(gh.writes[2]!.body.parents).toEqual([headBefore]);
    expect(gh.writes[2]!.body.message).toMatch(/^console: Change the title \(proposal [0-9a-f]{8}\)/);
    expect(gh.writes[2]!.body.message).toContain(`Content-Hash: sha256:${record.contentHash}`);
    expect(gh.writes[3]!.body).toEqual({ sha: body.commitSha, force: false });
    expect(gh.files.get('site/index.html')).toBe('<h1>New</h1>\n');
    expect(gh.files.get('docs/a.md')).toBe('A\n'); // base_tree kept everything else
    const stored = (await kv.get<any>(`proposals/${record.id}`))!.value;
    expect(stored.status).toBe('committed');
    const audit = await Promise.all((await kv.list('audit/')).map(async (k) => (await kv.get<any>(k))!.value.event));
    expect(audit).toEqual(expect.arrayContaining(['approve_started', 'committed']));
  });

  test('docs-only change: committed, with the "approved but not yet live" note (D-17)', async () => {
    const { deps, record } = await setup([{ path: 'docs/a.md', newContent: 'B\n' }]);
    const body = await (await handleApprove(approve({ proposalId: record.id, contentHash: record.contentHash }), deps)).json();
    expect(body.deploy.expected).toBe(false);
    expect(body.deploy.note).toMatch(/no deploy runs/);
    expect(body.deploy.note).toMatch(/goes live with the next deploy/);
    expect(body.deploy.note).not.toMatch(/\bD-\d+|docs\/|\.claude/); // plain words for the owner
  });

  test('stale base: main changed the file since the proposal -> 409 stale, nothing written', async () => {
    const { gh, deps, record, kv } = await setup();
    gh.push({ 'site/index.html': '<h1>Human edit</h1>\n' });
    const head = gh.head;
    gh.calls.length = 0;
    const res = await handleApprove(approve({ proposalId: record.id, contentHash: record.contentHash }), deps);
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('stale');
    expect(gh.writes).toHaveLength(0);
    expect(gh.head).toBe(head);
    expect((await kv.get<any>(`proposals/${record.id}`))!.value.status).toBe('stale');
  });

  test('unrelated commit on main is fine: the new commit is parented on the current head', async () => {
    const { gh, deps, record } = await setup();
    gh.push({ 'docs/a.md': 'A2\n' });
    const head = gh.head;
    const res = await handleApprove(approve({ proposalId: record.id, contentHash: record.contentHash }), deps);
    expect(res.status).toBe(200);
    expect(gh.writes.find((c) => c.path.endsWith('/git/commits'))!.body.parents).toEqual([head]);
    expect(gh.files.get('docs/a.md')).toBe('A2\n');
  });

  test('main moves between the read and the ref update -> PATCH force:false fails -> 409 stale, never forced', async () => {
    const { gh, deps, record } = await setup();
    gh.intercept = (c) => {
      if (c.method === 'PATCH') { gh.intercept = undefined; gh.push({ 'docs/a.md': 'race\n' }); }
      return undefined;
    };
    const res = await handleApprove(approve({ proposalId: record.id, contentHash: record.contentHash }), deps);
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('stale');
    expect(gh.files.get('site/index.html')).toBe('<h1>Old</h1>\n');
    expect(gh.writes.filter((c) => c.method === 'PATCH').every((c) => c.body.force === false)).toBe(true);
  });

  test('wrong content hash -> 409 hash_mismatch, nothing written, still pending', async () => {
    const { gh, deps, record, kv } = await setup();
    const res = await handleApprove(approve({ proposalId: record.id, contentHash: 'f'.repeat(64) }), deps);
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('hash_mismatch');
    expect(gh.calls).toHaveLength(0);
    expect((await kv.get<any>(`proposals/${record.id}`))!.value.status).toBe('pending');
  });

  test('a tampered stored record fails its own hash check', async () => {
    const { gh, deps, record, kv } = await setup();
    const e = (await kv.get<any>(`proposals/${record.id}`))!;
    e.value.files[0].newContent = '<script>evil()</script>';
    await kv.set(`proposals/${record.id}`, e.value);
    const res = await handleApprove(approve({ proposalId: record.id, contentHash: record.contentHash }), deps);
    expect(res.status).toBe(409);
    expect(gh.writes).toHaveLength(0);
    expect(proposalHash(e.value)).not.toBe(record.contentHash);
  });

  test('double approve (concurrent) -> exactly one commit; the other gets 409', async () => {
    const { gh, deps, record } = await setup();
    const body = { proposalId: record.id, contentHash: record.contentHash };
    const [a, b] = await Promise.all([handleApprove(approve(body), deps), handleApprove(approve(body), deps)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(gh.writes.filter((c) => c.method === 'PATCH')).toHaveLength(1);
    const again = await handleApprove(approve(body), deps);
    expect(again.status).toBe(409);
    expect((await again.json()).error).toMatchObject({ code: 'not_pending', status: 'committed' });
    expect(gh.writes.filter((c) => c.method === 'PATCH')).toHaveLength(1);
  });

  test('non-admin -> 403, no GitHub call', async () => {
    const { gh, deps, record } = await setup(undefined, { auth: authDeps({ role: 'user' }) });
    const res = await handleApprove(approve({ proposalId: record.id, contentHash: record.contentHash }), deps);
    expect(res.status).toBe(403);
    expect(gh.calls).toHaveLength(0);
  });

  test('sign-in older than 15 minutes -> 401 reauth_required; token_refresh does not count', async () => {
    for (const amr of [
      [{ method: 'password', timestamp: NOW_S - 901 }],
      [{ method: 'oauth', timestamp: NOW_S - 3600 }, { method: 'token_refresh', timestamp: NOW_S - 10 }],
    ]) {
      const { gh, deps, record, kv } = await setup(undefined, { auth: authDeps({ claims: { amr } }) });
      const res = await handleApprove(approve({ proposalId: record.id, contentHash: record.contentHash }), deps);
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe('reauth_required');
      expect(gh.calls).toHaveLength(0);
      const events = await Promise.all((await kv.list('audit/')).map(async (k) => (await kv.get<any>(k))!.value.event));
      expect(events).toContain('reauth_required');
    }
  });

  test('no sign-in entry at all -> 401 (the session check fails closed first)', async () => {
    const { gh, deps, record } = await setup(undefined, { auth: authDeps({ claims: { amr: [] } }) });
    const res = await handleApprove(approve({ proposalId: record.id, contentHash: record.contentHash }), deps);
    expect(res.status).toBe(401);
    expect(gh.calls).toHaveLength(0);
  });

  test('a sign-in exactly 15 minutes old still passes', async () => {
    const { deps, record } = await setup(undefined, { auth: authDeps({ claims: { amr: [{ method: 'password', timestamp: NOW_S - 900 }] } }) });
    expect((await handleApprove(approve({ proposalId: record.id, contentHash: record.contentHash }), deps)).status).toBe(200);
  });

  test('an agent file edited on main after the proposal (e.g. new frontmatter) makes the proposal stale', async () => {
    const { gh, deps, record } = await setup([{ path: '.claude/agents/frontend-engineer.md', newContent: AGENT_FILE + 'More.\n' }]);
    gh.push({ '.claude/agents/frontend-engineer.md': AGENT_FILE.replace('Builds screens', 'Builds pages') });
    const res = await handleApprove(approve({ proposalId: record.id, contentHash: record.contentHash }), deps);
    expect(res.status).toBe(409);
    expect(gh.files.get('.claude/agents/frontend-engineer.md')).toContain('Builds pages');
  });

  test('GitHub outage -> 502, record back to pending, retry later succeeds once', async () => {
    const { gh, deps, record, kv } = await setup();
    gh.intercept = (c) => (c.path.endsWith('/git/trees') ? new Response('{"message":"boom"}', { status: 503 }) : undefined);
    const res = await handleApprove(approve({ proposalId: record.id, contentHash: record.contentHash }), deps);
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(JSON.stringify(body)).not.toContain('boom');
    expect((await kv.get<any>(`proposals/${record.id}`))!.value.status).toBe('pending');
    gh.intercept = undefined;
    expect((await handleApprove(approve({ proposalId: record.id, contentHash: record.contentHash }), deps)).status).toBe(200);
  });

  test('expired (> 24 h) and unknown proposals; bad bodies; kill switch; Origin', async () => {
    const { deps, record } = await setup();
    const later = { ...deps, now: () => new Date(NOW.getTime() + 25 * 3600 * 1000), authDeps: authDeps({ claims: { amr: [{ method: 'password', timestamp: NOW_S + 25 * 3600 - 60 }], exp: NOW_S + 26 * 3600 } }) };
    later.authDeps.nowS = NOW_S + 25 * 3600;
    const exp = await handleApprove(approve({ proposalId: record.id, contentHash: record.contentHash }), later);
    expect((await exp.json()).error.code).toBe('expired');
    expect((await handleApprove(approve({ proposalId: '00000000-0000-4000-8000-000000000000', contentHash: 'a'.repeat(64) }), deps)).status).toBe(404);
    expect((await handleApprove(approve({ proposalId: record.id }), deps)).status).toBe(400);
    expect((await handleApprove(approve({ proposalId: record.id, contentHash: record.contentHash }), { ...deps, env: {} })).status).toBe(404);
    expect((await handleApprove(req('/api/console/approve', { method: 'POST', body: { proposalId: record.id, contentHash: record.contentHash }, origin: 'https://evil.example' }), deps)).status).toBe(403);
  });
});

describe('reject and proposals', () => {
  test('reject pending -> rejected; approve afterwards is 409; reject twice is 409', async () => {
    const { deps, record, gh } = await setup();
    const r = await handleReject(req('/api/console/reject', { method: 'POST', body: { proposalId: record.id } }), deps);
    expect(r.status).toBe(200);
    expect((await handleReject(req('/api/console/reject', { method: 'POST', body: { proposalId: record.id } }), deps)).status).toBe(409);
    expect((await handleApprove(approve({ proposalId: record.id, contentHash: record.contentHash }), deps)).status).toBe(409);
    expect(gh.writes).toHaveLength(0);
  });

  test('list and detail views carry the diff, hash and deploy note; non-admins get 403', async () => {
    const { deps, record } = await setup();
    const list = await (await handleProposals(req('/api/console/proposals'), deps)).json();
    expect(list.proposals[0]).toMatchObject({ id: record.id, status: 'pending', deploys: true });
    const one = await (await handleProposals(req(`/api/console/proposals?id=${record.id}`), deps)).json();
    expect(one.proposal.contentHash).toBe(record.contentHash);
    expect(one.proposal.files[0].diff).toContain('+<h1>New</h1>');
    expect(one.proposal.deployNote).toMatch(/production deploy/);
    expect(one.proposal.deployNote).not.toMatch(/\bD-\d+/);
    expect((await handleProposals(req('/api/console/proposals?id=nope'), deps)).status).toBe(404);
    expect((await handleProposals(req('/api/console/proposals'), { ...deps, authDeps: authDeps({ role: 'user' }) })).status).toBe(403);
  });

  test('agents endpoint returns the public manifest and spend, only for super_admin', async () => {
    const { deps } = await setup();
    const ok = await handleAgents(req('/api/console/agents'), deps);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ manifest: { agents: [] }, spend: { estimate: true, dayCapUsd: 3, monthCapUsd: 10 } });
    expect((await handleAgents(req('/api/console/agents'), { ...deps, authDeps: authDeps({ role: 'user' }) })).status).toBe(403);
    expect((await handleAgents(req('/api/console/agents', { token: null }), deps)).status).toBe(401);
  });
});

describe('GitHub config', () => {
  test('GITHUB_API_URL can only be api.github.com or a localhost mock; repo and branch validated', () => {
    expect(checkApiUrl('https://api.github.com')).toBe('https://api.github.com');
    expect(checkApiUrl('http://localhost:9999')).toBe('http://localhost:9999');
    expect(() => checkApiUrl('https://evil.example')).toThrow();
    expect(() => checkApiUrl('http://api.github.com')).toThrow();
    expect(githubConfigFromEnv({ GITHUB_TOKEN: 't' })).toMatchObject({ repo: 'dgordo29/lumenAI-org-designer', branch: 'main', apiUrl: 'https://api.github.com' });
    expect(() => githubConfigFromEnv({})).toThrow();
    expect(() => githubConfigFromEnv({ GITHUB_TOKEN: 't', CONSOLE_REPO: '../x' })).toThrow();
    expect(() => githubConfigFromEnv({ GITHUB_TOKEN: 't', CONSOLE_BRANCH: 'a..b' })).toThrow();
  });
});
