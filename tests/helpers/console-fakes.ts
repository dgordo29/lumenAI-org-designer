// Test doubles for the Agent Console: a fake GitHub (Git Data + Contents API over an in-memory
// repo), fake Supabase auth deps and a scripted Claude stream. No network is ever used.
import { createHash } from 'node:crypto';
import type Anthropic from '@anthropic-ai/sdk';
import type { AuthDeps } from '../../netlify/functions/_lib/auth.ts';
import type { GitHubConfig } from '../../netlify/functions/_lib/github.ts';
import type { StreamClaude } from '../../netlify/functions/_lib/console-chat.ts';

export const USER_ID = '11111111-2222-4333-8444-555555555555';
export const SESSION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
export const NOW = new Date('2026-12-12T15:00:00Z');
export const NOW_S = Math.floor(NOW.getTime() / 1000);
export const TOKEN = 'eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiJ4In0.c2ln';
export const ORIGIN = 'https://lumenai.example';

export function claims(over: Record<string, unknown> = {}) {
  return {
    sub: USER_ID, role: 'authenticated', aud: 'authenticated', exp: NOW_S + 3600, session_id: SESSION_ID,
    amr: [{ method: 'password', timestamp: NOW_S - 120 }], ...over,
  };
}

export function authDeps(opts: { role?: string; claims?: Record<string, unknown> } = {}): AuthDeps {
  return {
    getClaims: async () => ({ data: { claims: claims(opts.claims) }, error: null }),
    readOwnRole: async () => opts.role ?? 'super_admin',
    nowS: NOW_S,
  };
}

export function req(path: string, init: { method?: string; body?: unknown; origin?: string | null; token?: string | null; contentType?: string } = {}): Request {
  const headers: Record<string, string> = {};
  if (init.token !== null) headers.authorization = `Bearer ${init.token ?? TOKEN}`;
  if (init.origin !== null && init.method && init.method !== 'GET') headers.origin = init.origin ?? ORIGIN;
  if (init.body !== undefined) headers['content-type'] = init.contentType ?? 'application/json';
  return new Request(`${ORIGIN}${path}`, {
    method: init.method ?? 'GET', headers,
    ...(init.body !== undefined ? { body: typeof init.body === 'string' ? init.body : JSON.stringify(init.body) } : {}),
  });
}

const gitSha = (kind: string, data: string) => {
  const buf = Buffer.from(data, 'utf8');
  return createHash('sha1').update(`${kind} ${buf.length}\0`).update(buf).digest('hex');
};

export interface FakeCall { method: string; path: string; body?: any }

/** In-memory GitHub: one branch, files as text. Implements exactly the calls the console makes. */
export class FakeGitHub {
  files = new Map<string, string>();
  head: string;
  trees = new Map<string, Map<string, string>>(); // treeSha -> files
  commits = new Map<string, { tree: string; parents: string[]; message: string }>();
  blobs = new Map<string, string>();
  calls: FakeCall[] = [];
  /** Hook to simulate failures or concurrent pushes: return a Response to short-circuit. */
  intercept?: (c: FakeCall) => Response | undefined;

  constructor(initial: Record<string, string>) {
    for (const [p, t] of Object.entries(initial)) this.files.set(p, t);
    const tree = this.saveTree(new Map(this.files));
    this.head = gitSha('commit', `root ${tree}`);
    this.commits.set(this.head, { tree, parents: [], message: 'root' });
  }

  private saveTree(files: Map<string, string>): string {
    const sha = gitSha('tree', JSON.stringify([...files.entries()].sort()));
    this.trees.set(sha, files);
    return sha;
  }

  /** Simulates someone else pushing to main. */
  push(changes: Record<string, string>) {
    const cur = new Map(this.trees.get(this.commits.get(this.head)!.tree)!);
    for (const [p, t] of Object.entries(changes)) cur.set(p, t);
    const tree = this.saveTree(cur);
    const sha = gitSha('commit', `${this.head} ${tree} human`);
    this.commits.set(sha, { tree, parents: [this.head], message: 'human' });
    this.head = sha;
    this.files = cur;
  }

  get writes() { return this.calls.filter((c) => c.method !== 'GET'); }

  config(): GitHubConfig {
    return { token: 'test-token', repo: 'owner/repo', branch: 'main', apiUrl: 'https://api.github.com', fetchImpl: this.fetch };
  }

  fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const call: FakeCall = { method, path: url.pathname + url.search, body };
    this.calls.push(call);
    const auth = new Headers(init?.headers).get('authorization');
    if (auth !== 'Bearer test-token') return new Response('{}', { status: 401 });
    const hit = this.intercept?.(call);
    if (hit) return hit;
    const ok = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
    const p = url.pathname.replace('/repos/owner/repo', '');
    if (method === 'GET' && p === '/git/ref/heads/main') return ok({ ref: 'refs/heads/main', object: { sha: this.head, type: 'commit' } });
    let m = /^\/git\/commits\/([0-9a-f]{40})$/.exec(p);
    if (method === 'GET' && m) { const c = this.commits.get(m[1]!); return c ? ok({ sha: m[1], tree: { sha: c.tree } }) : ok({}, 404); }
    m = /^\/contents\/(.+)$/.exec(p);
    if (method === 'GET' && m) {
      const path = decodeURIComponent(m[1]!);
      const ref = url.searchParams.get('ref') ?? this.head;
      const files = this.trees.get(this.commits.get(ref)?.tree ?? '') ?? this.files;
      const text = files.get(path);
      if (text === undefined) return ok({ message: 'Not Found' }, 404);
      const b64 = Buffer.from(text, 'utf8').toString('base64').replace(/(.{60})/g, '$1\n');
      return ok({ type: 'file', encoding: 'base64', content: b64, sha: gitSha('blob', text), size: Buffer.byteLength(text), path });
    }
    if (method === 'POST' && p === '/git/blobs') {
      const text = Buffer.from(body.content, 'base64').toString('utf8');
      const sha = gitSha('blob', text);
      this.blobs.set(sha, text);
      return ok({ sha }, 201);
    }
    if (method === 'POST' && p === '/git/trees') {
      const baseFiles = this.trees.get(body.base_tree);
      if (!baseFiles) return ok({ message: 'base_tree missing' }, 422);
      const next = new Map(baseFiles);
      for (const e of body.tree) {
        if (e.mode !== '100644' || e.type !== 'blob') return ok({ message: 'bad mode' }, 422);
        next.set(e.path, this.blobs.get(e.sha)!);
      }
      return ok({ sha: this.saveTree(next) }, 201);
    }
    if (method === 'POST' && p === '/git/commits') {
      const sha = gitSha('commit', `${body.parents.join(',')} ${body.tree} ${body.message}`);
      this.commits.set(sha, { tree: body.tree, parents: body.parents, message: body.message });
      return ok({ sha }, 201);
    }
    if (method === 'PATCH' && p === '/git/refs/heads/main') {
      const c = this.commits.get(body.sha);
      if (!c || body.force !== false) return ok({ message: 'bad' }, 422);
      if (!c.parents.includes(this.head)) return ok({ message: 'Update is not a fast forward' }, 422);
      this.head = body.sha;
      this.files = new Map(this.trees.get(c.tree)!);
      return ok({ object: { sha: body.sha } });
    }
    return ok({ message: `unhandled ${method} ${p}` }, 500);
  }) as typeof fetch;
}

/** Scripted Claude: emits the given text deltas, then returns a Message with the given blocks. */
export function fakeClaude(script: {
  text?: string[];
  toolInput?: unknown;
  stopReason?: Anthropic.StopReason;
  usage?: Partial<Anthropic.Usage>;
  error?: unknown;
}): StreamClaude & { calls: Anthropic.MessageCreateParamsNonStreaming[] } {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const fn = (async (params, { onText }) => {
    calls.push(params);
    for (const t of script.text ?? []) onText(t);
    if (script.error) throw script.error;
    const content: any[] = [];
    if (script.text?.length) content.push({ type: 'text', text: script.text.join(''), citations: null });
    if (script.toolInput !== undefined) content.push({ type: 'tool_use', id: 'toolu_01', name: 'propose_change', input: script.toolInput });
    return {
      id: 'msg_1', type: 'message', role: 'assistant', model: params.model, content,
      stop_reason: script.stopReason ?? (script.toolInput !== undefined ? 'tool_use' : 'end_turn'), stop_sequence: null,
      usage: { input_tokens: 1000, output_tokens: 500, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, ...script.usage },
    } as unknown as Anthropic.Message;
  }) as StreamClaude & { calls: Anthropic.MessageCreateParamsNonStreaming[] };
  fn.calls = calls;
  return fn;
}

/** Reads an SSE Response body into parsed `data:` events. */
export async function readSse(res: Response): Promise<any[]> {
  const text = await res.text();
  return text.split('\n\n').filter((b) => b.startsWith('data: ')).map((b) => JSON.parse(b.slice(6)));
}

export const AGENT_FILE = '---\nname: frontend-engineer\ndescription: Builds screens\nmodel: sonnet\n---\nYou build screens.\n';
