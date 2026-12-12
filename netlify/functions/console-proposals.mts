// GET /api/console/proposals and /api/console/proposals?id=<uuid>: proposals with server-rendered diffs.
import type { Config } from '@netlify/functions';
import { handleProposals } from './_lib/console-handlers.ts';
import { productionDeps } from './_lib/console-deps.ts';

export default (req: Request): Promise<Response> => handleProposals(req, productionDeps());

export const config: Config = { path: '/api/console/proposals', method: 'GET' };
