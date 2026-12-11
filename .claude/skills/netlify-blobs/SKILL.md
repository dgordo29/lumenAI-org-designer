---
name: netlify-blobs
description: "Netlify Blobs patterns: stores, strong consistency, conditional writes for counters and state machines, retention. Use when reading or writing run state, quotas, proposals, the spend ledger or the audit log."
user-invocable: false
---
# Netlify Blobs

- `getStore({ name, consistency: "strong" })` for anything read right after writing (quotas, proposals, run steps). The default is eventual consistency (up to 60 s).
- Conditional writes: `setJSON(key, value, { onlyIfNew: true })` and `{ onlyIfMatch: etag }` return `{ modified, etag }`. Use a compare-and-swap loop (read with `getWithMetadata`, write with `onlyIfMatch`, retry if `modified === false`, at most 5 tries).
- Stores and keys used by this app:
  - `runs`: `{date}/{runId}/meta|step-1..5|report`, written once per step
  - `quota`: `{userId}/{YYYY-MM-DD}`, `_global/{YYYY-MM-DD}`, `_global/{YYYY-MM}` (Eastern dates, D-11)
  - `spend`: `{YYYY-MM-DD}`, `month-{YYYY-MM}`
  - `console`: `proposals/{id}`, `audit/{ts}-{id}`, `sessions/...`, `lockout/...`
- Eastern date: `new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date())`.
- Site-wide stores are never deleted automatically. A daily scheduled sweep (30 s budget) deletes runs older than 30 days and quota keys older than 7 days.
- Keys ≤ 600 bytes, no personal data in keys except opaque user IDs.
