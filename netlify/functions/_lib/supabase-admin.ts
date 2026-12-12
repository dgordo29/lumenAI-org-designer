// Server-side Supabase clients (D-31, D-41, D-43). Server code only: never import this from src/ or site/.
// The secret key bypasses row level security, so it is used only by runs-ledger.ts to call the three
// service_role-only run-ledger functions. profiles has NO service_role grant (migration 20261212120000).
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export class ConfigError extends Error {
  readonly code = 'server_misconfigured';
  constructor(message: string) { super(message); }
}

const SERVER_AUTH = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } as const;

function env(name: string): string {
  const v = process.env[name];
  if (typeof v !== 'string' || v.trim() === '') throw new ConfigError(`${name} is not set`);
  return v.trim();
}

export function supabaseUrl(): string {
  const v = env('SUPABASE_URL');
  let u: URL;
  try { u = new URL(v); } catch { throw new ConfigError('SUPABASE_URL is not a URL'); }
  if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') {
    throw new ConfigError('SUPABASE_URL must use https');
  }
  return u.origin;
}

export function supabasePublishableKey(): string {
  const k = env('SUPABASE_PUBLISHABLE_KEY');
  if (!k.startsWith('sb_publishable_')) throw new ConfigError('SUPABASE_PUBLISHABLE_KEY must be a publishable key (sb_publishable_...)');
  return k;
}

/** Client with the publishable key, no session. Used for getClaims (JWKS). */
export function publicClient(): SupabaseClient {
  return createClient(supabaseUrl(), supabasePublishableKey(), { auth: SERVER_AUTH });
}

/** Client that acts as the caller (their access token), so RLS returns only their rows. */
export function clientForUser(accessToken: string): SupabaseClient {
  return createClient(supabaseUrl(), supabasePublishableKey(), {
    auth: SERVER_AUTH,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

/** Client with SUPABASE_SECRET_KEY (acts as service_role, bypasses RLS). Created per call, never cached. */
export function adminClient(): SupabaseClient {
  const k = env('SUPABASE_SECRET_KEY');
  if (!k.startsWith('sb_secret_')) throw new ConfigError('SUPABASE_SECRET_KEY must be a secret key (sb_secret_...)');
  return createClient(supabaseUrl(), k, { auth: SERVER_AUTH });
}
