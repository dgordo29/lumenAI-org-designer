// Small key-value interface over Netlify Blobs for the Agent Console (D-31, D-43).
// Production uses getStore({ name, consistency: "strong" }); tests and local dev inject
// MemoryKV, which implements the same conditional-write semantics (onlyIfNew, onlyIfMatch).
//
// Stores and keys (skill netlify-blobs):
//   console: proposals/{id}, audit/{YYYY}/{MM}/{DD}/{ts}-{uuid}, sessions/{session_id}
//   spend:   console/{YYYY-MM-DD}, console/month-{YYYY-MM} (Eastern dates, D-42)
import { getStore } from '@netlify/blobs';

export interface KVEntry<T = unknown> { value: T; etag: string }
export interface KVWriteResult { modified: boolean; etag?: string }
export type KVSetOptions = { onlyIfNew?: boolean; onlyIfMatch?: undefined } | { onlyIfMatch?: string; onlyIfNew?: undefined };

export interface KV {
  get<T = unknown>(key: string): Promise<KVEntry<T> | null>;
  set(key: string, value: unknown, opts?: KVSetOptions): Promise<KVWriteResult>;
  list(prefix: string): Promise<string[]>;
}

/**
 * Netlify Blobs adapter. Always strong consistency: proposals and ledgers are read right after writes.
 * The store is opened lazily, so the kill switch and auth checks run (and fail closed) before Blobs is touched.
 */
export function blobsKV(name: 'console' | 'spend'): KV {
  let opened: ReturnType<typeof getStore> | null = null;
  const s = () => (opened ??= getStore({ name, consistency: 'strong' }));
  return {
    async get<T>(key: string) {
      const r = await s().getWithMetadata(key, { type: 'json' });
      if (!r || r.etag === undefined) return null;
      return { value: r.data as T, etag: r.etag };
    },
    async set(key, value, opts) {
      const o = opts?.onlyIfNew ? { onlyIfNew: true as const } : opts?.onlyIfMatch ? { onlyIfMatch: opts.onlyIfMatch } : {};
      const r = await s().setJSON(key, value, o);
      return { modified: r.modified, ...(r.etag ? { etag: r.etag } : {}) };
    },
    async list(prefix) {
      const r = await s().list({ prefix });
      return r.blobs.map((b) => b.key);
    },
  };
}

/** In-memory KV with the same conditional-write semantics. Values are deep-copied (JSON). */
export class MemoryKV implements KV {
  private data = new Map<string, { json: string; etag: string }>();
  private n = 0;
  async get<T>(key: string): Promise<KVEntry<T> | null> {
    const e = this.data.get(key);
    return e ? { value: JSON.parse(e.json) as T, etag: e.etag } : null;
  }
  async set(key: string, value: unknown, opts?: KVSetOptions): Promise<KVWriteResult> {
    const cur = this.data.get(key);
    if (opts?.onlyIfNew && cur) return { modified: false };
    if (opts?.onlyIfMatch !== undefined && (!cur || cur.etag !== opts.onlyIfMatch)) return { modified: false };
    const etag = `"m${++this.n}"`;
    this.data.set(key, { json: JSON.stringify(value), etag });
    return { modified: true, etag };
  }
  async list(prefix: string): Promise<string[]> {
    return [...this.data.keys()].filter((k) => k.startsWith(prefix)).sort();
  }
}

/**
 * Compare-and-swap update with at most `tries` attempts. `fn` gets the current value (or null)
 * and returns the next value, or `undefined` to abort without writing.
 */
export async function casUpdate<T>(kv: KV, key: string, fn: (cur: T | null) => T | undefined, tries = 5):
  Promise<{ ok: true; value: T } | { ok: false; reason: 'aborted' | 'contention'; current: T | null }> {
  let last: T | null = null;
  for (let i = 0; i < tries; i++) {
    const cur = await kv.get<T>(key);
    last = cur?.value ?? null;
    const next = fn(last);
    if (next === undefined) return { ok: false, reason: 'aborted', current: last };
    const w = await kv.set(key, next, cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
    if (w.modified) return { ok: true, value: next };
  }
  return { ok: false, reason: 'contention', current: last };
}

/** Eastern date parts (America/New_York), used for spend keys and audit keys. */
export function easternDate(now: Date): { day: string; month: string } {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return { day, month: day.slice(0, 7) };
}
