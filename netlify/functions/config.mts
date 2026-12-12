// GET /api/config: the only Supabase values the browser may have (D-41): project URL + publishable key.
// The static site can't read env vars, so the page fetches this. Never add a secret here.
import type { Config } from '@netlify/functions';
import { supabasePublishableKey, supabaseUrl } from './_lib/supabase-admin.js';

const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300', 'x-content-type-options': 'nosniff' };

export default async (req: Request): Promise<Response> => {
  if (req.method !== 'GET') return new Response(JSON.stringify({ error: { code: 'method_not_allowed', message: 'Use GET.' } }), { status: 405, headers: { ...headers, 'cache-control': 'no-store', allow: 'GET' } });
  try {
    return new Response(JSON.stringify({ supabaseUrl: supabaseUrl(), supabasePublishableKey: supabasePublishableKey() }), { status: 200, headers });
  } catch {
    return new Response(JSON.stringify({ error: { code: 'server_misconfigured', message: 'Sign-in is not configured.' } }), { status: 503, headers: { ...headers, 'cache-control': 'no-store' } });
  }
};

export const config: Config = { path: '/api/config' };
