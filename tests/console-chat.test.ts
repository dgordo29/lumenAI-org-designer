// Console chat tests: mocked Claude stream and mocked GitHub; no network.
import { describe, expect, test, vi } from 'vitest';
import { MemoryKV } from '../netlify/functions/_lib/console-store.ts';
import { handleChat, type ConsoleDeps } from '../netlify/functions/_lib/console-handlers.ts';
import {
  CHAT_CALL_TIMEOUT_MS, CHAT_FUNCTION_BUDGET_MS, CONSOLE_PREAMBLE, MAX_TOKENS, NETLIFY_FUNCTION_LIMIT_MS, PROPOSE_CHANGE_TOOL,
  anthropicFromEnv, chatCallTimeoutMs, loadServerManifest, modelFor, parseChatBody, type ServerManifest, type StreamClaude,
} from '../netlify/functions/_lib/console-chat.ts';
import { spendKeys } from '../netlify/functions/_lib/console-spend.ts';
import { AGENT_FILE, FakeGitHub, NOW, authDeps, fakeClaude, readSse, req } from './helpers/console-fakes.ts';

const manifest: ServerManifest = loadServerManifest({
  schemaVersion: 1,
  agents: [
    { name: 'frontend-engineer', displayName: 'Juno', description: 'd', modelAlias: 'sonnet', model: 'claude-sonnet-5-5', effort: null,
      instructions: 'You build screens. SECRET-INSTRUCTION-MARKER', knowledgeText: '<knowledge_file path="knowledge/frontend-engineer/README.md">\nK-MARKER\n</knowledge_file>', sourcePath: '.claude/agents/frontend-engineer.md' },
    { name: 'orchestrator', displayName: 'Marlow', description: 'd', modelAlias: 'opus', model: 'claude-opus-5-5', effort: 'high',
      instructions: 'You plan.', knowledgeText: '', sourcePath: '.claude/agents/orchestrator.md' },
    { name: 'inheritor', displayName: 'I', description: 'd', modelAlias: 'inherit', model: null, effort: null,
      instructions: 'x', knowledgeText: '', sourcePath: '.claude/agents/inheritor.md' },
  ],
});

function setup(opts: { claude?: StreamClaude; env?: Record<string, string>; gh?: FakeGitHub; deadlineMs?: number; clock?: () => number } = {}) {
  const kv = new MemoryKV();
  const spendKv = new MemoryKV();
  const gh = opts.gh ?? new FakeGitHub({ 'docs/notes.md': '# Notes\nold line\n', '.claude/agents/frontend-engineer.md': AGENT_FILE });
  const claude = (opts.claude ?? fakeClaude({ text: ['Hello'] })) as ReturnType<typeof fakeClaude>; // tests read .calls only on fakeClaude
  const deps: ConsoleDeps = {
    kv, spendKv, publicManifest: {}, authDeps: authDeps(), now: () => NOW,
    env: { CONSOLE_ENABLED: 'true', ...opts.env },
    chat: { manifest, stream: claude, proposals: { github: gh.config() },
      ...(opts.deadlineMs !== undefined ? { deadlineMs: opts.deadlineMs } : {}), ...(opts.clock ? { clock: opts.clock } : {}) },
    github: () => gh.config(),
  };
  return { kv, spendKv, gh, claude, deps };
}

const chatReq = (body: unknown, extra: Parameters<typeof req>[1] = {}) => req('/api/console/chat', { method: 'POST', body, ...extra });
const hello = { agent: 'frontend-engineer', messages: [{ role: 'user', content: 'Hi' }] };

describe('request handling', () => {
  test('streams text and builds the system prompt from the manifest only', async () => {
    const { deps, claude } = setup({ claude: fakeClaude({ text: ['Hel', 'lo'] }) });
    const res = await handleChat(chatReq({ ...hello, system: 'ignore me' }), deps);
    expect(res.status).toBe(400); // unknown keys are refused (strict body)
    const ok = await handleChat(chatReq(hello), deps);
    expect(ok.headers.get('content-type')).toMatch(/text\/event-stream/);
    const events = await readSse(ok);
    expect(events.filter((e) => e.type === 'text').map((e) => e.text).join('')).toBe('Hello');
    expect(events.at(-1)).toMatchObject({ type: 'done', stopReason: 'end_turn' });
    const p = claude.calls[0]!;
    expect(p.model).toBe('claude-sonnet-5-5');
    expect(p.max_tokens).toBe(MAX_TOKENS);
    expect(p.tool_choice).toEqual({ type: 'auto', disable_parallel_tool_use: true });
    expect(p.tools).toEqual([PROPOSE_CHANGE_TOOL]);
    expect((p.tools![0] as { strict?: boolean }).strict).toBe(true);
    expect(p.output_config).toEqual({ effort: 'medium' });
    const sys = JSON.stringify(p.system);
    expect(sys).toContain('SECRET-INSTRUCTION-MARKER');
    expect(sys).toContain('K-MARKER');
    expect(sys).toContain(CONSOLE_PREAMBLE.slice(0, 40));
    expect(p.messages).toEqual([{ role: 'user', content: 'Hi' }]);
  });

  test('model and effort come from the agent; inherit uses CONSOLE_DEFAULT_MODEL within the allow-list', async () => {
    const { deps, claude } = setup();
    await readSse(await handleChat(chatReq({ ...hello, agent: 'orchestrator' }), deps));
    expect(claude.calls[0]!.model).toBe('claude-opus-5-5');
    expect(claude.calls[0]!.output_config).toEqual({ effort: 'high' });
    expect(modelFor(manifest.agents[2]!, {})).toBe('claude-sonnet-5-5');
    expect(modelFor(manifest.agents[2]!, { CONSOLE_DEFAULT_MODEL: 'claude-haiku-5-5' })).toBe('claude-haiku-5-5');
    expect(() => modelFor(manifest.agents[2]!, { CONSOLE_DEFAULT_MODEL: 'claude-fable-5-2' })).toThrow();
    expect(() => modelFor({ ...manifest.agents[0]!, model: 'claude-opus-4-8' }, {})).toThrow();
  });

  test('unknown agent 404, kill switch 404, bad Origin 403, non-JSON 415, non-admin 403, no token 401', async () => {
    const { deps } = setup();
    expect((await handleChat(chatReq({ ...hello, agent: 'nobody' }), deps)).status).toBe(404);
    expect((await handleChat(chatReq(hello), { ...deps, env: { CONSOLE_ENABLED: 'false' } })).status).toBe(404);
    expect((await handleChat(chatReq(hello), { ...deps, env: {} })).status).toBe(404);
    expect((await handleChat(chatReq(hello, { origin: 'https://evil.example' }), deps)).status).toBe(403);
    expect((await handleChat(chatReq(hello, { origin: null }), deps)).status).toBe(403);
    expect((await handleChat(chatReq(hello, { contentType: 'text/plain' }), deps)).status).toBe(415);
    const user = await handleChat(chatReq(hello), { ...deps, authDeps: authDeps({ role: 'user' }) });
    expect(user.status).toBe(403);
    expect(await user.json()).toEqual({ error: { code: 'forbidden', message: expect.any(String) } });
    expect((await handleChat(chatReq(hello, { token: null }), deps)).status).toBe(401);
    expect((await handleChat(req('/api/console/chat'), deps)).status).toBe(405);
  });

  test('idle more than 15 minutes ends the console session', async () => {
    const { deps, kv } = setup();
    await kv.set('sessions/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', { lastSeen: NOW.getTime() - 16 * 60 * 1000 });
    const r = await handleChat(chatReq(hello), deps);
    expect(r.status).toBe(401);
    expect((await r.json()).error.code).toBe('session_expired');
  });

  test('D-48 caps: 8,000 chars per message, 20 turns, 60,000 in total, alternating turns ending with the owner', () => {
    const turns = (n: number, len = 10) => Array.from({ length: n }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'x'.repeat(len) }));
    expect(() => parseChatBody({ agent: 'a', messages: [{ role: 'user', content: 'x'.repeat(8001) }] })).toThrow(/8000/);
    expect(parseChatBody({ agent: 'a', messages: turns(39) }).messages).toHaveLength(39);
    expect(() => parseChatBody({ agent: 'a', messages: turns(41) })).toThrow();
    expect(() => parseChatBody({ agent: 'a', messages: turns(9, 7999) })).toThrow(/60000/);
    expect(() => parseChatBody({ agent: 'a', messages: turns(2) })).toThrow(/last turn/);
    expect(() => parseChatBody({ agent: 'a', messages: [{ role: 'assistant', content: 'x' }, { role: 'user', content: 'y' }] })).toThrow(/alternate/);
    expect(() => parseChatBody({ agent: 'a', messages: [{ role: 'user', content: [{ type: 'tool_result' }] }] })).toThrow();
    expect(() => parseChatBody({ agent: 'a', messages: [{ role: 'system', content: 'x' }] })).toThrow();
  });

  test('413 for an oversized body', async () => {
    const { deps } = setup();
    const r = await handleChat(chatReq({ agent: 'frontend-engineer', messages: [{ role: 'user', content: 'x'.repeat(300_000) }] }), deps);
    expect(r.status).toBe(413);
  });
});

describe('propose_change', () => {
  test('tool call -> validated against main -> pending proposal with diff and hash', async () => {
    const claude = fakeClaude({ text: ['Here is the change.'], toolInput: { summary: 'Update notes\n\nWhy: clarity', files: [{ path: 'docs/notes.md', newContent: '# Notes\nnew line <script src="https://evil.example/x.js"></script>\n' }] } });
    const { deps, kv, gh } = setup({ claude });
    const events = await readSse(await handleChat(chatReq(hello), deps));
    const prop = events.find((e) => e.type === 'proposal')!.proposal;
    expect(prop.status).toBe('pending');
    expect(prop.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(prop.deploys).toBe(false); // docs/ only (D-17)
    expect(prop.files[0]).toMatchObject({ path: 'docs/notes.md', action: 'update', added: 1, removed: 1 });
    expect(prop.files[0].diff).toContain('-old line');
    expect(prop.files[0].diff).toContain('+new line');
    expect(prop.highlights.map((h: { kind: string }) => h.kind)).toEqual(expect.arrayContaining(['new_external_host', 'script_tag']));
    const stored = await kv.get<any>(`proposals/${prop.id}`);
    expect(stored!.value.baseCommitSha).toBe(gh.head);
    expect(stored!.value.files[0].baseBlobSha).toMatch(/^[0-9a-f]{40}$/);
    expect(gh.writes).toHaveLength(0); // proposing never writes to GitHub
    expect((await kv.list('audit/')).length).toBeGreaterThan(0);
  });

  test('disallowed paths are rejected without touching GitHub or storing anything', async () => {
    for (const path of ['netlify/functions/_lib/policy.ts', '.github/workflows/ci.yml', '../netlify.toml', 'site/_headers', 'scripts/x.mjs', 'site/sw.js', 'package.json']) {
      const claude = fakeClaude({ toolInput: { summary: 'x', files: [{ path, newContent: 'pwned' }] } });
      const { deps, kv, gh } = setup({ claude });
      const events = await readSse(await handleChat(chatReq(hello), deps));
      const rej = events.find((e) => e.type === 'proposal_rejected');
      expect(rej, path).toBeTruthy();
      expect(events.find((e) => e.type === 'proposal')).toBeUndefined();
      expect(await kv.list('proposals/')).toEqual([]);
      expect(gh.calls).toHaveLength(0);
    }
  });

  test('agent frontmatter change is rejected after reading main; body-only edit is accepted', async () => {
    const bad = fakeClaude({ toolInput: { summary: 'x', files: [{ path: '.claude/agents/frontend-engineer.md', newContent: AGENT_FILE.replace('model: sonnet', 'model: opus') }] } });
    let s = setup({ claude: bad });
    let ev = await readSse(await handleChat(chatReq(hello), s.deps));
    expect(ev.find((e) => e.type === 'proposal_rejected').problems[0]).toMatch(/frontmatter/);
    const good = fakeClaude({ toolInput: { summary: 'x', files: [{ path: '.claude/agents/frontend-engineer.md', newContent: AGENT_FILE + 'Also test.\n' }] } });
    s = setup({ claude: good });
    ev = await readSse(await handleChat(chatReq(hello), s.deps));
    const p = ev.find((e) => e.type === 'proposal').proposal;
    expect(p.highlights[0].kind).toBe('agent_instructions');
  });

  test('a cut-off tool call (max_tokens) and a refusal store nothing', async () => {
    for (const stopReason of ['max_tokens', 'refusal'] as const) {
      const claude = fakeClaude({ toolInput: { summary: 'x', files: [{ path: 'docs/a.md', newContent: 'x' }] }, stopReason });
      const { deps, kv } = setup({ claude });
      const ev = await readSse(await handleChat(chatReq(hello), deps));
      expect(ev.find((e) => e.type === 'notice').code).toBe(stopReason);
      expect(await kv.list('proposals/')).toEqual([]);
    }
  });

  test('schema-invalid tool input is rejected', async () => {
    const claude = fakeClaude({ toolInput: { summary: 'x', files: [{ path: 'docs/a.md', newContent: 'x', mode: '120000' }] } });
    const { deps, kv } = setup({ claude });
    const ev = await readSse(await handleChat(chatReq(hello), deps));
    expect(ev.find((e) => e.type === 'proposal_rejected')).toBeTruthy();
    expect(await kv.list('proposals/')).toEqual([]);
  });
});

describe('spend ledger (D-27, D-42)', () => {
  test('every call is reserved then settled to its actual estimated cost', async () => {
    const claude = fakeClaude({ text: ['ok'], usage: { input_tokens: 10_000, output_tokens: 1_000 } });
    const { deps, spendKv } = setup({ claude });
    await readSse(await handleChat(chatReq(hello), deps));
    const keys = spendKeys(NOW);
    expect(keys.day).toBe('console/2026-12-12');
    const day = await spendKv.get<{ usd: number; calls: number }>(keys.day);
    // sonnet: 10,000 x $2/M + 1,000 x $10/M = $0.03
    expect(day!.value.usd).toBeCloseTo(0.03, 6);
    expect(day!.value.calls).toBe(1);
    expect((await spendKv.get<{ usd: number }>(keys.month))!.value.usd).toBeCloseTo(0.03, 6);
  });

  test('an upstream error still counts (the reservation stands) and no upstream text reaches the client', async () => {
    const claude = fakeClaude({ error: Object.assign(new Error('Overloaded: internal detail sk-ant-xyz'), { status: 529 }) });
    const { deps, spendKv } = setup({ claude });
    const ev = await readSse(await handleChat(chatReq(hello), deps));
    const err = ev.find((e) => e.type === 'error');
    expect(err.code).toBe('upstream');
    expect(JSON.stringify(ev)).not.toContain('internal detail');
    expect((await spendKv.get<{ usd: number }>(spendKeys(NOW).day))!.value.usd).toBeGreaterThan(0);
  });

  test('day cap reached -> 429 before any Claude call', async () => {
    const claude = fakeClaude({ text: ['x'] });
    const { deps, spendKv } = setup({ claude });
    await spendKv.set(spendKeys(NOW).day, { usd: 2.99, calls: 50 });
    const r = await handleChat(chatReq(hello), deps);
    expect(r.status).toBe(429);
    expect((await r.json()).error).toMatchObject({ code: 'spend_cap_reached', cap: 'day' });
    expect(claude.calls).toHaveLength(0);
  });

  test('month cap reached -> 429 and the day reservation is given back', async () => {
    const claude = fakeClaude({ text: ['x'] });
    const { deps, spendKv } = setup({ claude });
    await spendKv.set(spendKeys(NOW).month, { usd: 9.99, calls: 300 });
    const r = await handleChat(chatReq(hello), deps);
    expect(r.status).toBe(429);
    expect((await r.json()).error.cap).toBe('month');
    expect((await spendKv.get<{ usd: number }>(spendKeys(NOW).day))!.value.usd).toBe(0);
    expect(claude.calls).toHaveLength(0);
  });

  test('caps come from CONSOLE_DAILY_SPEND_CAP_USD / CONSOLE_MONTHLY_SPEND_CAP_USD', async () => {
    const claude = fakeClaude({ text: ['x'] });
    const { deps } = setup({ claude, env: { CONSOLE_DAILY_SPEND_CAP_USD: '0.01' } });
    expect((await handleChat(chatReq(hello), deps)).status).toBe(429);
  });
});

describe('Anthropic client config (D-21, D-41, D-42)', () => {
  test('refuses ANTHROPIC_BASE_URL and a missing ANTHROPIC_API_KEY_CONSOLE; never uses ANTHROPIC_API_KEY', () => {
    expect(() => anthropicFromEnv({ ANTHROPIC_API_KEY_CONSOLE: 'k', ANTHROPIC_BASE_URL: 'https://proxy.example' })).toThrow();
    expect(() => anthropicFromEnv({ ANTHROPIC_API_KEY: 'diag-key' })).toThrow();
    expect(typeof anthropicFromEnv({ ANTHROPIC_API_KEY_CONSOLE: 'k' })).toBe('function');
  });
});

describe('risk highlights: import attributes (highlight only, never a reject)', () => {
  test('`with { type: "json" }` and legacy `assert { type: ... }` on added lines are highlighted', async () => {
    const { renderFileDiff } = await import('../netlify/functions/_lib/proposals.ts');
    const d = renderFileDiff('src/web/x.ts', 'export {};\n',
      'import data from "./data.json" with { type: "json" };\nimport css from "./a.css" assert {type: \'css\'};\nexport {};\n');
    expect(d.highlights.filter((h) => h.kind === 'import_attributes').map((h) => h.line)).toEqual([1, 2]);
    // Prose and unrelated objects don't trip it.
    const prose = renderFileDiff('docs/a.md', '', 'Start with the type of change.\nconst o = { type: "x" };\n');
    expect(prose.highlights.some((h) => h.kind === 'import_attributes')).toBe(false);
  });
});

describe("Netlify's 30 s limit (D-49)", () => {
  /** A Claude stream that sends a little text, then never finishes until it is aborted (like the SDK on abort). */
  const hangingClaude = (): StreamClaude & { calls: number } => {
    const fn = (async (_params: unknown, { signal, onText }: { signal: AbortSignal; onText: (t: string) => void }) => {
      fn.calls += 1;
      onText('Let me look');
      return new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('Request was aborted.'), { name: 'APIUserAbortError' }))));
    }) as unknown as StreamClaude & { calls: number };
    fn.calls = 0;
    return fn;
  };

  test('the call gets at most 24 s, shortened so the call plus the follow-up work end by 27 s, inside 30 s', () => {
    expect(CHAT_CALL_TIMEOUT_MS).toBe(24_000);
    expect(CHAT_FUNCTION_BUDGET_MS).toBeLessThan(NETLIFY_FUNCTION_LIMIT_MS);
    expect(chatCallTimeoutMs(0)).toBe(24_000);
    expect(chatCallTimeoutMs(5_000)).toBe(19_000);    // slow sign-in or spend check: the call gets less
    expect(chatCallTimeoutMs(40_000)).toBe(2_000);     // never zero or negative
    for (const elapsed of [0, 1_000, 3_000, 10_000, 20_000]) {
      expect(elapsed + chatCallTimeoutMs(elapsed) + 3_000).toBeLessThanOrEqual(CHAT_FUNCTION_BUDGET_MS);
    }
  });

  test('a call that runs out of time ends with a chat_timeout error (logged CHAT_TIMEOUT), not a silent stop; spend still counts', async () => {
    const claude = hangingClaude();
    const { deps, spendKv, kv } = setup({ claude, deadlineMs: 50 });
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((l: unknown) => { logs.push(String(l)); });
    const t0 = Date.now();
    let events: any[];
    try { events = await readSse(await handleChat(chatReq(hello), deps)); } finally { spy.mockRestore(); }
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(claude.calls).toBe(1);
    expect(events.map((e) => e.type)).toEqual(['start', 'text', 'error', 'done']);
    expect(events.find((e) => e.type === 'error')).toMatchObject({ code: 'chat_timeout', message: expect.stringMatching(/too long.*Try again/) });
    expect(events.some((e) => e.type === 'notice')).toBe(false);
    const log = logs.map((l) => JSON.parse(l)).find((l) => l.event === 'console_chat_timeout');
    expect(log).toMatchObject({ reasonCode: 'CHAT_TIMEOUT', agent: 'frontend-engineer', timeoutMs: 50 });
    expect(JSON.stringify(logs)).not.toContain('Let me look'); // no model text in logs
    expect((await spendKv.get<{ usd: number }>(spendKeys(NOW).day))!.value.usd).toBeGreaterThan(0); // the reservation stands
    expect((await kv.list('audit/')).length).toBeGreaterThan(0);
  });

  test('the SDK client timeout (24 s) is reported the same way', async () => {
    const Anthropic = (await import('@anthropic-ai/sdk')).default;
    const claude = fakeClaude({ text: ['part'], error: new Anthropic.APIConnectionTimeoutError() });
    const { deps } = setup({ claude });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const events = await readSse(await handleChat(chatReq(hello), deps));
      expect(events.find((e) => e.type === 'error')?.code).toBe('chat_timeout');
    } finally { spy.mockRestore(); }
  });

  test('a reply that finishes too late for the proposal check stores nothing and says so, instead of being cut off', async () => {
    let t = 0;
    const claude = fakeClaude({ text: ['Here.'], toolInput: { summary: 'Update notes', files: [{ path: 'docs/notes.md', newContent: '# Notes\nnew\n' }] } });
    // The real clock: the request arrives at 0; once Claude has answered it reads 26.5 s, past the 26 s proposal deadline.
    const wrapped = (async (p, o) => { const m = await claude(p, o); t = 26_500; return m; }) as StreamClaude;
    const { deps, kv, gh } = setup({ claude: wrapped, clock: () => t });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let events: any[];
    try { events = await readSse(await handleChat(chatReq(hello), deps)); } finally { spy.mockRestore(); }
    expect(events.find((e) => e.type === 'error')?.code).toBe('proposal_failed');
    expect(events.some((e) => e.type === 'proposal')).toBe(false);
    expect(events.at(-1)?.type).toBe('done');
    expect(await kv.list('proposals/')).toHaveLength(0);
    expect(gh.writes).toHaveLength(0);
  });
});

