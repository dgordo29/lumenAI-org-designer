// POST /api/diagnostic/step {runId, step}: runs ONE crew step (one Claude call, D-09) for the owner's run.
import type { Config } from '@netlify/functions';
import { handleStep } from './_lib/diagnostic/service.ts';
import { productionDiagnosticDeps } from './_lib/diagnostic/deps.ts';

export default (req: Request): Promise<Response> => handleStep(req, productionDiagnosticDeps());

// No rateLimit here, ever (D-50): a run makes 6+ step calls (step 1 is two, D-49) plus retries, which a
// per-IP edge rule would block mid-run. Step calls are bounded by sign-in, the run's own attempt counters (D-35)
// and the spend caps (D-42). Only run STARTS are rate-limited (diagnostic-start.mts).
// tests/unit/rate-limits.test.ts checks this.
export const config: Config = { path: '/api/diagnostic/step', method: 'POST' };
