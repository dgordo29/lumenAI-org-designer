// POST /api/console/reject { proposalId }: marks a pending proposal rejected (super_admin only).
import type { Config } from '@netlify/functions';
import { handleReject } from './_lib/console-handlers.ts';
import { productionDeps } from './_lib/console-deps.ts';

export default (req: Request): Promise<Response> => handleReject(req, productionDeps());

export const config: Config = { path: '/api/console/reject', method: 'POST' };
