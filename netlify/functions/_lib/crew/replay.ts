// Offline replay of a crew run: recorded step outputs go through the REAL runStep (prompts,
// stop_reason checks, zod, output guard, cross-step rules) with a client that never calls the API.
// Used by the sample-report build (scripts/build-sample-report.mjs, D-15), the eval checks in
// tests/evals/ and the unit tests. It cannot reach Anthropic: there is no network code here.
import type Anthropic from '@anthropic-ai/sdk';
import { pinFor } from './config.ts';
import type { MessagesClient } from './client.ts';
import { runStep, type CrewDeps, type RunStore, type StepResult, type StoredStepRecord } from './runner.ts';
import { STEP_NUMBERS, splitStep1, splitStep4, type Step1Output, type Step4Output, type StepNumber } from './schemas.ts';

export interface RecordedCall { body: Anthropic.MessageCreateParamsNonStreaming; options: Anthropic.RequestOptions | undefined }

/** A Message as the API would return it for a recorded output (usage zero unless given). */
export function recordedMessage(model: string, output: unknown, over: Partial<Anthropic.Message> = {}): Anthropic.Message {
  return {
    id: 'msg_replay', type: 'message', role: 'assistant', model, stop_reason: 'end_turn', stop_sequence: null,
    content: [{ type: 'text', text: typeof output === 'string' ? output : JSON.stringify(output), citations: null }],
    usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    ...over,
  } as Anthropic.Message;
}

/** Which of step 1's two calls a request is (D-49), from its wire schema; null for steps 2 to 5. */
export function step1PartOf(body: Anthropic.MessageCreateParamsNonStreaming): 'inventory' | 'assessment' | null {
  const req = ((body.output_config?.format as { schema?: { required?: unknown } } | undefined)?.schema?.required ?? []) as unknown[];
  if (req.includes('taskAssessments')) return 'assessment';
  if (req.includes('processes') && !req.includes('assumptions')) return 'inventory';
  return null;
}

/**
 * The answer a recorded step 1 output (schema v2) gives to each of step 1's two calls: the task list or the
 * assessment half of it. Anything that is not a valid v2 output (a deliberately broken fixture) is returned as is.
 */
export function step1Answer(body: Anthropic.MessageCreateParamsNonStreaming, output: unknown): unknown {
  const part = step1PartOf(body);
  if (!part || typeof output === 'string') return output;
  const o = output as Partial<Step1Output> | null;
  const looksV2 = !!o && typeof o === 'object' && Array.isArray(o.processes)
    && o.processes.every((p) => !!p && typeof p === 'object' && Array.isArray(p.tasks));
  if (!looksV2) return output;
  return splitStep1(o as Step1Output)[part]; // unvalidated on purpose: out-of-range values still reach the real checks
}

/** Which of step 4's two calls a request is (D-51), from its wire schema; null otherwise. */
export function step4PartOf(body: Anthropic.MessageCreateParamsNonStreaming): 'gates' | 'plan' | null {
  const req = ((body.output_config?.format as { schema?: { required?: unknown } } | undefined)?.schema?.required ?? []) as unknown[];
  if (req.includes('gates') && !req.includes('roleRisks')) return 'gates';
  if (req.includes('roleRisks') && !req.includes('gates')) return 'plan';
  return null;
}

/** The answer a recorded step 4 output (schema v2) gives to each of step 4's two calls. Other values pass unchanged. */
export function step4Answer(body: Anthropic.MessageCreateParamsNonStreaming, output: unknown): unknown {
  const part = step4PartOf(body);
  if (!part || typeof output === 'string') return output;
  const o = output as Partial<Step4Output> | null;
  if (!o || typeof o !== 'object' || !Array.isArray(o.gates) || !Array.isArray(o.roleRisks)) return output;
  return splitStep4(o as Step4Output)[part];
}

/**
 * Recordings and test fixtures hold steps 1 and 4 as one v2 output each. When a request is one of their two calls, answer it
 * with the matching half (step1Answer); any other message (a refusal, broken JSON, another step) passes unchanged.
 */
function splitRecordedStep1(body: Anthropic.MessageCreateParamsNonStreaming, msg: Anthropic.Message): Anthropic.Message {
  const one = step1PartOf(body), four = step4PartOf(body); // step 4 likewise (D-51)
  if ((!one && !four) || !msg || !Array.isArray(msg.content)) return msg;
  return { ...msg, content: msg.content.map((b) => {
    if (b.type !== 'text') return b;
    let parsed: unknown;
    try { parsed = JSON.parse(b.text); } catch { return b; }
    return { ...b, text: JSON.stringify(one ? step1Answer(body, parsed) : step4Answer(body, parsed)) };
  }) };
}

/** A client whose responses come from `respond`; every call is recorded for assertions. */
export function scriptedClient(respond: (body: Anthropic.MessageCreateParamsNonStreaming, options: Anthropic.RequestOptions | undefined, n: number) => unknown): MessagesClient & { calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  return {
    calls,
    messages: {
      async create(body, options) {
        calls.push({ body, options });
        return splitRecordedStep1(body, (await respond(body, options, calls.length)) as Anthropic.Message);
      },
    },
  };
}

/** In-memory RunStore with write-once steps (like the Blobs onlyIfNew write). */
export function memoryStore(): RunStore & {
  putInput(runId: string, input: unknown): void;
  putStep(runId: string, step: StepNumber, rec: StoredStepRecord): void;
} {
  const inputs = new Map<string, unknown>();
  const steps = new Map<string, unknown>();
  return {
    async getInput(runId) { return inputs.get(runId) ?? null; },
    async getStep(runId, step) { return steps.get(`${runId}/${step}`) ?? null; },
    putInput(runId, input) { inputs.set(runId, structuredClone(input)); },
    putStep(runId, step, rec) {
      const k = `${runId}/${step}`;
      if (!steps.has(k)) steps.set(k, structuredClone(rec));
    },
  };
}

/** Per-step results, typed by step so results[2].output is a Step2Output. */
export type ReplayResults = { [K in StepNumber]?: StepResult<K> };

/** Run steps 1–5 offline from recorded outputs keyed by step number. Stops after step 1 if the run must stop. */
export async function replayRun(args: {
  runId: string;
  input: unknown;
  outputs: Partial<Record<StepNumber, unknown>>;
  deps: Omit<CrewDeps, 'client' | 'store'>;
}): Promise<{ results: ReplayResults; store: ReturnType<typeof memoryStore> }> {
  const store = memoryStore();
  store.putInput(args.runId, args.input);
  const results: ReplayResults = {};
  for (const step of STEP_NUMBERS) {
    const output = args.outputs[step];
    if (output === undefined) break;
    const client = scriptedClient(() => recordedMessage(pinFor(step).model, output)); // step 1 is split per call
    const r = await runStep(args.runId, step, { ...args.deps, client, store });
    store.putStep(args.runId, step, { output: r.output, codeNotes: r.codeNotes, annotations: r.annotations });
    (results as Record<StepNumber, StepResult>)[step] = r;
    if (r.stopRun) break;
  }
  return { results, store };
}
