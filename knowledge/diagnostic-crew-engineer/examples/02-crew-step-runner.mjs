// 02-crew-step-runner.mjs
//
// What it shows: one crew step as a single bounded Claude call, the way crew/*.md and D-08/D-09
// describe it. Dependency-free; the Anthropic client and the schema validator are injected, so the
// same code runs with the real SDK in a Netlify Function and with a mock in tests.
//
// Why it's good (each point is from the official docs, see ../docs/):
//  - Structured outputs via output_config.format {type:"json_schema", schema} (never forced
//    tool_choice, which is a 400 on Sonnet 5.5) and effort via output_config.effort.
//  - Checks stop_reason BEFORE reading output: "refusal" (HTTP 200, content may not match the
//    schema, stop_details.category says why) and "max_tokens" (treated as failed even if the
//    text parses, as the Sonnet 5.5 prompting guide recommends) are resumable errors.
//  - Reads only `text` blocks: with adaptive thinking or server-side fallback the first block can
//    be `thinking` or `fallback`.
//  - 45 s hard timeout with maxRetries: 0. The TypeScript SDK retries timeouts twice by default,
//    which would turn a 45 s timeout into ~135 s and blow Netlify's 60 s sync limit. A
//    Promise.race guard enforces the deadline even if a client ignores the abort signal.
//  - Validates parsed JSON in code anyway (the API subset drops numeric bounds etc.) and rejects
//    any money in text fields (crew agents never output money; economics.ts does the math).
//  - Untrusted business text is wrapped in XML tags with closing tags neutralized.
//
// Real use (Netlify Function):  import Anthropic from '@anthropic-ai/sdk';
//   const client = new Anthropic();  // ANTHROPIC_API_KEY from Netlify env var, never the browser
//   await runCrewStep({ client, step, system, userContent, schema, validate });
//
// Verified: by 02-crew-step-runner.test.mjs with a mocked client (see that file). Not run against
//   the live API: no API key in this environment.

export class CrewStepError extends Error {
  constructor(code, message, { resumable = true, details } = {}) {
    super(message);
    this.name = 'CrewStepError';
    this.code = code; // timeout | api_error | refusal | max_tokens | unexpected_stop | invalid_json | schema_violation | money_in_output
    this.resumable = resumable;
    this.details = details;
  }
}

/** Wrap untrusted text in a tag; neutralize any attempt to close or reopen the tag. */
export function wrapUntrusted(tag, text) {
  const safe = String(text).replace(new RegExp(`<\\s*/?\\s*${tag}\\s*>`, 'gi'), '[tag removed]');
  return `<${tag}>\n${safe}\n</${tag}>`;
}

const MONEY = /\$\s?\d|\bUSD\b|\d[\d,.]*\s*(dollars|bucks)\b|\bper hour\b.*\d|\d.*\bper hour\b/i;
export function findMoney(value, at = '$') {
  if (typeof value === 'string') return MONEY.test(value) ? [at] : [];
  if (Array.isArray(value)) return value.flatMap((v, i) => findMoney(v, `${at}[${i}]`));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => findMoney(v, `${at}.${k}`));
  return [];
}

/**
 * @param {object} o
 * @param {object} o.client   Anthropic client (or mock) with messages.create / beta.messages.create
 * @param {{model:string, effort:string, max_tokens:number, serverFallback?:boolean}} o.step  from crew/*.md frontmatter
 * @param {string} o.system   the step's system prompt
 * @param {string} o.userContent  assembled server-side; untrusted parts already wrapped
 * @param {object} o.schema   output JSON schema (structured-outputs subset)
 * @param {(data:any)=>boolean & {errors?:any}} o.validate  compiled validator (Ajv or zod wrapper)
 * @param {number} [o.timeoutMs=45000]
 */
export async function runCrewStep({ client, step, system, userContent, schema, validate, timeoutMs = 45_000 }) {
  const params = {
    model: step.model,
    max_tokens: step.max_tokens,
    system,
    messages: [{ role: 'user', content: userContent }],
    output_config: { effort: step.effort, format: { type: 'json_schema', schema } },
  };
  const controller = new AbortController();
  const options = { timeout: timeoutMs, maxRetries: 0, signal: controller.signal };
  const started = Date.now();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new CrewStepError('timeout', `Step exceeded ${timeoutMs} ms`));
    }, timeoutMs);
  });

  let res;
  try {
    const call = step.serverFallback
      // Server-side refusal fallback is a beta on Sonnet 5.5 (not available on Haiku 5.5).
      ? client.beta.messages.create({ ...params, fallbacks: 'default', betas: ['server-side-fallback-2026-07-01'] }, options)
      : client.messages.create(params, options);
    res = await Promise.race([call, deadline]);
  } catch (e) {
    if (e instanceof CrewStepError) throw e;
    if (controller.signal.aborted || /Timeout|Abort/i.test(e?.name ?? '')) throw new CrewStepError('timeout', `Step exceeded ${timeoutMs} ms`);
    throw new CrewStepError('api_error', e?.message ?? 'API error', { details: { status: e?.status, type: e?.error?.type } });
  } finally {
    clearTimeout(timer);
  }
  const elapsedMs = Date.now() - started;
  const meta = { model: res.model, usage: res.usage, requestId: res._request_id, elapsedMs };

  switch (res.stop_reason) {
    case 'end_turn': break;
    case 'refusal':
      throw new CrewStepError('refusal', res.stop_details?.explanation ?? 'The model declined this request', {
        details: { category: res.stop_details?.category ?? null, ...meta },
      });
    case 'max_tokens':
    case 'model_context_window_exceeded':
      throw new CrewStepError('max_tokens', `Output truncated (${res.stop_reason})`, { details: meta });
    default:
      throw new CrewStepError('unexpected_stop', `Unexpected stop_reason ${res.stop_reason}`, { details: meta });
  }

  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  let output;
  try { output = JSON.parse(text); } catch {
    throw new CrewStepError('invalid_json', 'Response text was not valid JSON', { details: meta });
  }
  if (!validate(output)) {
    throw new CrewStepError('schema_violation', 'Output failed schema validation', { details: { errors: validate.errors, ...meta } });
  }
  const moneyAt = findMoney(output);
  if (moneyAt.length) throw new CrewStepError('money_in_output', 'Crew output contained a money amount', { details: { paths: moneyAt, ...meta } });

  const servedByFallback = (res.usage?.iterations ?? []).some((i) => i.type === 'fallback_message');
  return { output, ...meta, servedByFallback };
}
