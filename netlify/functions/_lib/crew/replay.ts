// Offline replay of a crew run: recorded step outputs go through the REAL runStep (prompts,
// stop_reason checks, zod, output guard, cross-step rules) with a client that never calls the API.
// Used by the sample-report build (scripts/build-sample-report.mjs, D-15), the eval checks in
// tests/evals/ and the unit tests. It cannot reach Anthropic: there is no network code here.
import type Anthropic from '@anthropic-ai/sdk';
import { pinFor } from './config.ts';
import type { MessagesClient } from './client.ts';
import { runStep, type CrewDeps, type RunStore, type StepResult, type StoredStepRecord } from './runner.ts';
import { STEP_NUMBERS, type StepNumber } from './schemas.ts';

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

/** A client whose responses come from `respond`; every call is recorded for assertions. */
export function scriptedClient(respond: (body: Anthropic.MessageCreateParamsNonStreaming, options: Anthropic.RequestOptions | undefined, n: number) => unknown): MessagesClient & { calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  return {
    calls,
    messages: {
      async create(body, options) {
        calls.push({ body, options });
        return (await respond(body, options, calls.length)) as Anthropic.Message;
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
    const client = scriptedClient(() => recordedMessage(pinFor(step).model, output));
    const r = await runStep(args.runId, step, { ...args.deps, client, store });
    store.putStep(args.runId, step, { output: r.output, codeNotes: r.codeNotes, annotations: r.annotations });
    (results as Record<StepNumber, StepResult>)[step] = r;
    if (r.stopRun) break;
  }
  return { results, store };
}
