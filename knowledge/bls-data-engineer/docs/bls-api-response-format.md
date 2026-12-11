# BLS API response JSON: shape, status, messages, no-data and suppressed values
Source: https://www.bls.gov/developers/api_signature.htm; https://www.bls.gov/developers/api_signature_v2.htm; https://www.bls.gov/developers/api_faqs.htm; https://download.bls.gov/pub/time.series/oe/oe.footnote; https://download.bls.gov/pub/time.series/oe/oe.txt; https://www.bls.gov/oes/oes_ques.htm
Retrieved: 2026-12-11

## Shape (as documented)
```json
{
  "status": "REQUEST_SUCCEEDED",
  "responseTime": 16,
  "message": [],
  "Results": [ { "series": [ {
      "seriesID": "LAUCN040010000000005",
      "data": [ { "year": "2013", "period": "M11", "periodName": "November",
                  "value": "16393", "footnotes": [ { "code": "P", "text": "Preliminary." } ] } ]
  } ] } ]
}
```
- **`Results` is an array** in the v1 samples and the FAQ error example (`"Results":[{"series":[...]}]`). The v2 "Latest Series" and "Popular Series" samples show **`Results` as an object** (`"Results":{"series":[...]}`). The repo's doc 02 records an object in a live v1 OEWS response. **Parse both shapes.**
- Every field value is a **string**: `year`, `value`, and `latest` (`"true"`). Convert with `Number()` and check `Number.isFinite`.
- `footnotes` is an array of `{code, text}`. **`[{}]` means no footnote** (v1 "specifying years" sample).
- For annual surveys the period is `A01`, with `periodName: "Annual"` and `latest: "true"` on the newest point (v2 optional-parameters sample). In BLS data files, annual averages use `M13`/`Q05`/`S03` (oe.txt §3). OEWS values use `A01`.

## Status and messages
- The only status shown in the docs is `REQUEST_SUCCEEDED`. The pages read don't list the failure strings, so **treat any other status as a failed query** and log `message[]`.
- `REQUEST_SUCCEEDED` **does not mean every series has data.** The FAQ example returns `REQUEST_SUCCEEDED` with `message: ["Invalid Series for Series ..."]` and that series' `data: []`. Decide success **per series** from its own `data[]`.
- Documented message forms: "Series does not exist", "Invalid Series for Series …", "Database is locked for Series …", "No Data Available for Series …" (see `bls-api-limits.md`).

## OEWS-specific values and footnotes (oe.footnote)
| Code | Text (shortened) | Handling |
|---|---|---|
| 1 | detailed occupations don't sum to totals; self-employed excluded | info |
| 2 | annual = hourly × 2,080; where hourly isn't published, annual comes from survey data | info (backs D-04) |
| 3 | definition of relative standard error | info |
| 4 | some non-full-time-year-round occupations are reported hourly-only or annual-only | expect missing 08 or 13 |
| 5 | "equal to or greater than $115.00 per hour or $239,200 per year" | keep the value, set `topCoded: true` |
| 8 | "Estimate not released." | `published: false, reason: "suppressed"` |

From the OEWS FAQ ("Why are there no estimates for a particular occupation in a specific area…"):
- Estimates can be withheld for quality or confidentiality, and **BLS won't say which reason applies**. Unpublished estimates "cannot be made available to the public".
- If only one of employment or wage is publishable, the occupation appears and the missing estimate carries the footnote **"Estimate not released."** If neither is publishable, **the occupation is not shown at all**. Via the API, that series has no data, or doesn't exist for that area.
- Starting with the May 2025 estimates, OEWS publishes specific values for many percentiles that used to be shown only with the $115/$239,200 top-code footnote. So top-coding is now rarer.
- The docs pages read do not say what string the API puts in `value` for a suppressed cell. Code must not depend on `"-"`. It should treat footnote 8, an empty string, or any non-numeric value as suppressed.

## Parser rules (implemented in `examples/01-fetch-oews-v1.mjs`)
1. HTTP not 2xx → throw. 429 and 5xx are "retryable" but cost a query.
2. `status !== "REQUEST_SUCCEEDED"` → throw, keeping `message[]`.
3. Flatten `Results` (array or object) → find the series by `seriesID`.
4. Series missing → `series-missing`. `data: []` → `no-data`, or `invalid-series` if a message says so.
5. Pick the observation with `latest === "true"`, else the newest `A01`.
6. Footnote 8, or a value that is empty or non-numeric or ≤ 0 → `suppressed`. Footnote 5 → `topCoded`.

## What this means for LumenAI
- The snapshot copies BLS faithfully. An unpublished cell is stored as `published: false` with a reason. The **app** then falls back metro → Florida → national with a visible label, and never shows an invented wage (agent personality: "rather show 'not available' than a guessed wage").
- Derived monthly and annual figures exist only when `published: true` (D-04).
