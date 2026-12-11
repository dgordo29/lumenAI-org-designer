# Knowledge: bls-data-engineer

Reference notes taken from official BLS documentation (retrieved 2026-12-11), plus checked examples, for the owner of `scripts/fetch-oews.mjs`, `data/wages-snapshot.json`, `docs/data/oews-series-plan.json` and the monthly refresh. `docs/decisions.md` (D-01 to D-16) overrides anything here.

## docs/
- [docs/bls-api-signatures.md](docs/bls-api-signatures.md): v1 GET single series and POST multiple series/years; v2 parameters (`catalog`, `calculations`, `annualaverage`, `aspects`, `registrationkey`) for reference only.
- [docs/bls-api-limits.md](docs/bls-api-limits.md): v1 vs v2 limits (25 vs 500 queries/day, 25 vs 50 series/query, 10 vs 20 years), HTTP codes, documented error messages, query arithmetic.
- [docs/bls-api-response-format.md](docs/bls-api-response-format.md): JSON shape (`Results` array or object), `REQUEST_SUCCEEDED` with per-series errors, footnote codes 5 (top-coded) and 8 (not released), suppression rules, parser rules.
- [docs/oews-series-id-format.md](docs/oews-series-id-format.md): the 25-character OE series ID, all 17 datatype codes (08 hourly median, 13 annual median), rounding rules, templates.
- [docs/oews-florida-area-codes.md](docs/oews-florida-area-codes.md): all 12 plan areas checked against `oe.area` (all correct), plus every other Florida area code.
- [docs/soc-2018-codes.md](docs/soc-2018-codes.md): SOC structure (6 digits, 4 levels), and the 40 plan SOCs checked against the 2018 SOC list and `oe.occupation` (40/40 exact).
- [docs/oews-release-schedule.md](docs/oews-release-schedule.md): May 2025 estimates released May 15, 2026; May 2026 estimates scheduled for April 8, 2027; May reference period and what wages include.

## examples/
- [examples/01-fetch-oews-v1.mjs](examples/01-fetch-oews-v1.mjs) + [01-fetch-oews-v1.test.mjs](examples/01-fetch-oews-v1.test.mjs): fetch `OEUM004530000000043303108` (Tampa, SOC 43-3031, hourly median) from v1 with no key. Builds a snapshot entry with monthly = hourly × 173.33 and annual = hourly × 2,080 marked as derived. Handles HTTP errors, non-success status, missing data and suppressed or top-coded values.
- [examples/02-series-id.mjs](examples/02-series-id.mjs) + [02-series-id.test.mjs](examples/02-series-id.test.mjs): series ID builder, parser and validator. The test checks that the repo plan produces 480 unique valid IDs.
- [examples/03-v1-batching-plan.mjs](examples/03-v1-batching-plan.mjs): computes how 40 SOCs × the areas fit 25 queries × 25 series (480 series → 20 POSTs + 1 probe = 21; per-area batching would take 24; 08+13 would need 39).

## How examples were verified (2026-12-11, Node v22.23.5)
- `node --test examples/02-series-id.test.mjs` → **4 passed, 0 failed**.
- `node --test examples/01-fetch-oews-v1.test.mjs` → **7 passed, 0 failed**. These tests use a **documented-format sample** response built from the response format on bls.gov. It is labeled in the file and is **not real BLS data** (the placeholder value 20.00 is not the real Tampa median).
- `node examples/01-fetch-oews-v1.mjs` → **Not run live: api.bls.gov is not allowed by this session's network policy** (Node: `getaddrinfo ENOTFOUND api.bls.gov`; curl: agent proxy `CONNECT tunnel failed, response 403`). No proxy or third-party fetcher was used to work around this. Run it from a machine or CI runner that can reach api.bls.gov to get the real value.
- `node examples/03-v1-batching-plan.mjs` → output pasted at the bottom of the file and checked by hand (440/25 = 17.6 → 18; 480/25 = 19.2 → 20; 960/25 = 38.4 → 39; 520/25 = 20.8 → 21).
- The docs were checked against BLS pages and flat files fetched with the Firecrawl scraper (bls.gov and download.bls.gov are blocked for curl here). The area and SOC checks were run by script against the fetched `oe.area`, `oe.occupation` and `soc/2018/major_groups.htm`.

## Contradictions with repo docs (reported to the orchestrator)
- `docs/decisions.md` D-03/D-04 budget line: "18 queries … plus 2 … plus 1 release check: **22** of the 25". 18 + 2 + 1 = **21**. Doc 02 §5.2 reaches 22 only by adding a conditional `13` query. It fits either way, but the arithmetic should be corrected.
- Doc 02 §2 shows `Results` as an object. The official v1 samples show it as an array. Parse both (example 01 does). Doc 02's sketch `json.Results?.series` would return nothing for the documented array shape.
- `.claude/skills/bls-public-data-api` says "`-` … means suppressed". The official pages read don't say what string the API puts in `value` for a suppressed cell. Rely on footnote 8 and any non-numeric value, not on `-` alone. The status string `REQUEST_NOT_PROCESSED` (doc 02) is also not on the pages read.
- No contradictions found for: the 10 metro codes, `1200000`, `0000000`, the 40 SOC codes and titles, the release on 2026-05-15, the next release on 2027-04-08, or the v1/v2 limits.
