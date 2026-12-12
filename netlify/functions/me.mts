// GET /api/me: who the caller is, their role and today's run quota. Requires a signed-in (non-anonymous) user.
import type { Config } from '@netlify/functions';
import { authErrorResponse, readRole, requireUser } from './_lib/auth.js';
import { clientForUser } from './_lib/supabase-admin.js';
import { countUserRunsToday, easternDay, nextEasternMidnight, readLimits } from './_lib/runs-ledger.js';

const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const send = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });

export default async (req: Request): Promise<Response> => {
  if (req.method !== 'GET') return send(405, { error: { code: 'method_not_allowed', message: 'Use GET.' } });
  try {
    const user = await requireUser(req);
    const role = await readRole(user);
    const limits = readLimits();
    const today = easternDay();
    const used = await countUserRunsToday(() =>
      clientForUser(user.token).from('diagnostic_runs').select('status').eq('run_day', today));
    return send(200, {
      id: user.userId, email: user.email, role,
      runs: { used, limit: limits?.user ?? null, remaining: used !== null && limits ? Math.max(0, limits.user - used) : null,
        globalLimit: limits?.global ?? null, resetsAt: nextEasternMidnight().toISOString() },
    });
  } catch (err) {
    return authErrorResponse(err) ?? send(500, { error: { code: 'internal', message: 'Something went wrong.' } });
  }
};

export const config: Config = { path: '/api/me' };
