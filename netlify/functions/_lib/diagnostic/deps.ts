// Production wiring for the diagnostic endpoints (owner: software-architect). Tests build DiagnosticDeps
// by hand with MemoryKV and fakes; only this file touches Blobs, Supabase and the Anthropic SDK.
// Static inputs are bundled JSON (D-31: data/ and _generated/ are allowed import roots).
import crewPrompts from '../../_generated/crew-prompts.json' with { type: 'json' };
import connectors from '../../../../data/connectors.json' with { type: 'json' };
import placeHints from '../../../../data/place-hints.json' with { type: 'json' };
import pricing from '../../../../data/pricing.json' with { type: 'json' };
import { requireUser } from '../auth.ts';
import { claimRun, finishRun, refundRun } from '../runs-ledger.ts';
import { createCrewClient } from '../crew/client.ts';
import { assertPinsPriced } from '../crew/config.ts';
import { specPromptsFromManifest } from '../crew/prompts.ts';
import { parseCatalog, parsePlaceHints } from '../crew/catalog.ts';
import { occupations, snapshotInfo, wage } from '../wages.ts';
import { diagBlobsKV } from './kv.ts';
import type { CrewRuntime, DiagnosticDeps } from './service.ts';
import type { ModelPrice } from './spend.ts';

const env = (): Record<string, string | undefined> => process.env;

let crewCache: CrewRuntime | null = null;
/** Throws CrewConfigError on a missing key, a set ANTHROPIC_BASE_URL (D-42) or an unpriced pin (D-33). */
function crew(): CrewRuntime {
  if (crewCache) return crewCache;
  const models = pricing.models as Record<string, ModelPrice>;
  assertPinsPriced(models);
  const review = (pricing as { assumptions?: { defaultReviewMinutes?: { low?: number; high?: number } } })
    .assumptions?.defaultReviewMinutes;
  crewCache = {
    client: createCrewClient(env()),
    prompts: specPromptsFromManifest(crewPrompts),
    data: {
      catalog: parseCatalog(connectors),
      placeHints: parsePlaceHints(placeHints),
      occupations: occupations(),
      pricingModels: Object.keys(models),
      defaultReviewMinutes: review?.low !== undefined && review.high !== undefined ? (review.low + review.high) / 2 : 3,
    },
  };
  return crewCache;
}

export function productionDiagnosticDeps(): DiagnosticDeps {
  return {
    runs: diagBlobsKV('runs'),
    attempts: diagBlobsKV('attempts'),
    spend: diagBlobsKV('spend'),
    authenticate: (req) => requireUser(req),
    ledger: {
      claim: (userId, runId) => claimRun(userId, runId),
      finish: (runId, status) => finishRun(runId, status).catch(() => false),
      refund: (runId) => refundRun(runId).catch(() => false),
    },
    crew,
    pricing: { version: String(pricing.version), models: pricing.models as Record<string, ModelPrice> },
    wages: { wage, info: snapshotInfo },
    connectorsVersion: typeof connectors.version === 'string' ? connectors.version : null,
    env: env(),
    now: () => new Date(),
  };
}
