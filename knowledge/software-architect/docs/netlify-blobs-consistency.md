# Netlify Blobs: consistency, conditional writes and limits
Source: https://docs.netlify.com/build/data-and-storage/netlify-blobs/
Retrieved: 2026-12-11

## Model
- Key/value object store with a configurable consistency model. **Concurrent writes to the same key:
  last write wins** unless you use conditional writes.
- `getStore(name | { name, consistency, … })` for site-wide stores; `getDeployStore()` for stores tied
  to a deploy (deleted with the deploy).

## Consistency
- **Default `eventual`:** data is stored in one region and cached at the edge. New blobs are globally
  available immediately; **updates and deletions reach all edge locations within 60 seconds**.
- **`strong`:** updates and deletes are immediately visible to all readers, at the cost of slower reads.
- Set it per store (`getStore({ name: "animals", consistency: "strong" })`) or per read
  (`store.get(key, { consistency: "strong" })`). The Netlify CLI always uses strong consistency.

## Writes and conditional writes
- `set(key, value, { metadata, onlyIfMatch, onlyIfNew })` and `setJSON(...)` with the same options.
  - `onlyIfNew`: succeed only if the key does not exist.
  - `onlyIfMatch: etag`: succeed only if the entry exists and its ETag matches.
  - Result: `{ modified: boolean, etag? }` – `etag` only when a new entry was written.
- Reads: `get(key, { consistency, type })`, `getWithMetadata(key, { consistency, etag, type })`
  (returns `data: null` when your cached `etag` is still current), `getMetadata`, `list({ prefix, … })`,
  `delete`, `deleteAll`.

## Limits and rules
- Store names: no `/` or `:`, at most 64 bytes. Keys: non-empty, any Unicode, not starting with `/`,
  at most **600 bytes**. Object size at most **5 GB**; metadata at most **2 KB**.
- Go functions can't use Blobs. Local `netlify dev` uses a sandboxed store and **cannot read
  production data**. Deploy deletion only deletes deploy-specific stores; site stores need your own
  expiry logic. Blobs is not part of Netlify's HIPAA offering.

## Security notes (from the page)
Encrypted at rest and in transit; accessible only through your own site. Don't let requests pick
arbitrary keys; scope keys with something callers can't tamper with.

## What this means for LumenAI
- Run state, quota counters, the spend ledger and the audit log all live in Blobs (D-01: no other
  database). Open the `runs` and `quota` stores with `consistency: "strong"`: step n reads step n−1's
  output seconds later, and a 60 s stale quota read would let users exceed 3/day (D-11).
- **Counters (D-11):** read with `getWithMetadata` → compute → `setJSON(key, next, { onlyIfMatch: etag })`;
  on `modified: false`, re-read and retry a few times. First write of a day uses `onlyIfNew`. Keys:
  `quota/{userId}/{YYYY-MM-DD}` and `quota/_global/{YYYY-MM-DD}` (Eastern date), monthly
  `quota/_global/{YYYY-MM}`.
- **Step outputs:** `onlyIfNew` makes a step write-once; the loser of a race re-reads and returns the
  stored output (idempotency for double-taps and background retries).
- **Keys from server-side values only:** the user id comes from the verified Supabase token (`sub`,
  D-07), the run id is generated server-side; never build a key from client input without validation.
- Retention is ours to implement: date-prefixed keys (`runs/{date}/…`) so a scheduled sweep can
  `list({ prefix })` and delete within its 30 s limit.
- Site-wide stores (`getStore`) are not tied to a deploy, so preview and test code can touch the same
  data as production. docs/07 cites a Netlify KB article on this deploy-preview risk (not re-fetched
  for this note); namespace preview/test data with separate store names.
