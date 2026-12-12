// POST /api/diagnostic/step {runId, step}: runs ONE crew step (one Claude call, D-09) for the owner's run.
import type { Config } from '@netlify/functions';
import { handleStep } from './_lib/diagnostic/service.ts';
import { productionDiagnosticDeps } from './_lib/diagnostic/deps.ts';

export default (req: Request): Promise<Response> => handleStep(req, productionDiagnosticDeps());

export const config: Config = { path: '/api/diagnostic/step', method: 'POST' };
