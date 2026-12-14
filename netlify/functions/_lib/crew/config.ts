// Pinned crew step settings (D-33). These pins win over anything in crew/*.md frontmatter:
// crew specs are console-editable text; this file is under netlify/** (never console-editable,
// D-31). scripts/check-crew-pins.mjs compares the two at build time.
//
// Values: D-08 (models), D-09 (timing), D-20 (effort high), D-21 (SDK maxRetries 0), D-27/D-35 (≤ 2 retries
// per step = 3 attempts). 2026-12-14 owner change (D-49): Netlify kills a synchronous function at 30 s, so every
// call has a 24 s timeout, thinking is off on every step and max_tokens is sized to finish well inside it.
import type { StepNumber } from './schemas.ts';

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface CrewStepPin {
  readonly step: StepNumber;
  /** Kebab-case spec name, matches crew/<NN>-<name>.md and the frontmatter `name`. */
  readonly name: string;
  readonly specFile: string;
  readonly model: 'claude-sonnet-5-5' | 'claude-haiku-5-5';
  readonly maxTokens: number;
  readonly effort: Effort;
  /**
   * 'adaptive' sends thinking {type:"adaptive"} and ends the prompt with THINK_LINE. 'none' turns thinking off:
   * {type:"between_tools"} on Sonnet 5.5 (it rejects "disabled"), {type:"disabled"} on Haiku 5.5 (whose default is
   * adaptive). Both are accepted at effort high (D-49).
   */
  readonly thinking: 'adaptive' | 'none';
  /** Step 1 only: max_tokens of its second call (risk flags, readiness, assumptions, open questions). */
  readonly assessmentMaxTokens?: number;
  /** Step 4 only: max_tokens of its second call (risks and first pilot steps); `maxTokens` is the gates call (D-51). */
  readonly planMaxTokens?: number;
  readonly targetP95Seconds: number;
  readonly hardTimeoutMs: number;
  /**
   * Server-side refusal fallback beta. Off: Sonnet 5.5 only falls back for `cyber`/`frontier_llm`
   * (knowledge note), the fallback model (claude-sonnet-5) is not in data/pricing.json (D-33),
   * and turning it on is an owner call. See the open question in the handoff.
   */
  readonly serverFallback: false;
}

/** Netlify ends a synchronous function at 30 s (observed 2026-12-14: invocations killed at 30,000 ms). */
export const NETLIFY_SYNC_LIMIT_MS = 30_000;
/** Per-call timeout: below the platform limit, so a slow call fails with our own logged STEP_TIMEOUT (D-49). */
export const SDK_TIMEOUT_MS = 24_000;
/** Whole-invocation budget for /step: the call's timeout shrinks so Blobs work before and after still fits. */
export const STEP_FUNCTION_BUDGET_MS = 27_000;
export const SDK_MAX_RETRIES = 0;                // D-21
export const MAX_RETRIES_PER_STEP = 2;           // D-27: up to 2 retries, 3 attempts (D-35)
export const MAX_ATTEMPTS_PER_STEP = MAX_RETRIES_PER_STEP + 1;
export const ANTHROPIC_BASE_URL = 'https://api.anthropic.com'; // D-42: explicit, never from env
/**
 * Output speed assumed when sizing max_tokens against the 24 s call limit (D-49, D-51): published measurements of
 * about 127 output tokens/s for Sonnet 5.5 and 237 for Haiku 5.5, plus up to 3 s before the first token.
 * Replace with measured values from the diag_step_done logs (outputTokens and ms).
 */
export const ASSUMED_OUTPUT_TOKENS_PER_SECOND: Readonly<Record<CrewStepPin['model'], number>> = { 'claude-sonnet-5-5': 127, 'claude-haiku-5-5': 237 };
export const ASSUMED_FIRST_TOKEN_SECONDS = 3;
/** A step's expected output must stay below this share of its max_tokens (D-51: never within 25% of the cap). */
export const MAX_TOKENS_HEADROOM = 0.75;
export const THINK_LINE = 'Think the problem through before you answer.';

export const CREW_STEPS: Readonly<Record<StepNumber, CrewStepPin>> = Object.freeze({
  1: { step: 1, name: 'process-archaeologist', specFile: '01-process-archaeologist.md', model: 'claude-sonnet-5-5', maxTokens: 2600, assessmentMaxTokens: 2200, effort: 'high', thinking: 'none', targetP95Seconds: 15, hardTimeoutMs: SDK_TIMEOUT_MS, serverFallback: false },
  2: { step: 2, name: 'org-designer', specFile: '02-org-designer.md', model: 'claude-sonnet-5-5', maxTokens: 2500, effort: 'high', thinking: 'none', targetP95Seconds: 15, hardTimeoutMs: SDK_TIMEOUT_MS, serverFallback: false },
  3: { step: 3, name: 'connector-architect', specFile: '03-connector-architect.md', model: 'claude-haiku-5-5', maxTokens: 4500, effort: 'high', thinking: 'none', targetP95Seconds: 12, hardTimeoutMs: SDK_TIMEOUT_MS, serverFallback: false },
  4: { step: 4, name: 'approval-officer', specFile: '04-approval-officer.md', model: 'claude-sonnet-5-5', maxTokens: 2500, planMaxTokens: 2500, effort: 'high', thinking: 'none', targetP95Seconds: 15, hardTimeoutMs: SDK_TIMEOUT_MS, serverFallback: false },
  5: { step: 5, name: 'unit-economist', specFile: '05-unit-economist.md', model: 'claude-haiku-5-5', maxTokens: 3000, effort: 'high', thinking: 'none', targetP95Seconds: 10, hardTimeoutMs: SDK_TIMEOUT_MS, serverFallback: false },
});

/** The thinking field sent for a pin (D-20, D-49). */
export function thinkingParam(pin: CrewStepPin): { type: 'adaptive' } | { type: 'between_tools' } | { type: 'disabled' } {
  if (pin.thinking === 'adaptive') return { type: 'adaptive' };
  return pin.model.startsWith('claude-sonnet-') ? { type: 'between_tools' } : { type: 'disabled' };
}

export function pinFor(step: number): CrewStepPin {
  const pin = (CREW_STEPS as Record<number, CrewStepPin | undefined>)[step];
  if (!pin) throw new CrewConfigError(`unknown crew step ${String(step)}`);
  return pin;
}

export class CrewConfigError extends Error {
  override name = 'CrewConfigError';
}

/** D-10: never a Fable or Mythos model, anywhere. */
const FORBIDDEN_MODEL = /fable|mythos/i;

/**
 * D-33: the runtime refuses any model that isn't a key of data/pricing.json `models`.
 * `pricingModels` is that object (or its keys), passed in so tests and the sample build can
 * supply it; the function wiring passes the imported data/pricing.json.
 */
export function assertModelAllowed(model: string, pricingModels: Iterable<string> | Record<string, unknown>): void {
  if (FORBIDDEN_MODEL.test(model)) throw new CrewConfigError(`model ${model} is not allowed (D-10)`);
  const allowed = new Set<string>(
    Symbol.iterator in Object(pricingModels) ? (pricingModels as Iterable<string>) : Object.keys(pricingModels),
  );
  if (!allowed.has(model)) throw new CrewConfigError(`model ${model} is not in data/pricing.json (D-33)`);
}

/** Every pinned model must be priced; call once at startup and in the pins check. */
export function assertPinsPriced(pricingModels: Iterable<string> | Record<string, unknown>): void {
  for (const pin of Object.values(CREW_STEPS)) assertModelAllowed(pin.model, pricingModels);
}
