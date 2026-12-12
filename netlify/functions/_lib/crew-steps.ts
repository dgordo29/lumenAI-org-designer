// D-33 names this file as the home of the crew step pins. The pins live in ./crew/config.ts
// (one place, next to the runner); this module re-exports them so scripts/check-crew-pins.mjs
// and docs that cite `_lib/crew-steps.ts` keep working.
export {
  CREW_STEPS,
  pinFor,
  assertModelAllowed,
  assertPinsPriced,
  SDK_TIMEOUT_MS,
  SDK_MAX_RETRIES,
  MAX_RETRIES_PER_STEP,
  MAX_ATTEMPTS_PER_STEP,
  THINK_LINE,
} from './crew/config.ts';
export type { CrewStepPin, Effort } from './crew/config.ts';
