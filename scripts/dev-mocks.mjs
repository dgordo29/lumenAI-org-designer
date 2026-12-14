// Local-dev mocks for scripts/dev-server.mjs (owner: software-architect). Never imported by functions or the site.
// - A mock Supabase (Auth + the few PostgREST calls we make) served by the dev server at /auth/v1/* and /rest/v1/* on its own origin.
//   Tokens are real ES256 JWTs signed by a key generated at start-up and published at the mock JWKS URL,
//   so _lib/auth.ts verifies them through supabase-js getClaims exactly as in production.
// - A fetch interceptor for api.anthropic.com (canned crew outputs from tests/fixtures/dev/claude/step-N.json,
//   a short streamed reply for console chat) and api.github.com (refused). No real API is ever called.
import { webcrypto, createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const subtle = webcrypto.subtle;
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const jsonRes = (status, body, headers = {}) => new Response(body === undefined ? null : JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', ...headers },
});

/**
 * Dev accounts. Any password works locally.
 * owner-stale@ is a super_admin whose token always says it signed in 20 minutes ago (amr timestamp),
 * so chat works but Approve returns 401 reauth_required (D-40: sign-in within 15 minutes). Signing in
 * again as owner-stale@ is stale again by design; finish the flow by signing in as owner@ instead.
 */
export const DEV_USERS = {
  'owner@lumenai.test': { role: 'super_admin' },
  'user@lumenai.test': { role: 'user' },
  'owner-stale@lumenai.test': { role: 'super_admin', signInAgeS: 20 * 60 },
};
const uuidFor = (email) => {
  const h = createHash('sha256').update(`lumenai-dev:${email}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

export async function createSupabaseMock({ baseUrl, now = () => Date.now() }) {
  const kid = `dev-${randomUUID().slice(0, 8)}`;
  const { publicKey, privateKey } = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = { ...(await subtle.exportKey('jwk', publicKey)), kid, alg: 'ES256', use: 'sig', key_ops: ['verify'] };
  const users = new Map();    // id -> { id, email, role, signedInAt }
  const refresh = new Map();  // refresh token -> user id
  const runs = [];            // { user_id, run_id, run_day, status }

  const easternDay = (d = new Date(now())) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(d);

  async function sign(user, amrMethod = 'password') {
    const iat = Math.floor(now() / 1000);
    const payload = {
      iss: `${baseUrl}/auth/v1`, sub: user.id, aud: 'authenticated', role: 'authenticated', exp: iat + 3600, iat,
      email: user.email, is_anonymous: false, session_id: user.sessionId, aal: 'aal1',
      amr: [{ method: amrMethod, timestamp: user.signedInAt }],
      app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {},
    };
    const head = b64u(JSON.stringify({ alg: 'ES256', kid, typ: 'JWT' }));
    const body = b64u(JSON.stringify(payload));
    const sig = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, Buffer.from(`${head}.${body}`));
    return `${head}.${body}.${b64u(sig)}`;
  }
  async function session(user) {
    const rt = randomUUID();
    refresh.set(rt, user.id);
    const access = await sign(user);
    const exp = Math.floor(now() / 1000) + 3600;
    return { access_token: access, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: rt, user: publicUser(user) };
  }
  const publicUser = (u) => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: new Date(0).toISOString(),
    app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, identities: [], created_at: new Date(0).toISOString(), is_anonymous: false });
  function signIn(email) {
    const e = String(email ?? '').trim().toLowerCase();
    if (!e.includes('@')) return null;
    const id = uuidFor(e);
    const signedInAt = Math.floor(now() / 1000) - (DEV_USERS[e]?.signInAgeS ?? 0); // owner-stale@: an old amr sign-in time
    const user = { id, email: e, role: DEV_USERS[e]?.role ?? 'user', signedInAt, sessionId: randomUUID() };
    users.set(id, user);
    return user;
  }
  function userFromBearer(req) {
    const tok = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    try {
      const payload = JSON.parse(Buffer.from(tok.split('.')[1] ?? '', 'base64url').toString());
      return users.get(payload.sub) ?? null;
    } catch { return null; }
  }

  /** Handles a mock Supabase request (/auth/v1/..., /rest/v1/...). */
  async function handle(req, subPath) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
      'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' } });
    const body = req.method === 'GET' || req.method === 'HEAD' ? {} : await req.json().catch(() => ({}));

    if (subPath === '/auth/v1/.well-known/jwks.json') return jsonRes(200, { keys: [jwk] });
    if (subPath === '/auth/v1/token') {
      const grant = url.searchParams.get('grant_type');
      if (grant === 'password') {
        const user = signIn(body.email);
        if (!user || !body.password) return jsonRes(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
        return jsonRes(200, await session(user));
      }
      if (grant === 'refresh_token') {
        const id = refresh.get(body.refresh_token);
        const user = id && users.get(id);
        if (!user) return jsonRes(400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
        refresh.delete(body.refresh_token);
        return jsonRes(200, await session(user)); // amr keeps the original sign-in time (D-40)
      }
      return jsonRes(400, { code: 400, error_code: 'unsupported_grant_type', msg: 'Not supported in local dev' });
    }
    if (subPath === '/auth/v1/signup') {
      const user = signIn(body.email);
      if (!user) return jsonRes(400, { code: 400, error_code: 'validation_failed', msg: 'Email is invalid' });
      return jsonRes(200, await session(user));
    }
    if (subPath === '/auth/v1/logout') return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*' } });
    if (subPath === '/auth/v1/recover' || subPath === '/auth/v1/otp') return jsonRes(200, {});
    if (subPath === '/auth/v1/user') {
      const user = userFromBearer(req);
      return user ? jsonRes(200, publicUser(user)) : jsonRes(401, { code: 401, error_code: 'bad_jwt', msg: 'invalid JWT' });
    }
    if (subPath === '/auth/v1/authorize') return jsonRes(400, { msg: 'Continue with Google is not available in local dev. Use owner@lumenai.test or user@lumenai.test with any password.' });

    // PostgREST
    if (subPath === '/rest/v1/profiles') {
      const user = userFromBearer(req);
      const id = (url.searchParams.get('id') ?? '').replace(/^eq\./, '');
      const rows = user && user.id === id ? [{ role: user.role }] : []; // RLS: only your own row
      if ((req.headers.get('accept') ?? '').includes('vnd.pgrst.object')) {
        return rows.length ? jsonRes(200, rows[0]) : jsonRes(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' });
      }
      return jsonRes(200, rows);
    }
    if (subPath === '/rest/v1/diagnostic_runs') {
      const user = userFromBearer(req);
      return jsonRes(200, user ? runs.filter((r) => r.user_id === user.id && r.run_day === easternDay()).map((r) => ({ status: r.status, run_day: r.run_day })) : []);
    }
    if (subPath === '/rest/v1/rpc/claim_diagnostic_run') {
      const day = easternDay();
      if (runs.some((r) => r.run_id === body.p_run_id)) return jsonRes(409, { code: '23505', message: 'duplicate key' });
      const live = runs.filter((r) => r.run_day === day && r.status !== 'refunded');
      const userRuns = live.filter((r) => r.user_id === body.p_user_id).length;
      let reason = 'ok';
      if (userRuns >= body.p_user_limit) reason = 'user_daily_limit';
      else if (live.length >= body.p_global_limit) reason = 'global_daily_limit';
      if (reason === 'ok') runs.push({ user_id: body.p_user_id, run_id: body.p_run_id, run_day: day, status: 'running' });
      return jsonRes(200, [{ allowed: reason === 'ok', reason, user_runs: userRuns + (reason === 'ok' ? 1 : 0), global_runs: live.length + (reason === 'ok' ? 1 : 0), run_day: day }]);
    }
    if (subPath === '/rest/v1/rpc/finish_diagnostic_run' || subPath === '/rest/v1/rpc/refund_diagnostic_run') {
      const run = runs.find((r) => r.run_id === body.p_run_id);
      if (!run) return jsonRes(200, false);
      // Same guard as supabase/migrations/20261212120300_run_ledger_functions.sql: finish only moves a run that is still 'running',
      // so finish after refund (the order failRun uses) cannot undo the refund.
      if (!subPath.endsWith('refund_diagnostic_run') && run.status !== 'running') return jsonRes(200, false);
      run.status = subPath.endsWith('refund_diagnostic_run') ? 'refunded' : String(body.p_status ?? 'complete');
      return jsonRes(200, true);
    }
    return jsonRes(404, { message: `mock Supabase: no route for ${req.method} ${subPath}` });
  }

  return { handle, sign, signIn, users, runs };
}

// ---------- Anthropic and GitHub ----------
/** Which crew step a structured-output request is for, from its schema's top-level required keys. */
export function detectStep(body) {
  const req = body?.output_config?.format?.schema?.required ?? [];
  if (req.includes('processes') || req.includes('taskAssessments')) return 1;
  if (req.includes('ownerTitle') || (req.includes('roles') && !req.includes('roleEstimates'))) return 2;
  if (req.includes('roleConnectors')) return 3;
  if (req.includes('gates') || req.includes('roleRisks')) return 4; // step 4 is two calls (D-51)
  if (req.includes('roleEstimates')) return 5;
  return null;
}

/** Step 1 is two calls (D-49): the task list, then the assessment. Which one a request is, from its schema. */
export function step1Part(body) {
  const req = body?.output_config?.format?.schema?.required ?? [];
  if (req.includes('taskAssessments')) return 'assessment';
  if (req.includes('processes') && !req.includes('assumptions')) return 'inventory';
  return null;
}

/** Step 4 is two calls (D-51): the gates, then risks and pilot steps. Which one a request is, from its schema. */
export function step4Part(body) {
  const req = body?.output_config?.format?.schema?.required ?? [];
  if (req.includes('gates') && !req.includes('roleRisks')) return 'gates';
  if (req.includes('roleRisks') && !req.includes('gates')) return 'plan';
  return null;
}

/** The half of a full step 4 fixture (schema v2) that answers one of step 4's two calls. */
export function splitStep4Fixture(out, part) {
  return part === 'gates'
    ? { schemaVersion: '2-gates', gates: out.gates }
    : { schemaVersion: '2-plan', roleRisks: out.roleRisks, pilotSuggestions: out.pilotSuggestions };
}

const FLAG_FIELDS = {
  customer_facing: 'customerFacing', moves_money: 'movesMoney', sends_external_messages: 'sendsExternalMessages',
  legal_or_tax: 'legalOrTax', personal_data: 'personalData', publishes_public_content: 'publishesPublicContent',
};

/** The half of a full step 1 fixture (schema v2) that answers one of step 1's two calls. */
export function splitStep1Fixture(out, part) {
  if (part === 'inventory') {
    return {
      schemaVersion: '2-inventory', business: out.business, inputFlags: out.inputFlags,
      processes: out.processes.map((p) => ({ id: p.id, name: p.name, description: p.description, currentOwner: p.currentOwner,
        tasks: p.tasks.map((t) => ({ id: t.id, name: t.name, description: t.description, frequency: t.frequency,
          occurrencesPerMonth: t.occurrencesPerMonth, minutesPerOccurrence: t.minutesPerOccurrence, systemsMentioned: t.systemsMentioned })) })),
    };
  }
  return {
    schemaVersion: '2-assessment',
    taskAssessments: out.processes.flatMap((p) => p.tasks.map((t) => ({
      taskId: t.id, flags: Object.keys(FLAG_FIELDS).filter((f) => t[FLAG_FIELDS[f]] === true), readiness: t.readiness,
    }))),
    assumptions: out.assumptions, gaps: out.gaps,
  };
}

function sse(events) {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(ctrl) {
      for (const [event, data] of events) ctrl.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      ctrl.close();
    },
  });
}

/**
 * Wraps a fetch so calls to api.anthropic.com and api.github.com never leave the machine.
 * fixturesDir holds step-1.json ... step-5.json (crew outputs that pass the crew schemas).
 */
/** Last owner turn of a console chat request, as plain text. */
function lastUserText(body) {
  const m = [...(body?.messages ?? [])].reverse().find((x) => x.role === 'user');
  if (!m) return '';
  return typeof m.content === 'string' ? m.content : (m.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join(' ');
}

/**
 * Console chat trigger words (dev only). A last owner message containing the word "propose" makes the mock
 * reply with a propose_change tool_use block; the next word picks the case:
 *   "propose"             update site/content/copy.json (console.intro gets a dev suffix) -> deploying proposal
 *   "propose docs"        update docs/README.md (appends an HTML comment)                 -> docs-only, no deploy (D-17)
 *   "propose netlify"     edit netlify.toml                                                -> refused by the path guard
 *   "propose frontmatter" change the frontmatter of .claude/agents/frontend-engineer.md   -> refused (D-32 body only)
 * readRepoFile(path) returns the file's current text on mock main (the dev GitHub mock), so every proposal
 * is a real change against the current head; without it the default case creates a new docs/ file.
 */
export async function mockProposalInput(text, readRepoFile, n) {
  const t = text.toLowerCase();
  const read = async (p) => (readRepoFile ? await readRepoFile(p) : null);
  // QA test hooks (tests/e2e/05-console.spec.mjs): "propose path:<repo path>" appends a comment to that file; "propose import-type" /
  // "propose import-runtime" add a type-only / a runtime import of a netlify/functions file to a src/web module (W3-11).
  const pathHook = /\bpath:(\S+)/.exec(text);
  if (pathHook) {
    const p = pathHook[1];
    const cur = (await read(p)) ?? '';
    return { summary: `Dev mock (QA hook): append a comment to ${p}`, files: [{ path: p, newContent: `${cur}${cur.endsWith('\n') || !cur ? '' : '\n'}// dev mock edit #${n}\n` }] };
  }
  if (/\bimport-(type|runtime)\b/.test(t)) {
    const p = 'src/web/lib/api.ts';
    const cur = (await read(p)) ?? '';
    const line = /import-type/.test(t)
      ? "import type { ApiError } from '../../../netlify/functions/_lib/contracts.ts';\n"
      : "import { json } from '../../../netlify/functions/_lib/http.ts';\n";
    return { summary: `Dev mock (QA hook): ${/import-type/.test(t) ? 'type-only' : 'runtime'} import of a netlify/functions file`, files: [{ path: p, newContent: line + cur }] };
  }
  if (/\bnetlify\b/.test(t)) {
    return { summary: 'Dev mock: try to change netlify.toml (the path guard must refuse this)', files: [{ path: 'netlify.toml', newContent: '# dev mock edit\n' }] };
  }
  if (/\bfrontmatter\b/.test(t)) {
    const p = '.claude/agents/frontend-engineer.md';
    const cur = (await read(p)) ?? '---\nname: frontend-engineer\n---\n\nBody\n';
    return { summary: 'Dev mock: change an agent\'s frontmatter (D-32 must refuse this)', files: [{ path: p, newContent: cur.replace(/^---\n/, '---\nx-dev-mock: true\n') }] };
  }
  if (/\bdocs?\b/.test(t)) {
    const p = 'docs/README.md'; // not doc 04/05: their prose quotes netlify/functions imports, which the guard refuses
    const cur = await read(p);
    if (cur !== null) {
      return { summary: `Dev mock: add a note to the docs index (#${n})\n\nDocs-only change, so no deploy runs (D-17).`,
        files: [{ path: p, newContent: `${cur}${cur.endsWith('\n') ? '' : '\n'}\n<!-- Local dev mock edit #${n}. -->\n` }] };
    }
  }
  const p = 'site/content/copy.json';
  const cur = await read(p);
  if (cur) {
    try {
      const intro = JSON.parse(cur)?.console?.intro;
      if (typeof intro === 'string') {
        const next = cur.replace(JSON.stringify(intro), JSON.stringify(`${intro.replace(/ \(Local dev edit #\d+\.\)$/, '')} (Local dev edit #${n}.)`));
        JSON.parse(next); // still valid JSON
        if (next !== cur) return { summary: `Dev mock: tweak the Agents page intro (#${n})\n\nChanges one string in site/content/copy.json.`, files: [{ path: p, newContent: next }] };
      }
    } catch { /* fall through to the new-file case */ }
  }
  return { summary: `Dev mock: add a scratch note (#${n})`, files: [{ path: `docs/dev-mock-note-${n}.md`, newContent: `# Dev mock note ${n}\n\nCreated by the local dev Claude mock.\n` }] };
}

export function createFetchInterceptor(realFetch, { fixturesDir, delayMs = 600, log = console.log, readRepoFile = null }) {
  let proposals = 0;
  return async function devFetch(input, init) {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
    if (url.hostname === 'api.github.com') {
      log(`[mock] GitHub ${url.pathname}: refused (no GitHub calls in local dev)`);
      return jsonRes(503, { message: 'GitHub is not available in local dev (mock).' });
    }
    if (url.hostname !== 'api.anthropic.com') return realFetch(input, init);

    const raw = init?.body ?? (input instanceof Request ? await input.text() : '');
    const body = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw));
    await new Promise((r) => setTimeout(r, delayMs));
    const usage = { input_tokens: 1500, output_tokens: 900, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
    const id = `msg_dev_${randomUUID().replaceAll('-', '').slice(0, 20)}`;

    if (body.stream && /\bpropose\b/i.test(lastUserText(body))) {
      const input = await mockProposalInput(lastUserText(body), readRepoFile, ++proposals);
      const text = `(Local dev mock from ${body.model}.) Here is a proposal for ${input.files.map((f) => f.path).join(', ')}.`;
      const inputJson = JSON.stringify(input);
      const parts = [inputJson.slice(0, 20), inputJson.slice(20, Math.ceil(inputJson.length / 2)), inputJson.slice(Math.ceil(inputJson.length / 2))];
      log(`[mock] Claude stream ${body.model}: propose_change ${input.files.map((f) => f.path).join(', ')}`);
      return new Response(sse([
        ['message_start', { type: 'message_start', message: { id, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { ...usage, output_tokens: 1 } } }],
        ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
        ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }],
        ['content_block_stop', { type: 'content_block_stop', index: 0 }],
        ['content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: `toolu_dev_${randomUUID().replaceAll('-', '').slice(0, 20)}`, name: 'propose_change', input: {} } }],
        ['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '' } }],
        ...parts.map((p) => ['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: p } }]),
        ['content_block_stop', { type: 'content_block_stop', index: 1 }],
        ['message_delta', { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 120 } }],
        ['message_stop', { type: 'message_stop' }],
      ]), { status: 200, headers: { 'content-type': 'text/event-stream', 'request-id': id } });
    }

    if (body.stream) {
      const text = `(Local dev mock reply from ${body.model}. No Claude API call was made. Say "propose" for a sample proposal.)`;
      log(`[mock] Claude stream ${body.model}`);
      return new Response(sse([
        ['message_start', { type: 'message_start', message: { id, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { ...usage, output_tokens: 1 } } }],
        ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
        ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }],
        ['content_block_stop', { type: 'content_block_stop', index: 0 }],
        ['message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 40 } }],
        ['message_stop', { type: 'message_stop' }],
      ]), { status: 200, headers: { 'content-type': 'text/event-stream', 'request-id': id } });
    }

    const step = detectStep(body);
    if (!step) return jsonRes(400, { type: 'error', error: { type: 'invalid_request_error', message: 'dev mock: unknown request shape' } }, { 'request-id': id });
    let text;
    try {
      const fixture = JSON.parse(await readFile(path.join(fixturesDir, `step-${step}.json`), 'utf8'));
      const part = step === 1 ? step1Part(body) : step === 4 ? step4Part(body) : null;
      text = JSON.stringify(!part ? fixture : step === 1 ? splitStep1Fixture(fixture, part) : splitStep4Fixture(fixture, part));
    } catch {
      log(`[mock] Claude step ${step}: no fixture at ${path.join(fixturesDir, `step-${step}.json`)}`);
      return jsonRes(500, { type: 'error', error: { type: 'api_error', message: `dev mock: missing fixture step-${step}.json` } }, { 'request-id': id });
    }
    const partName = step === 1 ? step1Part(body) : step === 4 ? step4Part(body) : null;
    log(`[mock] Claude step ${step}${partName ? ` ${partName}` : ''} (${body.model})`);
    return jsonRes(200, { id, type: 'message', role: 'assistant', model: body.model, content: [{ type: 'text', text }],
      stop_reason: 'end_turn', stop_sequence: null, stop_details: null, usage }, { 'request-id': id });
  };
}
