# Netlify Blobs
Source: https://docs.netlify.com/build/data-and-storage/netlify-blobs/
Retrieved: 2026-12-11

## API essentials (`@netlify/blobs`)
- `getStore(name)` or `getStore({ name, consistency: "strong" })` returns a site-wide store. Inside functions, `siteID` and `token` are set automatically.
- `getDeployStore(name)` returns a store tied to one deploy (deleted with the deploy).
- Writes: `set(key, value, { metadata, onlyIfMatch, onlyIfNew })` and `setJSON(key, obj, {...})` resolve to `{ modified, etag? }`. `modified` says whether a new entry was written; **`etag` is omitted when nothing was written**.
  - `onlyIfNew: true` - succeed only if the key does not exist.
  - `onlyIfMatch: etag` - succeed only if the key exists and its ETag equals the given one.
- Reads: `get(key, { consistency, type })` returns `null` when missing (`type: "json"` parses JSON). `getWithMetadata(key, { consistency, etag, type })` returns `{ data, etag, metadata }` or `null`; if you pass an `etag` that still matches, `data` is `null` (cache still fresh).
- Also: `getMetadata`, `list({ prefix, directories, paginate })`, `delete(key)`, `deleteAll()` -> `{ deletedBlobs }`.

## Consistency and concurrency
- Default is **eventual consistency**: data lives in one region and is cached at the edge. New blobs are available immediately; **updates and deletions propagate to all edge locations within 60 seconds**.
- Opt into **strong** consistency per store (`getStore({ name, consistency: "strong" })`) or per read (`get(key, { consistency: "strong" })`). The Netlify CLI always reads strongly.
- **Last write wins.** Blobs has no built-in concurrency control; the docs suggest building your own locking. The conditional writes (`onlyIfNew`, `onlyIfMatch`) are the building blocks for atomic compare-and-swap.

## Regions
- Site-wide stores default to `us-east-2` (Ohio) **regardless of the functions region**. Allowed regions at retrieval: `ap-southeast-1`, `ap-southeast-2`, `eu-central-1`, `us-east-1`, `us-east-2`; any other value throws `InvalidBlobsRegionError`. If you set a region, every call for that store must pass the same one.

## Limits and rules
| Rule | Value |
|---|---|
| Store name | no `/`, no `:`, max 64 bytes |
| Key | non-empty, any Unicode, must not start with `/`, max 600 bytes |
| Object size | max 5 GB |
| Metadata | max 2 KB per object |
| Go functions | cannot access Blobs |
| Local dev (`netlify dev`) | sandboxed local store; cannot read production data |
| Deploy deletion | removes deploy-specific stores only; site-wide stores need your own expiry logic |

Other notes: data is encrypted at rest and in transit; the docs warn against letting users choose arbitrary keys; stores written with `@netlify/blobs` <= 6.5.0 become unreachable after upgrading to 7+ unless migrated (`netlify recipes blobs-migrate`).

## Atomic counter pattern (read -> conditional write -> retry)
```js
const store = getStore({ name: "quota", consistency: "strong" });
for (let attempt = 0; attempt < 5; attempt++) {
  const cur = await store.getWithMetadata(key, { type: "json" });
  const count = cur?.data?.count ?? 0;
  if (count >= limit) return false;
  const res = cur
    ? await store.setJSON(key, { count: count + 1 }, { onlyIfMatch: cur.etag })
    : await store.setJSON(key, { count: 1 }, { onlyIfNew: true });
  if (res.modified) return true;     // we won the race
}                                      // someone else wrote first: re-read and retry
throw new Error("quota_contention");   // caller fails closed
```

## What this means for LumenAI
- D-11 keys (`quota/{userId}/{YYYY-MM-DD}`, `quota/_global/{YYYY-MM-DD}`, `quota/_global/{YYYY-MM}`) fit the rules: the store name is `quota` (no `/`), keys may contain `/` (just not lead with it), UUID + date keys are far under 600 bytes.
- **Always use strong consistency for quota, spend ledger, run state and console proposals.** With the default eventual consistency a read can be up to 60 s stale, and an `onlyIfMatch` based on a stale ETag would just fail and retry - but a plain read used for a decision (e.g. "is the console disabled?") could be wrong for a minute.
- Never build keys from request input; only from verified `sub` and server-computed Eastern dates.
- Charge order user -> global daily -> monthly with rollback (D-11) needs a decrement path that also uses `onlyIfMatch`; see `examples/02-daily-quota.mjs`, tested against an in-memory fake that mimics the documented ETag semantics.
- Old day keys are never deleted automatically; a monthly scheduled job can prune keys older than ~60 days with `list({ prefix })` + `delete`.
- **Credits note**: the Free-plan credits table (see `free-plan-credits.md`) has no separate Blobs storage line at retrieval; D-13 says Blobs counts against credits - Blobs calls from functions do add function compute time and web requests. Re-check the credits page if Blobs pricing appears.
