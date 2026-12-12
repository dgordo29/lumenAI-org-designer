// Local-dev mock of the GitHub Git Data + Contents API for the Agent Console (owner: agent-console-engineer).
// Dev only: started by scripts/dev-server.mjs and the dev test; never imported by netlify/functions or site/
// (scripts/check-function-imports.mjs fails the build if a function bundle reaches scripts/).
//
// It answers exactly the calls netlify/functions/_lib/github.ts makes (API version 2026-03-10):
//   GET   /repos/{o}/{r}/git/ref/heads/{branch}          -> { ref, object: { type, sha } }
//   GET   /repos/{o}/{r}/git/commits/{sha}               -> { sha, tree: { sha }, parents, message }
//   GET   /repos/{o}/{r}/contents/{path}?ref={sha|branch} -> { type: "file", encoding: "base64", content, sha, size }
//   POST  /repos/{o}/{r}/git/blobs   { content, encoding }                  -> 201 { sha }
//   POST  /repos/{o}/{r}/git/trees   { base_tree, tree: [{ path, mode, type, sha|content }] } -> 201 { sha }
//   POST  /repos/{o}/{r}/git/commits { message, tree, parents }             -> 201 { sha, tree, parents }
//   PATCH /repos/{o}/{r}/git/refs/heads/{branch} { sha, force }  -> 200, or 422 "Update is not a fast forward"
// Docs: https://docs.github.com/en/rest/git/refs, /git/commits, /git/blobs, /git/trees, /repos/contents
//
// State is in memory only. Nothing is ever written to disk or to a real repository. The seed commit
// reads files lazily from this working tree, but ONLY under the console allow-list roots and never
// secret-looking names, so the mock can't serve .env, keys or anything outside those folders.
// Blob SHAs are real git blob hashes (sha1 of "blob <len>\0<bytes>"); tree and commit SHAs are
// opaque 40-hex IDs (good enough: the client only compares and passes them back).
//
// Dev controls (used by the dev server's /__dev/github routes and by tests):
//   moveMain({ paths?, unrelated? })  new commit on main now; touching the reviewed files makes Approve "stale"
//   armRace()                         the next PATCH ref first lands another commit on main, then fails 422
//   reset(), state()
import { createHash } from 'node:crypto';
import http from 'node:http';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

const SHA_RE = /^[0-9a-f]{40}$/;
const SEED_ROOTS = ['site/', 'src/', 'docs/', 'crew/', '.claude/agents/', '.claude/skills/'];
const SECRETISH = /(^|\/)(\.env(\..*)?|\.npmrc|\.netrc|\.pypirc|\.git-credentials|credentials\.json|tokens?\.json|secrets\.(json|ya?ml|toml)|\.secrets|id_(rsa|ecdsa|ed25519)[^/]*|[^/]*\.(pem|key|p12|pfx|jks|keystore|token))$/i;
const MAX_SEED_BYTES = 1024 * 1024;
const VALID_MODES = new Set(['100644', '100755', '040000', '160000', '120000']);

const sha1 = (s) => createHash('sha1').update(s).digest('hex');
export const gitBlobSha = (buf) => sha1(Buffer.concat([Buffer.from(`blob ${buf.length}\0`), buf]));
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
const ghError = (status, message) => json(status, { message, documentation_url: 'https://docs.github.com/rest', status: String(status) });

/** True if a repo-relative path may be seeded from the working tree. */
export function seedable(p) {
  if (typeof p !== 'string' || !p || p.length > 300) return false;
  if (p.startsWith('/') || p.includes('\\') || p.includes('\0') || /[\u0000-\u001f]/.test(p)) return false;
  if (p.split('/').some((s) => s === '' || s === '.' || s === '..')) return false;
  if (!SEED_ROOTS.some((r) => p.startsWith(r))) return false;
  return !SECRETISH.test(p);
}

/**
 * @param {{ repo: string, branch?: string, token: string, root: string, log?: (m: string) => void }} opts
 */
export function createGitHubMock({ repo, branch = 'main', token, root, log = () => {} }) {
  if (!token) throw new Error('dev GitHub mock needs a token to check');
  const rootAbs = path.resolve(root);
  let s; // all mutable state
  let n = 0;

  function reset() {
    const seedTree = sha1(`lumenai-dev-seed-tree:${repo}`);
    const seedCommit = sha1(`lumenai-dev-seed-commit:${repo}`);
    s = {
      blobs: new Map(),                                     // sha -> Buffer
      trees: new Map([[seedTree, { base: null, entries: new Map() }]]), // base null = the working-tree seed
      commits: new Map([[seedCommit, { sha: seedCommit, tree: seedTree, parents: [], message: 'Seed: working tree at dev-server start (mock)', at: Date.now() }]]),
      refs: new Map([[branch, seedCommit]]),
      seed: new Map(),                                      // path -> blob sha | null (snapshot on first read)
      lastReads: new Set(),                                 // paths read via contents after the latest ref lookup
      newReadBatch: true,
      armedRace: false,
      calls: [],                                            // { method, path, body? } (writes keep their JSON body)
    };
  }
  reset();

  function seedLookup(p) {
    if (s.seed.has(p)) return s.seed.get(p);
    let sha = null;
    if (seedable(p)) {
      const abs = path.resolve(rootAbs, p);
      if (abs.startsWith(rootAbs + path.sep)) {
        try {
          const st = lstatSync(abs); // lstat: a symlink is never followed
          // Rook W3-12: lstat only covers the last segment; a symlinked parent folder (site/link -> ~) would still
          // be followed. The real path must stay inside the real repo root.
          const realRoot = realpathSync(rootAbs);
          if (!realpathSync(abs).startsWith(realRoot + path.sep)) throw new Error('outside the repository');
          if (st.isFile() && st.size <= MAX_SEED_BYTES) {
            const buf = readFileSync(abs);
            sha = gitBlobSha(buf);
            s.blobs.set(sha, buf);
          } else if (st.isDirectory()) sha = 'dir';
        } catch { sha = null; }
      }
    }
    s.seed.set(p, sha);
    return sha;
  }

  /** Blob sha at `p` in tree `treeSha` (null = absent, 'dir' = directory in the seed). */
  function lookup(treeSha, p) {
    for (let t = s.trees.get(treeSha); t; t = t.base ? s.trees.get(t.base) : null) {
      if (t.entries.has(p)) return t.entries.get(p);
      if (!t.base) return seedLookup(p);
    }
    return null;
  }

  function resolveCommit(ref) {
    if (SHA_RE.test(ref) && s.commits.has(ref)) return s.commits.get(ref);
    const head = s.refs.get(ref);
    return head ? s.commits.get(head) : null;
  }

  function isAncestor(ancestor, sha) {
    const seen = new Set();
    const stack = [sha];
    while (stack.length) {
      const c = stack.pop();
      if (c === ancestor) return true;
      if (seen.has(c)) continue;
      seen.add(c);
      stack.push(...(s.commits.get(c)?.parents ?? []));
    }
    return false;
  }

  function putBlob(buf) {
    const sha = gitBlobSha(buf);
    s.blobs.set(sha, buf);
    return sha;
  }
  function putTree(base, entries) {
    const sha = sha1(`tree:${++n}:${base}:${JSON.stringify([...entries])}`);
    s.trees.set(sha, { base, entries });
    return sha;
  }
  function putCommit(tree, parents, message) {
    const sha = sha1(`commit:${++n}:${tree}:${parents.join(',')}:${message}`);
    s.commits.set(sha, { sha, tree, parents, message, at: Date.now() });
    return sha;
  }
  function setRef(sha) { s.refs.set(branch, sha); }
  const commitView = (c) => ({
    sha: c.sha, tree: { sha: c.tree }, parents: c.parents.map((p) => ({ sha: p })), message: c.message,
    author: { name: 'lumenai-dev-mock', email: 'dev@lumenai.test', date: new Date(c.at).toISOString() },
    verification: { verified: false, reason: 'unsigned', signature: null, payload: null },
  });

  /** Text at the head of `branch`, or null. For the dev Claude mock (it needs current content to edit). */
  function readAtHead(p) {
    const c = resolveCommit(branch);
    const sha = c ? lookup(c.tree, p) : null;
    if (!sha || sha === 'dir') return null;
    return s.blobs.get(sha)?.toString('utf8') ?? null;
  }

  /**
   * Dev control: put a new commit on main that changes `paths`. Default: the files of the last read batch,
   * i.e. the files read right after the latest ref lookup (what the console just reviewed for a proposal).
   */
  function moveMain({ paths, unrelated = false } = {}) {
    const head = s.commits.get(s.refs.get(branch));
    let targets = unrelated ? [] : (Array.isArray(paths) && paths.length ? paths : [...s.lastReads]);
    targets = targets.filter((p) => typeof p === 'string' && seedable(p));
    if (targets.length === 0) targets = ['docs/dev-mock-main-moved.md'];
    const entries = new Map();
    for (const p of targets) {
      const cur = readAtHead(p);
      const text = cur === null ? `# Dev mock\n\nmain was moved by the dev GitHub mock.\n` : `${cur}${cur.endsWith('\n') ? '' : '\n'}<!-- dev mock: main moved ${++n} -->\n`;
      entries.set(p, putBlob(Buffer.from(text, 'utf8')));
    }
    const tree = putTree(head.tree, entries);
    const sha = putCommit(tree, [head.sha], `dev mock: move main (${targets.join(', ')})`);
    setRef(sha);
    log(`[mock] GitHub: main moved to ${sha.slice(0, 7)} (${targets.join(', ')})`);
    return { head: sha, touched: targets };
  }

  function armRace() { s.armedRace = true; log('[mock] GitHub: next PATCH ref will lose a race (422)'); return { armed: true }; }

  function state() {
    const out = [];
    for (let sha = s.refs.get(branch); sha; ) {
      const c = s.commits.get(sha);
      const t = s.trees.get(c.tree);
      out.push({ sha, message: c.message.split('\n')[0], parents: c.parents, files: t ? [...t.entries.keys()] : [] });
      sha = c.parents[0];
    }
    return { repo, branch, head: s.refs.get(branch), armedRace: s.armedRace, lastReads: [...s.lastReads], commits: out,
      writeCount: s.calls.filter((c) => c.method !== 'GET').length, calls: s.calls.slice(-50).map((c) => `${c.method} ${c.path}`) };
  }

  /** Handles one GitHub API request (a fetch Request). */
  async function handle(req) {
    const url = new URL(req.url);
    const method = req.method.toUpperCase();
    const body = ['POST', 'PATCH', 'PUT'].includes(method) ? await req.json().catch(() => undefined) : undefined;
    s.calls.push({ method, path: url.pathname, ...(body !== undefined ? { body } : {}) });
    if ((req.headers.get('authorization') ?? '') !== `Bearer ${token}`) return ghError(401, 'Bad credentials');
    const prefix = `/repos/${repo}/`;
    if (!url.pathname.startsWith(prefix)) return ghError(404, 'Not Found');
    const rest = url.pathname.slice(prefix.length);

    if (method === 'GET' && rest.startsWith('git/ref/heads/')) {
      const b = decodeURIComponent(rest.slice('git/ref/heads/'.length));
      const sha = s.refs.get(b);
      s.newReadBatch = true;
      return sha ? json(200, { ref: `refs/heads/${b}`, node_id: 'dev', url: url.href, object: { type: 'commit', sha, url: '' } }) : ghError(404, 'Not Found');
    }
    if (method === 'GET' && rest.startsWith('git/commits/')) {
      const c = s.commits.get(rest.slice('git/commits/'.length));
      return c ? json(200, commitView(c)) : ghError(404, 'Not Found');
    }
    if (method === 'GET' && rest.startsWith('contents/')) {
      const p = rest.slice('contents/'.length).split('/').map(decodeURIComponent).join('/');
      const c = resolveCommit(url.searchParams.get('ref') ?? branch);
      if (!c) return ghError(404, 'No commit found for the ref');
      const sha = lookup(c.tree, p);
      if (s.newReadBatch) { s.lastReads.clear(); s.newReadBatch = false; }
      s.lastReads.add(p);
      if (!sha) return ghError(404, 'Not Found');
      if (sha === 'dir') return json(200, []);
      const buf = s.blobs.get(sha);
      const b64 = buf.toString('base64').replace(/.{60}/g, '$&\n'); // GitHub wraps base64 at 60 chars
      return json(200, { type: 'file', encoding: 'base64', size: buf.length, name: p.split('/').pop(), path: p, sha, content: b64 });
    }
    if (method === 'POST' && rest === 'git/blobs') {
      if (typeof body?.content !== 'string') return ghError(422, 'Invalid request: content is required');
      const enc = body.encoding ?? 'utf-8';
      if (enc !== 'utf-8' && enc !== 'base64') return ghError(422, 'Invalid encoding');
      const sha = putBlob(Buffer.from(body.content, enc === 'base64' ? 'base64' : 'utf8'));
      return json(201, { sha, url: '' });
    }
    if (method === 'POST' && rest === 'git/trees') {
      if (!Array.isArray(body?.tree)) return ghError(422, 'Invalid tree');
      const base = body.base_tree ?? null;
      if (base !== null && !s.trees.has(base)) return ghError(422, 'Invalid base_tree');
      const entries = new Map();
      for (const e of body.tree) {
        if (typeof e?.path !== 'string' || !e.path || !VALID_MODES.has(e.mode) || !['blob', 'tree', 'commit'].includes(e.type)) return ghError(422, 'Invalid tree entry');
        const hasSha = 'sha' in e; const hasContent = typeof e.content === 'string';
        if (hasSha === hasContent) return ghError(422, 'Tree entry needs exactly one of sha or content');
        if (hasContent) { entries.set(e.path, putBlob(Buffer.from(e.content, 'utf8'))); continue; }
        if (e.sha === null) {
          if (!base || !lookup(base, e.path)) return ghError(422, `Cannot delete ${e.path}: not in base tree`);
          entries.set(e.path, null);
          continue;
        }
        if (!s.blobs.has(e.sha)) return ghError(422, `Unknown blob ${e.sha}`);
        entries.set(e.path, e.sha);
      }
      // Without base_tree GitHub makes a tree of ONLY these entries (every other file deleted). The mock
      // models that with an empty tree whose base is a sentinel that never resolves (so no seed fallback).
      const sha = putTree(base ?? putTree('__no_base__', new Map()), entries);
      return json(201, { sha, url: '', truncated: false, tree: [...entries].map(([p, b]) => ({ path: p, mode: '100644', type: 'blob', sha: b })) });
    }
    if (method === 'POST' && rest === 'git/commits') {
      if (typeof body?.message !== 'string' || !s.trees.has(body?.tree)) return ghError(422, 'Invalid commit');
      const parents = Array.isArray(body.parents) ? body.parents : [];
      if (parents.some((p) => !s.commits.has(p))) return ghError(422, 'Invalid parent');
      const sha = putCommit(body.tree, parents, body.message);
      return json(201, commitView(s.commits.get(sha)));
    }
    if (method === 'PATCH' && rest.startsWith('git/refs/heads/')) {
      const b = decodeURIComponent(rest.slice('git/refs/heads/'.length));
      if (!s.refs.has(b)) return ghError(422, 'Reference does not exist');
      if (typeof body?.sha !== 'string' || !s.commits.has(body.sha)) return ghError(422, 'Object does not exist');
      if (s.armedRace && b === branch) {
        s.armedRace = false;
        moveMain({ unrelated: true }); // someone else pushed first
      }
      const cur = s.refs.get(b);
      if (body.force !== true && !isAncestor(cur, body.sha)) return ghError(422, 'Update is not a fast forward');
      if (body.force === true) log('[mock] GitHub: WARNING force-update requested (the console must never do this)');
      if (b === branch) setRef(body.sha); else s.refs.set(b, body.sha);
      log(`[mock] GitHub: ${b} -> ${body.sha.slice(0, 7)}`);
      return json(200, { ref: `refs/heads/${b}`, object: { type: 'commit', sha: body.sha, url: '' } });
    }
    return ghError(404, `Not Found (dev GitHub mock: ${method} ${url.pathname})`);
  }

  return { handle, readAtHead, moveMain, armRace, reset, state, get calls() { return s.calls; } };
}

/** Serves the mock on 127.0.0.1 (loopback only) at a free port. Returns { origin, close }. */
export async function serveGitHubMock(mock, { port = 0 } = {}) {
  const server = http.createServer(async (nodeReq, nodeRes) => {
    const chunks = [];
    for await (const c of nodeReq) chunks.push(c);
    const headers = new Headers();
    for (const [k, v] of Object.entries(nodeReq.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    const req = new Request(`http://127.0.0.1${nodeReq.url}`, { method: nodeReq.method, headers,
      body: chunks.length && !['GET', 'HEAD'].includes(nodeReq.method) ? Buffer.concat(chunks) : undefined });
    const res = await mock.handle(req).catch(() => ghError(500, 'dev GitHub mock error'));
    nodeRes.writeHead(res.status, Object.fromEntries(res.headers));
    nodeRes.end(Buffer.from(await res.arrayBuffer()));
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections(); }) };
}
