// POST /api/console/approve { proposalId, contentHash }: sign-in within 15 minutes (D-40), then one
// atomic commit straight to main (D-12) with the fine-grained PAT (D-14). The push starts the deploy.
import type { Config } from '@netlify/functions';
import { handleApprove } from './_lib/console-handlers.ts';
import { productionDeps } from './_lib/console-deps.ts';

export default (req: Request): Promise<Response> => handleApprove(req, productionDeps());

export const config: Config = { path: '/api/console/approve', method: 'POST' };
