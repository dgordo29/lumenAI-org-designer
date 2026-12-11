---
name: bls-public-data-api
description: "BLS Public Data API v1 for OEWS wages: limits, series ID format, area and SOC codes, request and response handling. Use when building or debugging the wage fetch script."
user-invocable: false
---
# BLS Public Data API (v1, no key — D-03)

Source: `docs/02-bls-oews-data-plan.md`, `docs/data/oews-series-plan.json`.

- Limits (v1): **25 queries/day, 25 series/query, 10 years/query**, 50 requests per 10 s. HTTP 429 when exceeded. The quota is per IP, and GitHub runners share IPs.
- Endpoint: `POST https://api.bls.gov/publicAPI/v1/timeseries/data/` with `Content-Type: application/json` and body `{ "seriesid": [...≤25], "startyear": "2025", "endyear": "2025" }`. Only the latest OEWS year is served.
- Series ID: `OE` + `U` + area type (`N` national, `S` state, `M` metro) + 7-digit area + `000000` (all industries) + 6-digit SOC (no hyphen) + 2-digit data type. Example: `OEUM003310000000043303108` (Miami, bookkeeping clerks, hourly median).
- **Data type `08` (hourly median) only (D-03).** Use `13` (annual median) only for occupations that publish annual wages only.
- Areas: 10 Florida metros (`0033100` Miami, `0045300` Tampa, `0036740` Orlando, `0027260` Jacksonville, `0035840` North Port, `0015980` Cape Coral, `0029460` Lakeland, `0019660` Deltona, `0037340` Palm Bay, `0038940` Port St. Lucie), Florida `1200000`, national `0000000`.
- Budget: 440 metro+national series = 18 queries, plus 2 for Florida, plus 1 release check = 22 of 25. Requests are sent one at a time, 1.5 s apart, and retried on 429/5xx with backoff. A resume cursor carries unfinished work to the next day.
- Response: check `status == "REQUEST_SUCCEEDED"` and read `message[]`. A value of `-` or a missing value means suppressed; record it as `null` with a reason. Values are strings: parse them, don't trust them.
- Release: May 2025 data (published 2026-05-15); the next release is 2027-04-08.
