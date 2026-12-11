# BLS Public Data API: limits, HTTP codes and common errors
Source: https://www.bls.gov/developers/api_faqs.htm (last modified Aug 30, 2023)
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-19 (44 occupations)

## Limits by version (FAQ table "How is API Version 2.0 different from Version 1.0?")

| Service | v2.0 (registered) | v1.0 (unregistered) |
|---|---|---|
| Daily query limit | **500** | **25** |
| Series per query | **50** | **25** |
| Years per query | **20** | **10** |
| Request rate limit | 50 requests per 10 seconds | 50 requests per 10 seconds |
| Net/percent changes | Yes | No |
| Optional annual averages | Yes | No |
| Series description info (catalog) | Yes | No |

Other facts from the FAQ:
- v2 needs registration (email and organization at https://data.bls.gov/registrationEngine/), and the key must be **renewed at least once a year**.
- The single- and multiple-series signatures return **three years** by default.
- v1 "only returns raw data from BLS surveys; it does not include metadata."
- There is no catalogue of series IDs. Users build IDs from the published format (https://www.bls.gov/help/hlpforma.htm).
- The FAQ does not say whether the daily limit counts per IP or per key. It also does not give the reset time zone. Don't assume either in code: treat a 429 or threshold message as "stop for today" and resume from the cursor on the next run.

## HTTP status codes (FAQ)
| Code | Meaning (FAQ wording, shortened) | LumenAI handling |
|---|---|---|
| 200 | success | parse the body; still check `status` and `message[]` |
| 202 | request is processing | treat as not done; retry later and count it as a query |
| 400 | incorrect syntax | bug: fail the run, don't retry |
| 401 | not authorized | v1 shouldn't see this; fail |
| 404 | not found | fail; check the URL |
| 415 | wrong Content-Type (FAQ "415 Unsupported Media Type") | bug: always send `application/json` |
| 429 | too many requests: "exceeded our limit on the number of queries that can be executed within a specific period of time" | stop; write the resume cursor |
| 500 | unexpected server condition | back off and retry within the reserve |

## Error messages documented in the FAQ
These come back **inside** the JSON `message[]` array, usually with `status: "REQUEST_SUCCEEDED"`:
- **"Series does not exist"**: badly formed ID. It must be all capitals with no special characters.
- **"Invalid Series for Series <id>"**: the FAQ example shows it with `"status":"REQUEST_SUCCEEDED"` and `"data":[]` for that series.
- **"Database is locked for Series"**: the data is temporarily unavailable. Retry on a later run.
- **"No Data Available for Series"**: the requested year isn't in the database. For OEWS, this happens when you ask for a year other than the data years BLS serves.
- TLS: BLS dropped TLS 1.0 on 2018-10-01. Use TLS 1.2 or higher (Node 22 does by default).

## The arithmetic that matters
Queries for N series = `ceil(N / seriesPerQuery)`, **if the series are packed into one flat list**. Batching per area wastes slots: 44 SOCs per area = 25 + 19 = 2 queries per area. See `examples/03-v1-batching-plan.mjs`:

| Plan (v1) | Series | Queries |
|---|---|---|
| 08 × 44 SOC × 11 areas (10 metros + Florida statewide, or + national) | 484 | 20 (+1 probe = **21**) |
| 08 × 44 SOC × all 12 areas (D-19 plan) | 528 | 22 (+1 probe = **23**) |
| same 528, batched per area | 528 | 24 |
| 08 + 13 × 12 areas | 1,056 | 43 (does not fit in one day) |

## What this means for LumenAI
- D-03 fixes v1, so the hard ceiling is **25 queries/day × 25 series**. A full refresh of the D-19 plan's 528 series takes 22 POSTs plus 1 probe = 23, leaving 2 for retries and conditional `13` requests (the 11 required areas alone: 484 series = 20 + 1 = 21, leaving 4). Send requests one at a time; that stays far below 50 per 10 s.
- Resolved by D-19: the old 40-occupation budget line said 18 + 2 + 1 = "22 of the 25" (the sum was 21). decisions.md now states the 44-occupation budget: 22 + 1 = **23** for 12 areas, 20 + 1 = **21** for the 11 required areas.
- Never retry a 429 on the same day. Write the cursor and exit 0, as doc 02 §5.3 says.
- CI tests must never call the real API (agent file rule). Use the documented-format fixtures in `examples/01-fetch-oews-v1.test.mjs`.
