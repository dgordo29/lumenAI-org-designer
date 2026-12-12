// Pinned crew step settings (D-33). These pins win over anything in crew/*.md frontmatter:
// crew specs are console-editable text; this file is under netlify/** (never console-editable,
// D-31). scripts/check-crew-pins.mjs compares the two at build time.
//
// Values: D-08 (models), D-09 (timing), D-20 (effort high; Sonnet steps adaptive thinking),
// D-21 (SDK maxRetries 0, 45 s timeout), D-27/D-35 (≤ 2 retries per step = 3 attempts).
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
  /** Sonnet steps send thinking {type:"adaptive"} and end the prompt with THINK_LINE (D-20). */
  readonly thinking: 'adaptive' | null;
  readonly targetP95Seconds: number;
  readonly hardTimeoutMs: number;
  /**
   * Server-side refusal fallback beta. Off: Sonnet 5.5 only falls back for `cyber`/`frontier_llm`
   * (knowledge note), the fallback model (claude-sonnet-5) is not in data/pricing.json (D-33),
   * and turning it on is an owner call. See the open question in the handoff.
   */
  readonly serverFallback: false;
}

export const SDK_TIMEOUT_MS = 45_000;            // D-09, D-21
export const SDK_MAX_RETRIES = 0;                // D-21
export const MAX_RETRIES_PER_STEP = 2;           // D-27: up to 2 retries, 3 attempts (D-35)
export const MAX_ATTEMPTS_PER_STEP = MAX_RETRIES_PER_STEP + 1;
export const ANTHROPIC_BASE_URL = 'https://api.anthropic.com'; // D-42: explicit, never from env
export const THINK_LINE = 'Think the problem through before you answer.';

export const CREW_STEPS: Readonly<Record<StepNumber, CrewStepPin>> = Object.freeze({
  1: { step: 1, name: 'process-archaeologist', specFile: '01-process-archaeologist.md', model: 'claude-sonnet-5-5', maxTokens: 8000, effort: 'high', thinking: 'adaptive', targetP95Seconds: 30, hardTimeoutMs: SDK_TIMEOUT_MS, serverFallback: false },
  2: { step: 2, name: 'org-designer', specFile: '02-org-designer.md', model: 'claude-sonnet-5-5', maxTokens: 8000, effort: 'high', thinking: 'adaptive', targetP95Seconds: 30, hardTimeoutMs: SDK_TIMEOUT_MS, serverFallback: false },
  3: { step: 3, name: 'connector-architect', specFile: '03-connector-architect.md', model: 'claude-haiku-5-5', maxTokens: 4000, effort: 'high', thinking: null, targetP95Seconds: 15, hardTimeoutMs: SDK_TIMEOUT_MS, serverFallback: false },
  4: { step: 4, name: 'approval-officer', specFile: '04-approval-officer.md', model: 'claude-sonnet-5-5', maxTokens: 8000, effort: 'high', thinking: 'adaptive', targetP95Seconds: 30, hardTimeoutMs: SDK_TIMEOUT_MS, serverFallback: false },
  5: { step: 5, name: 'unit-economist', specFile: '05-unit-economist.md', model: 'claude-haiku-5-5', maxTokens: 4000, effort: 'high', thinking: null, targetP95Seconds: 15, hardTimeoutMs: SDK_TIMEOUT_MS, serverFallback: false },
});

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
