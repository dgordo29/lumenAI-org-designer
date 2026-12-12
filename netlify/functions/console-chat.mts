// POST /api/console/chat: streams an agent's reply (SSE). super_admin only (D-40); console spend caps (D-42).
import type { Config } from '@netlify/functions';
import { handleChat } from './_lib/console-handlers.ts';
import { productionDeps } from './_lib/console-deps.ts';

export default (req: Request): Promise<Response> => handleChat(req, productionDeps({ chat: true }));

// Free-plan rate-limit rule 2 of 2 (D-13, D-40).
export const config: Config = {
  path: '/api/console/chat',
  method: 'POST',
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
