# BLS Public Data API: v1 and v2 request signatures
Source: https://www.bls.gov/developers/api_signature.htm (v1, last modified Oct 16, 2014); https://www.bls.gov/developers/api_signature_v2.htm (v2, last modified Oct 5, 2020); https://www.bls.gov/developers/api_faqs.htm
Retrieved: 2026-12-11

## Rules for every signature
- Every request needs an HTTP method, a RESTful URL and at least one series ID.
- Series IDs may contain `_`, `-` and `#`, but **no lower-case letters and no other special characters**. OEWS IDs are digits and capitals only.
- Years must be four digits in numeric form (`"2025"`, not `"25"`).
- If you send JSON, set `Content-Type: application/json`, or BLS returns **415 Unsupported Media Type** (FAQ).
- The FAQ says v1 signatures work with v2 too.

## Version 1.0 (no registration). LumenAI uses this one (D-03)
Base URL: `https://api.bls.gov/publicAPI/v1/timeseries/data/`

| Signature | Method | How to call it | Data returned |
|---|---|---|---|
| Single series | `GET` | append the series ID to the URL: `.../data/OEUM004530000000043303108` | the past 3 years |
| Multiple series | `POST` | JSON body `{"seriesid":["S1", ..., "SN"]}`, **up to 25 IDs** | the past 3 years |
| One or more series, specifying years | `POST` | `{"seriesid":[...], "startyear":"2025", "endyear":"2025"}`, a span of **up to 10 years** | the years asked for |

v1 has **no** `registrationkey`, `catalog`, `calculations`, `annualaverage` or `aspects` parameters (FAQ table: no net/percent changes, no optional annual averages, no catalog in v1).

## Version 2.0 (free registration key). Documented here, not used (D-03)
Base URL: `https://api.bls.gov/publicAPI/v2/timeseries/data/` (an Excel variant adds `.xlsx`)

| Signature | Method | Details |
|---|---|---|
| Single series | `GET` | `.../data/<series_id>`, past 3 years; parameters optional |
| Multiple series | `POST` | `Content-Type: application/json`, up to **50** IDs. A form-encoded variant (`application/x-www-form-urlencoded`, `seriesid=a,b&registrationkey=...`) also exists |
| One or more series with optional parameters | `POST` | the JSON body below, a span of up to **20 years** |
| Latest series | `GET` | `.../data/<series_id>?latest=true`: the most recent data point |
| Popular series | `GET` | `https://api.bls.gov/publicAPI/v2/timeseries/popular[?survey=XX]` |
| All surveys / single survey | `GET` | `https://api.bls.gov/publicAPI/v2/surveys` and `.../surveys/<abbr>` |

The v2 optional-parameters body:
```json
{ "seriesid": ["Series1", "SeriesN"], "startyear": "2025", "endyear": "2025",
  "catalog": false, "calculations": false, "annualaverage": false, "aspects": false,
  "registrationkey": "<32-char key>" }
```
- `catalog`, `calculations`, `annualaverage` and `aspects` **default to false**. They need a registration key.
- `calculations` gives net and percent changes (1, 3, 6 and 12 months, for some series). `annualaverage` gives annual averages. `catalog` gives series metadata; the FAQ says it is "only available for a select number of surveys". `aspects` gives extras such as relative standard error.
- The v2 sample response shows the period `A01` / `"periodName":"Annual"` and `"latest":"true"` for an annual survey. OEWS values use the same period code.

## Request examples for OEWS (v1)
```bash
# GET: one series, the past 3 years (1 query)
curl https://api.bls.gov/publicAPI/v1/timeseries/data/OEUM004530000000043303108
# POST: up to 25 series, a fixed year (1 query)
curl -X POST -H 'Content-Type: application/json' \
  -d '{"seriesid":["OEUM004530000000043303108","OEUN000000000000043303108"],"startyear":"2025","endyear":"2025"}' \
  https://api.bls.gov/publicAPI/v1/timeseries/data/
```

## What this means for LumenAI
- D-03: the fetch script only uses the **v1** URL. It never sends `registrationkey`, and it has no v2 code path that could leak a key into the client. The v2 parameters above are reference only. Changing to v2 would need an owner decision.
- Use the **POST with startyear = endyear** form for the bulk run, so each series returns one observation. Use the GET form only for the one-series release probe.
- Validate IDs (upper case, 25 characters) **before** sending (see `examples/02-series-id.mjs`): a bad ID still uses up one of the 25 daily queries.
- All of this runs at build/refresh time in GitHub Actions (D-05). The PWA never calls api.bls.gov.
