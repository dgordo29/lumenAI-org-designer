# Background and scheduled functions
Source: https://docs.netlify.com/build/functions/background-functions/ , https://docs.netlify.com/build/functions/scheduled-functions/
Retrieved: 2026-12-11

## Background functions
- Available on credit-based plans **including Free** (plus some legacy paid plans).
- Mark with `export const config = { background: true }` or a `-background` filename suffix.
- The caller immediately gets `202 Accepted`; the function keeps running up to 15 minutes. The return value is discarded, so results must be written somewhere (e.g. Blobs).
- On error Netlify retries: once after 1 minute, then again after 2 more minutes.
- Request payload limit 256 KB. No response streaming.

## Scheduled functions
- Available on all plans.
- Defined by `export const config = { schedule: "<cron>" }` in the function file, or in `netlify.toml`:
  ```toml
  [functions."monthly-rollup"]
    schedule = "@monthly"
  ```
- Cron is evaluated in **UTC**. Standard 5-field cron plus extensions such as `@hourly`, `@daily` (`0 0 * * *`), `@weekly` (Sunday 00:00), `@monthly` (`0 0 1 * *`); `@reboot` and `@annually` are not supported.
- The function receives a request whose JSON body contains `next_run` (ISO timestamp of the next scheduled invocation).
- Execution limit **30 seconds**. No streaming. No POST payload of your own.
- Scheduled functions run only on **published deploys** (not Deploy Previews or branch deploys), and they cannot be invoked by URL. Test with "Run now" in the Netlify UI or `netlify functions:invoke` locally.
- A scheduled function cannot also have a `path` (config fields are mutually exclusive).

## What this means for LumenAI
- **Timezone mismatch with D-11**: quotas reset at midnight America/New_York, but `@daily`/`@monthly` fire at 00:00 UTC, which is 19:00 or 20:00 Eastern on the *previous* day. Do not rely on a scheduled function to "reset" quotas. Instead compute the Eastern date in code and use date-stamped Blobs keys (`quota/{userId}/{YYYY-MM-DD}`), so a new day simply means a new key. See `examples/02-daily-quota.mjs`.
- If a monthly job is wanted (e.g. archive last month's ledger, alert near the cap), schedule it a few hours after Eastern midnight on the 1st, e.g. `15 5 1 * *` (05:15 UTC = 00:15 EST / 01:15 EDT). See `examples/03-monthly-rollup.mjs`.
- Background functions on Free resolve the D-13 "confirm in the UI" note: the background-functions page lists Free (credit-based) as supported. Still check the Netlify UI before shipping, as D-13 asks.
- Netlify's automatic retries of a failed background function can repeat a Claude call: make background crew steps idempotent (check run state in Blobs before calling Claude) so a retry does not double-spend.
- The monthly wage-snapshot refresh is a GitHub Action (D-01/D-02 pipeline), not a Netlify scheduled function: 30 s is too short and the BLS fetch belongs at build time.
