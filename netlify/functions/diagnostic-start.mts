// POST /api/diagnostic/start: claims one of today's live runs (D-11, D-42, D-43) and stores the input.
import type { Config } from '@netlify/functions';
import { handleStart } from './_lib/diagnostic/service.ts';
import { productionDiagnosticDeps } from './_lib/diagnostic/deps.ts';

export default (req: Request): Promise<Response> => handleStart(req, productionDiagnosticDeps());

// Free-plan rate-limit rule (D-13): 5 starts per 3 minutes per IP. Netlify applies it to this path only; it is the
// only rule on the diagnostic (D-50). Step and report calls must never get one (tests/unit/rate-limits.test.ts).
export const config: Config = {
  path: '/api/diagnostic/start',
  method: 'POST',
  rateLimit: { windowLimit: 5, windowSize: 180, aggregateBy: ['ip', 'domain'] },
};
