// GitHub access for the Agent Console (D-12, D-14, D-41). Fine-grained PAT in GITHUB_TOKEN,
// Contents read/write on this one repository. Reads use the Contents API; Approve writes ONE
// atomic commit with the Git Data API:
//   GET ref -> GET commit -> POST blobs -> POST tree (base_tree) -> POST commit (parents:[head])
//   -> PATCH refs/heads/{branch} { force: false }
// Docs (API version 2026-03-10): https://docs.github.com/en/rest/git/refs, /git/commits,
// /git/blobs, /git/trees, https://docs.github.com/en/rest/repos/contents
// Reference: knowledge/agent-console-engineer/examples/02-atomic-commit.mjs.
//
// The token only ever goes into an Authorization header. Error bodies from GitHub are never
// returned to the client or the model.
import type { CurrentFile } from './policy.ts';

export const GITHUB_API_VERSION = '2026-03-10';
const DEFAULT_API = 'https://api.github.com';
const REPO_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const BRANCH_RE = /^[A-Za-z0-9._\/-]{1,100}$/;
const SHA_RE = /^[0-9a-f]{40}$/;

export interface GitHubConfig {
  token: string;
  repo: string;      // owner/name
  branch: string;    // main (D-12)
  apiUrl: string;    // https://api.github.com, or a localhost mock in tests
  fetchImpl?: typeof fetch;
}

export class GitHubError extends Error {
  constructor(readonly status: number, readonly where: string) { super(`GitHub ${status} at ${where}`); }
}
export class StaleError extends Error {}
export class GitHubConfigError extends Error {}

/**
 * Reads GITHUB_TOKEN, CONSOLE_REPO (default dgordo29/lumenAI-org-designer), CONSOLE_BRANCH (default main)
 * and GITHUB_API_URL. The API URL may only be api.github.com or a localhost mock, so an env var
 * can never send the token to another host.
 */
export function githubConfigFromEnv(env: Record<string, string | undefined> = process.env): GitHubConfig {
  const token = env.GITHUB_TOKEN?.trim();
  if (!token) throw new GitHubConfigError('GITHUB_TOKEN is not set');
  const repo = (env.CONSOLE_REPO?.trim() || 'dgordo29/lumenAI-org-designer');
  if (!REPO_RE.test(repo) || repo.includes('..')) throw new GitHubConfigError('CONSOLE_REPO must be owner/name');
  const branch = env.CONSOLE_BRANCH?.trim() || 'main';
  if (!BRANCH_RE.test(branch) || branch.includes('..')) throw new GitHubConfigError('CONSOLE_BRANCH is not a valid branch name');
  const apiUrl = checkApiUrl(env.GITHUB_API_URL?.trim() || DEFAULT_API);
  return { token, repo, branch, apiUrl };
}

export function checkApiUrl(raw: string): string {
  let u: URL;
  try { u = new URL(raw); } catch { throw new GitHubConfigError('GITHUB_API_URL is not a URL'); }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.origin === DEFAULT_API || (local && (u.protocol === 'http:' || u.protocol === 'https:'))) return u.origin;
  throw new GitHubConfigError('GITHUB_API_URL must be https://api.github.com (or a localhost mock)');
}

const encPath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

async function gh<T>(cfg: GitHubConfig, method: string, path: string, body?: unknown, opts: { allow404?: boolean } = {}): Promise<T | null> {
  const f = cfg.fetchImpl ?? fetch;
  const res = await f(`${cfg.apiUrl}${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${cfg.token}`,
      'X-GitHub-Api-Version': GITHUB_API_VERSION,
      'User-Agent': 'lumenai-agent-console',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15_000),
  });
  if (opts.allow404 && res.status === 404) return null;
  if (!res.ok) throw new GitHubError(res.status, `${method} ${path.split('?')[0]!.replace(/\/contents\/.*/, '/contents/…')}`);
  return (await res.json()) as T;
}

/** Head commit of the branch and its tree. */
export async function getHead(cfg: GitHubConfig): Promise<{ commitSha: string; treeSha: string }> {
  const ref = await gh<{ object?: { sha?: string } }>(cfg, 'GET', `/repos/${cfg.repo}/git/ref/heads/${cfg.branch}`);
  const commitSha = ref?.object?.sha;
  if (!commitSha || !SHA_RE.test(commitSha)) throw new GitHubError(502, 'ref has no sha');
  const commit = await gh<{ tree?: { sha?: string } }>(cfg, 'GET', `/repos/${cfg.repo}/git/commits/${commitSha}`);
  const treeSha = commit?.tree?.sha;
  if (!treeSha || !SHA_RE.test(treeSha)) throw new GitHubError(502, 'commit has no tree');
  return { commitSha, treeSha };
}

export const MAX_READ_BYTES = 400 * 1024;

/**
 * One file at a commit, or null if it doesn't exist. Anything that isn't a plain UTF-8 text file
 * (directory, symlink, submodule, binary, too large) throws, so it can never be "updated" blindly.
 */
export async function readFileAt(cfg: GitHubConfig, path: string, ref: string): Promise<CurrentFile | null> {
  const r = await gh<{ type?: string; encoding?: string; content?: string; sha?: string; size?: number }>(
    cfg, 'GET', `/repos/${cfg.repo}/contents/${encPath(path)}?ref=${encodeURIComponent(ref)}`, undefined, { allow404: true });
  if (r === null) return null;
  if (Array.isArray(r) || r.type !== 'file' || r.encoding !== 'base64' || typeof r.content !== 'string' || !r.sha || !SHA_RE.test(r.sha)) {
    throw new GitHubError(422, 'not a regular text file');
  }
  if ((r.size ?? 0) > MAX_READ_BYTES) throw new GitHubError(413, 'file too large to edit from the console');
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(r.content, 'base64')); }
  catch { throw new GitHubError(422, 'file is not UTF-8 text'); }
  return { sha: r.sha, text };
}

/** Reads every path at `ref` (sequentially: tiny counts, and GitHub prefers serial content reads). */
export async function readFilesAt(cfg: GitHubConfig, paths: string[], ref: string): Promise<Map<string, CurrentFile | null>> {
  const out = new Map<string, CurrentFile | null>();
  for (const p of paths) out.set(p, await readFileAt(cfg, p, ref));
  return out;
}

/**
 * Writes one atomic commit on top of `head`. The caller has already re-validated the change against
 * the files at `head` and checked freshness. If the branch moved since `head`, PATCH force:false
 * fails and this throws StaleError (never retried, never forced).
 */
export async function writeCommit(cfg: GitHubConfig, args: {
  head: { commitSha: string; treeSha: string };
  files: { path: string; newContent: string }[];
  message: string;
}): Promise<string> {
  const tree: { path: string; mode: '100644'; type: 'blob'; sha: string }[] = [];
  for (const f of args.files) {
    const blob = await gh<{ sha?: string }>(cfg, 'POST', `/repos/${cfg.repo}/git/blobs`, {
      content: Buffer.from(f.newContent, 'utf8').toString('base64'),
      encoding: 'base64',
    });
    if (!blob?.sha) throw new GitHubError(502, 'blob without sha');
    tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha }); // mode and type pinned, never from input
  }
  const newTree = await gh<{ sha?: string }>(cfg, 'POST', `/repos/${cfg.repo}/git/trees`, { base_tree: args.head.treeSha, tree });
  if (!newTree?.sha) throw new GitHubError(502, 'tree without sha');
  const commit = await gh<{ sha?: string }>(cfg, 'POST', `/repos/${cfg.repo}/git/commits`, {
    message: args.message, tree: newTree.sha, parents: [args.head.commitSha],
  });
  if (!commit?.sha || !SHA_RE.test(commit.sha)) throw new GitHubError(502, 'commit without sha');
  try {
    await gh(cfg, 'PATCH', `/repos/${cfg.repo}/git/refs/heads/${cfg.branch}`, { sha: commit.sha, force: false });
  } catch (e) {
    if (e instanceof GitHubError && (e.status === 409 || e.status === 422)) {
      throw new StaleError(`${cfg.branch} moved during the commit (not a fast-forward)`);
    }
    throw e;
  }
  return commit.sha;
}

export function commitUrl(cfg: GitHubConfig, sha: string): string {
  return `https://github.com/${cfg.repo}/commit/${sha}`;
}
