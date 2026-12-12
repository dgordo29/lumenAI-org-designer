// Netlify Blobs stores for diagnostics (owner: software-architect). Same KV interface and conditional-write
// semantics as the console (console-store.ts), so MemoryKV and casUpdate work for both.
//   runs:     {date}/{runId}/meta | input | step-{n} | report      (schemas/run.ts runKeys)
//   attempts: {date}/{runId}/step-{n}                              (D-35, claimed before each Claude call)
//   spend:    diag/{YYYY-MM-DD}, diag/month-{YYYY-MM}              (D-42; console uses console/...)
import { getStore } from '@netlify/blobs';
import type { KV } from '../console-store.ts';

export type DiagStoreName = 'runs' | 'attempts' | 'spend';

/** Strong consistency everywhere: step n reads what step n-1 just wrote. Opened lazily. */
export function diagBlobsKV(name: DiagStoreName): KV {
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
