// GET /api/console/agents: the agent list for the Agents page (super_admin only, D-40).
import type { Config } from '@netlify/functions';
import { handleAgents } from './_lib/console-handlers.ts';
import { productionDeps } from './_lib/console-deps.ts';

export default (req: Request): Promise<Response> => handleAgents(req, productionDeps());

export const config: Config = { path: '/api/console/agents', method: 'GET' };
