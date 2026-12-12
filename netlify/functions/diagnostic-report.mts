// GET /api/diagnostic/report?id=: the owner's run status and report (null until step 5 is done).
import type { Config } from '@netlify/functions';
import { handleReport } from './_lib/diagnostic/service.ts';
import { productionDiagnosticDeps } from './_lib/diagnostic/deps.ts';

export default (req: Request): Promise<Response> => handleReport(req, productionDiagnosticDeps());

export const config: Config = { path: '/api/diagnostic/report', method: 'GET' };
