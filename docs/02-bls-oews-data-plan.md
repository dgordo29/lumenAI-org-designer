# 02 — BLS OEWS Wage Data Plan

> **Owner decisions in [decisions.md](decisions.md) override this doc** wherever they differ (2026-12-11). This doc keeps the research and the options considered.

**Status:** research and design, ready to implement · **Researched:** 2026-12-11 · **Updated:** 2026-12-11 for D-19 (44 occupations), D-04 and D-29; 2026-12-12 for D-36 to D-39 (round three) · **Companion config:** [`docs/data/oews-series-plan.json`](data/oews-series-plan.json)

LumenAI Org Designer compares what each proposed AI-agent role costs per month with the local **median wage** for the human occupation it would cover. The figures come from the U.S. Bureau of Labor Statistics (BLS) Occupational Employment and Wage Statistics (OEWS) program. This document is the plan the implementing agents follow: what to fetch, how to fit inside the free API limits, how to build and refresh a static snapshot, and what to fall back to.

> **Round three (2026-12-12), D-36 to D-39.** What changed, and where the source of truth now lives:
> - **D-36:** the snapshot is **server-only**. Netlify Functions import it; the browser never downloads it and the service worker does not precache it (§9).
> - **D-37:** datatype `13` (annual median) is allowed for **any** occupation with no hourly median; then `medianHourly = annual ÷ 2,080`, labeled derived (§3.4).
> - **D-38:** retries with backoff (2 s, 4 s, 8 s plus up to 25% jitter, at most 4 attempts, every attempt counts toward the 25/day budget), a resume cursor kept in the Actions cache, and both fallbacks built into the script (OEWS downloadable files, then PayCrunch for Florida statewide only). **National and Florida statewide are both required**: all 12 areas, 528 series = 22 queries + 1 probe = 23 of 25 (§5, §6, §7, §8).
> - **D-39:** economics golden tests: $24.18/hour → $4,191.12/month and $50,294.40/year (`tests/economics-golden.mjs`).
> - The implemented script (`scripts/fetch-oews.mjs`) and its tests (`scripts/fetch-oews.test.mjs`) are the source of truth for the snapshot shape and cursor shape. The sketches in §5.3, §6.3 and §6.5 below are the original design and are kept for the reasoning; where they differ, the script wins.

> **Hard rule:** the live app never calls BLS (or any wage source) while a visitor is using it. All wage data is fetched at build or refresh time, checked, and shipped as a static JSON snapshot.

---

## 1. Key facts (verified 2026-12-11)

| Fact | Value | Source |
|---|---|---|
| Latest OEWS release | **May 2025** estimates, published **2026-05-15** | [bls.gov/oes](https://www.bls.gov/oes/) (news release dated 05/15/2026); [tables.htm](https://www.bls.gov/oes/tables.htm) (last modified May 15, 2026) |
| Next release | **May 2026** estimates on **2027-04-08** | [BLS notice, modified Dec 3, 2026](https://www.bls.gov/oes/notices/2026/may-2026-estimates.htm) |
| API code for the current release | `oe.release` = `2025A01` → "May 2025" | [oe.release](https://download.bls.gov/pub/time.series/oe/oe.release) |
| API `year` / `period` for OEWS values | `"year":"2025"`, `"period":"A01"`, `"periodName":"Annual"`, `"latest":"true"` | Live API response captured via Firecrawl for `OEUM003310000000043303108` (see §3.3) |
| History in the API | **Only the latest release is served.** Asking for 2023–2024 returned `"No Data Available for Series … Year: 2023"` (and 2024) | Same live response |
| Coverage | About 830 occupations (2018 SOC); nation, states, about 530 MSAs and nonmetro areas | [Technical note](https://www.bls.gov/news.release/ocwage.tn.htm) |
| Area definitions | The May 2025 estimates use **OMB Bulletin 23-01** MSAs. They were first adopted with the May 2024 estimates. | [Technical note](https://www.bls.gov/news.release/ocwage.tn.htm); [May 2024 tech notes](https://www.bls.gov/oes/current/oes_tec.htm) |
| Update cadence | Once a year. The `oe.txt` file says "normally in March"; recent releases came in April or May. | [oe.txt](https://download.bls.gov/pub/time.series/oe/oe.txt); release dates above |
| Annual wage convention | Annual = hourly × **2,080** hours. Where hourly wages are not published, annual figures come straight from survey data. | [oe.footnote](https://download.bls.gov/pub/time.series/oe/oe.footnote) code 2; [OEWS FAQ](https://www.bls.gov/oes/oes_ques.htm) |
| API v1 (no key) | 25 queries/day, 25 series/query, 10 years/query, 50 requests per 10 s, no metadata or annual averages; HTTP 429 when limits are exceeded | [API FAQ](https://www.bls.gov/developers/api_faqs.htm) (modified Aug 30, 2023) |
| API v2 (free key) | 500 queries/day, 50 series/query, 20 years/query | [API FAQ](https://www.bls.gov/developers/api_faqs.htm) |

The OEWS reference period is **May of the data year**. Wages collected in the five earlier semiannual panels are adjusted to that May date ([FAQ](https://www.bls.gov/oes/oes_ques.htm); [tech note](https://www.bls.gov/news.release/ocwage.tn.htm)). Always show the data year as **"May 2025"**, never "2025 average". The release also means "published May 2026", so show both dates where there is room.

---

## 2. BLS API v1 signatures

From [api_signature.htm](https://www.bls.gov/developers/api_signature.htm):

| Use | Method | URL | Body |
|---|---|---|---|
| Single series (past 3 years) | `GET` | `https://api.bls.gov/publicAPI/v1/timeseries/data/<SERIES_ID>` | — |
| Multiple series (≤25) | `POST` | `https://api.bls.gov/publicAPI/v1/timeseries/data/` | `{"seriesid":["S1",…,"SN"]}` |
| One or more series with years (≤10-year span) | `POST` | same URL | `{"seriesid":[…],"startyear":"2025","endyear":"2025"}` |

Rules from the same page: series IDs must be **upper case**, and years must be four digits. The response shape is:

```json
{
  "status": "REQUEST_SUCCEEDED",
  "responseTime": 21,
  "message": ["No Data Available for Series OEUM003310000000043303108 Year: 2023", "..."],
  "Results": { "series": [
    { "seriesID": "OEUM003310000000043303108",
      "data": [ { "year": "2025", "period": "A01", "periodName": "Annual",
                  "latest": "true", "value": "24.18", "footnotes": [ {} ] } ] } ] }
}
```

Parsing notes that matter:

- **`Results` can be an array or an object.** The official v1 samples and the FAQ error example show `"Results":[{"series":[…]}]`; the live OEWS response above (and the v2 samples) show an object. Accept both (see [`knowledge/bls-data-engineer/docs/bls-api-response-format.md`](../knowledge/bls-data-engineer/docs/bls-api-response-format.md)).
- **`status: "REQUEST_SUCCEEDED"` can still carry warnings in `message[]`.** Treat `message` as information. Decide whether each series succeeded from its own `data[]`. Other statuses (`REQUEST_NOT_PROCESSED`, a daily-threshold message) mean a failed query.
- `value` is a **string**. Parse it with `Number()`. Treat `""`, `"-"`, or anything non-numeric as missing.
- `footnotes` is an array of `{code,text}`. An array holding one empty object means no footnote. The OEWS footnote codes are listed in [oe.footnote](https://download.bls.gov/pub/time.series/oe/oe.footnote). The ones that matter here are **2** (annual = hourly × 2,080 unless hourly is not published), **4** (wages for occupations that don't work full-time year-round are published as hourly-only or annual-only), **5** ("equal to or greater than $115.00 per hour or $239,200 per year", meaning the value is top-coded) and **8** ("Estimate not released").
- A series with no data comes back with an empty `data` array, or is missing, and gets a "No Data Available" message. Treat it as "not published for this area", not as an error.

---

## 3. OEWS series IDs

### 3.1 Format

From [oe.txt](https://download.bls.gov/pub/time.series/oe/oe.txt), section 4 (example `OEUM000040000000000000001`):

| Part | Length | Value |
|---|---|---|
| Survey | 2 | `OE` |
| Seasonal | 1 | `U` (not seasonally adjusted) |
| Area type | 1 | `N` National · `S` State · `M` Metropolitan or nonmetropolitan area ([oe.areatype](https://download.bls.gov/pub/time.series/oe/oe.areatype)) |
| Area code | 7 | National `0000000`; state = 2-digit FIPS + `00000` (Florida `1200000`); MSA = `00` + 5-digit CBSA code (Miami `0033100`) ([oe.area](https://download.bls.gov/pub/time.series/oe/oe.area)) |
| Industry | 6 | `000000` = cross-industry. State and metro areas only publish cross-industry. |
| Occupation | 6 | SOC code without the hyphen (`43-3031` → `433031`) ([oe.occupation](https://download.bls.gov/pub/time.series/oe/oe.occupation)) |
| Data type | 2 | See §3.2 |

That is 25 characters in total. Templates:

```
National : OEUN0000000000000{occ6}{dt}     e.g. OEUN000000000000043303108
Florida  : OEUS1200000000000{occ6}{dt}     e.g. OEUS120000000000043303108
MSA      : OEUM00{cbsa5}000000{occ6}{dt}   e.g. OEUM003310000000043303108
```

### 3.2 Data type codes ([oe.datatype](https://download.bls.gov/pub/time.series/oe/oe.datatype))

| Code | Name | Code | Name |
|---|---|---|---|
| 01 | Employment | 10 | Hourly 90th percentile wage |
| 02 | Employment percent RSE | 11 | Annual 10th percentile wage |
| 03 | Hourly mean wage | 12 | Annual 25th percentile wage |
| 04 | Annual mean wage | **13** | **Annual median wage** |
| 05 | Wage percent RSE | 14 | Annual 75th percentile wage |
| 06 | Hourly 10th percentile wage | 15 | Annual 90th percentile wage |
| 07 | Hourly 25th percentile wage | 16 | Employment per 1,000 jobs |
| **08** | **Hourly median wage** | 17 | Location quotient |
| 09 | Hourly 75th percentile wage | | |

**Used by this plan:** `08` (primary), `13` (only when needed, see §5), and optionally `01` (employment, to show "n jobs locally"; it is outside the base budget).

### 3.3 Live verification

Two v1 GET calls were made through Firecrawl's fetcher, because this container cannot reach api.bls.gov directly:

| Series | Meaning | Value (2025 A01) |
|---|---|---|
| `OEUM003310000000043303108` | Bookkeeping clerks, Miami MSA, hourly median | `24.18` |
| `OEUM003310000000043303113` | Same, annual median | `50300` |

24.18 × 2,080 = 50,294.40, but BLS published **50,300**. BLS multiplies the **unrounded** hourly figure, and published annual wages are rounded (observed values end in 0; [oe.txt](https://download.bls.gov/pub/time.series/oe/oe.txt) states only nearest-dollar storage). **A derived annual figure can therefore differ from the official one by roughly ±$15** (0.005 × 2,080 = $10.40 from the hourly rounding, plus the published rounding). That is negligible for a monthly cost comparison, but any derived value must carry `derived: true`.

### 3.4 Hourly-only and annual-only occupations

The [technical note](https://www.bls.gov/news.release/ocwage.tn.htm) says employers report **annual rates** for occupations typically paid annually but not working 2,080 hours, "such as teachers, pilots, and flight attendants". For some entertainment workers, **only an hourly wage** is reported. Footnotes 2 and 4 in [oe.footnote](https://download.bls.gov/pub/time.series/oe/oe.footnote) say the same thing.

None of the 44 occupations (§4, D-19) are in those groups, so **hourly median (08) is expected for all of them.** The script still has to handle both cases generically:

- **Hourly missing (annual-only):** request `13` for that pair. Set `medianAnnual` = official value (`source: bls-api-v1, datatype 13`), `medianHourly = annual ÷ 2,080` with `derived: true`, and `payBasis: "annual-only"` (decision note under D-03/D-04).
- **Annual missing (hourly-only):** keep `medianHourly`, set `medianAnnual = null` and `payBasis: "hourly-only"`. The UI then uses hourly × the expected hours of the agent role, not a full year.

---

## 4. Scope: areas and occupations

### 4.1 The ten largest Florida MSAs

Ranking uses the April 1, 2024 population estimates on OMB 23-01 delineations, published by the Florida Office of Economic and Demographic Research from Census and BEBR data ([EDR PDF](https://edr.state.fl.us/Content/population-demographics/data/MSA-2024-2023Delineation.pdf)). Area codes and names are copied exactly from the current OEWS area file ([oe.area](https://download.bls.gov/pub/time.series/oe/oe.area)).

| # | OEWS area name (exact) | CBSA | OEWS area code | Pop. 2024 (Apr 1) |
|---|---|---|---|---|
| 1 | Miami-Fort Lauderdale-West Palm Beach, FL | 33100 | `0033100` | 6,302,634 |
| 2 | Tampa-St. Petersburg-Clearwater, FL | 45300 | `0045300` | 3,375,273 |
| 3 | Orlando-Kissimmee-Sanford, FL | 36740 | `0036740` | 2,889,412 |
| 4 | Jacksonville, FL | 27260 | `0027260` | 1,763,326 |
| 5 | North Port-Bradenton-Sarasota, FL | 35840 | `0035840` | 934,383 |
| 6 | Cape Coral-Fort Myers, FL | 15980 | `0015980` | 827,016 |
| 7 | Lakeland-Winter Haven, FL | 29460 | `0029460` | 826,090 |
| 8 | Deltona-Daytona Beach-Ormond Beach, FL | 19660 | `0019660` | 730,953 |
| 9 | Palm Bay-Melbourne-Titusville, FL | 37340 | `0037340` | 653,703 |
| 10 | Port St. Lucie, FL | 38940 | `0038940` | 550,599 |
| — | *(#11, excluded)* Pensacola-Ferry Pass-Brent, FL | 37860 | `0037860` | 544,341 |
| — | Florida (statewide) | — | `1200000` (type S) | 23,014,551 |
| — | National | — | `0000000` (type N) | — |

Notes:

- **#6 and #7 are separated by only 926 people, and #10 and #11 by about 6,000.** The Census Bureau's Vintage 2024 (July 1) estimate puts Port St. Lucie at 556,336 ([Census press release](https://www.census.gov/newsroom/press-releases/2025/population-estimates-counties-metro-micro.html)), which keeps it above Pensacola. If budget allows, adding Pensacola (`0037860`) costs 44 series (2 queries), and it is the first area to add (it is not in the starter config).
- The OMB 23-01 names now in OEWS include *Wildwood-The Villages*, *Crestview-Fort Walton Beach-Destin* and *Sebastian-Vero Beach-West Vero Corridor* ([oe.area](https://download.bls.gov/pub/time.series/oe/oe.area)). Use the area file's names verbatim, never names from older (pre-May 2024) OEWS data or other datasets. The May 2024 technical notes warn that the 23-01 update renamed, recomposed, added and removed MSAs ([oes_tec.htm](https://www.bls.gov/oes/current/oes_tec.htm)).
- Map a user's city or ZIP code to an MSA with the county lists in the official definitions file [area_definitions_m2025.xlsx](https://www.bls.gov/oes/area_definitions_m2025.xlsx), cited by the [technical note](https://www.bls.gov/news.release/ocwage.tn.htm). The ten metros cover these counties: Miami-Dade, Broward, Palm Beach; Hernando, Hillsborough, Pasco, Pinellas; Lake, Orange, Osceola, Seminole; Baker, Clay, Duval, Nassau, St. Johns; Manatee, Sarasota; Lee; Polk; Flagler, Volusia; Brevard; Martin, St. Lucie ([EDR PDF](https://edr.state.fl.us/Content/population-demographics/data/MSA-2024-2023Delineation.pdf)). Any other Florida location falls back to the **Florida statewide** figure.

### 4.2 Forty-four small-business occupations (2018 SOC)

D-19 sets the list at **44 occupations**: the original 40 below plus four added for the D-15 sample company's human roles (table after the main one). Every code and title in the main table was checked against the OEWS occupation file ([oe.occupation](https://download.bls.gov/pub/time.series/oe/oe.occupation)). The "PC-FL" column shows whether the PayCrunch fallback (§8.2) has a Florida state median for that code: **only 21 of the original 40 do.**

| SOC | Title (OEWS) | PC-FL | SOC | Title (OEWS) | PC-FL |
|---|---|---|---|---|---|
| 11-1021 | General and Operations Managers | ✓ | 41-2031 | Retail Salespersons | ✗ |
| 11-2021 | Marketing Managers | ✓ | 41-3091 | Sales Reps of Services, Except Advertising, Insurance, Financial Services, and Travel | ✗ |
| 11-2022 | Sales Managers | ✓ | 41-4012 | Sales Reps, Wholesale and Manufacturing, Except Technical and Scientific Products | ✗ |
| 11-3012 | Administrative Services Managers | ✗ | 41-9041 | Telemarketers | ✗ |
| 11-3031 | Financial Managers | ✓ | 43-1011 | First-Line Supervisors of Office and Administrative Support Workers | ✗ |
| 13-1071 | Human Resources Specialists | ✓ | 43-3011 | Bill and Account Collectors | ✗ |
| 13-1082 | Project Management Specialists | ✗ | 43-3021 | Billing and Posting Clerks | ✗ |
| 13-1111 | Management Analysts | ✓ | 43-3031 | Bookkeeping, Accounting, and Auditing Clerks | ✓ |
| 13-1151 | Training and Development Specialists | ✓ | 43-3051 | Payroll and Timekeeping Clerks | ✓ |
| 13-1161 | Market Research Analysts and Marketing Specialists | ✓ | 43-4051 | Customer Service Representatives | ✓ |
| 13-2011 | Accountants and Auditors | ✓ | 43-4161 | Human Resources Assistants, Except Payroll and Timekeeping | ✗ |
| 13-2082 | Tax Preparers | ✗ | 43-4171 | Receptionists and Information Clerks | ✗ |
| 15-1232 | Computer User Support Specialists | ✓ | 43-5032 | Dispatchers, Except Police, Fire, and Ambulance | ✓ |
| 15-1244 | Network and Computer Systems Administrators | ✓ | 43-5071 | Shipping, Receiving, and Inventory Clerks | ✓ |
| 15-1254 | Web Developers | ✗ | 43-6011 | Executive Secretaries and Executive Administrative Assistants | ✗ |
| 15-1255 | Web and Digital Interface Designers | ✓ | 43-6013 | Medical Secretaries and Administrative Assistants | ✗ |
| 23-2011 | Paralegals and Legal Assistants | ✓ | 43-6014 | Secretaries and Administrative Assistants, Except Legal, Medical, and Executive | ✗ |
| 27-1024 | Graphic Designers | ✓ | 43-9021 | Data Entry Keyers | ✗ |
| 27-3031 | Public Relations Specialists | ✓ | 43-9041 | Insurance Claims and Policy Processing Clerks | ✓ |
| 27-3043 | Writers and Authors | ✓ | 43-9061 | Office Clerks, General | ✗ |

Added by D-19 (titles from D-19; PayCrunch Florida coverage not yet checked):

| SOC | Title (OEWS) | PC-FL |
|---|---|---|
| 11-9141 | Property, Real Estate, and Community Association Managers | not checked |
| 41-9021 | Real Estate Brokers | not checked |
| 41-9022 | Real Estate Sales Agents | not checked |
| 49-9071 | Maintenance and Repair Workers, General | not checked |

Agent and hybrid roles must still map to a listed occupation. The four additions are mainly for costing the sample company's human roles (property managers, owner/broker, leasing agent, maintenance technicians). The plan file is [`docs/data/oews-series-plan.json`](data/oews-series-plan.json).

Social media work has no SOC code of its own. Map "social media manager" agent roles to **27-3031** or **13-1161**, and keep that mapping table in app code, not in the snapshot.

---

## 5. Query budget: the plan that fits v1

### 5.1 The math

Counts use the 44 occupations of D-19.

| Option | Series | Queries at 25/query | Fits 25/day? |
|---|---|---|---|
| 44 occ × 12 areas (10 metros + FL + US) × {08, 13} | 1,056 | 43 (42.2 → 43) | ✗ |
| 44 occ × 11 areas (10 metros + FL) × {08} | 484 | 20 (19.4 → 20) | ✓ 21 with the probe, 4 spare (superseded: D-38 requires national too) |
| **44 occ × 12 required areas (10 metros + FL + US) × {08}** (D-38) | **528** | **22** (21.1 → 22) | ✓ 23 with the probe, 2 spare |
| 44 × 12 × {08, 13} on **v2 key** (50/query) | 1,056 | 22 | ✓ out of 500 (not used, D-03) |

### 5.2 Recommended v1 plan (one run, one UTC day)

1. **Probe (1 query, monthly or on demand):** `GET` one sentinel series, `OEUN000000000000043303108`. If the returned `year` is the same as `snapshot.dataYear`, stop: nothing new. This is the only BLS call a routine monthly check makes.
2. **Required fetch (22 queries, D-38):** datatype `08` for 44 occupations × all 12 required areas (10 metros + Florida `1200000` + national `0000000`), POSTed in batches of ≤25 with `startyear = endyear = <probe year>`. Fixing the years keeps the payload to one observation per series and guards against a future change in how many years the API retains. Florida statewide is the fallback for metro cells BLS suppresses.
3. **National is required (D-38)** and is part of step 2: it is the app's last fallback and the benchmark. The script orders the batches metros → Florida → national.
4. **Conditional (0–N queries, expected 0):** `13` for any pair where `08` was empty (D-37), plus a 5-series validation sample (fits into the same 25-ID batch) to confirm the 2,080 rule still holds within ±$20.
5. **Derive** `medianMonthly = round2(medianHourly × 173.33)` and `medianAnnual = round2(medianHourly × 2080)` (cents, not whole dollars: $24.18 → $50,294.40, D-39), both listed in `derivedFields`.

Total (D-19, D-38): 1 + 22 = **23 of the 25 daily v1 queries**, leaving **2 for retries** and conditional `13` requests. The script keeps its own counter (`budget.maxQueriesPerDay − reserve`, reserve = 2) and never plans more than 23 queries; retries and step 4 spend from the reserve. Anything unfinished goes to the resume cursor (§5.3).

### 5.3 Resume cursor (spreading across days)

If the budget runs out (because of 429s, retries, the daily threshold, or more occupations later), the script writes `data/.oews-cursor.json` and exits with code 0. As built (D-38), the cursor carries the finished entries itself, so there is no separate partial file:

```json
{ "$schemaVersion": 1, "dataYear": "2025", "utcDay": "2026-12-12", "startedAt": "2026-12-12T11:17:00Z",
  "queriesUsed": 25, "stopReason": "budget",
  "pending": ["OEUN000000000000043303108", "..."], "need13": [], "entries": [ { "...": "finished cells" } ] }
```

The next run loads the cursor, skips the probe, and continues. On the same UTC day it carries `queriesUsed` forward so it never goes past 25; on a new day the budget starts again. When a run completes, the script overwrites the cursor with a small `{ "done": true }` marker instead of deleting it, so an older cursor restored from the Actions cache can't be replayed. The workflow keeps the cursor in the Actions cache (`actions/cache` restore and save), not on a branch, and `data/.oews-cursor.json` is in `.gitignore`. The snapshot is only replaced once **all required series** are fetched, or have been explicitly confirmed as unpublished.

### 5.4 Option not taken: a v2 key (decision D-03 keeps v1, no key)

A free v2 key ([registration](https://data.bls.gov/registrationEngine/)) gives 500 queries/day and 50 series/query ([API FAQ](https://www.bls.gov/developers/api_faqs.htm)). Both `08` and `13` for all 12 areas (960 series) then take 20 queries, with no derivation, no cursor and plenty of headroom. Store it as the `BLS_API_KEY` GitHub secret and send it as `"registrationkey"` in the v2 POST body to `https://api.bls.gov/publicAPI/v2/timeseries/data/` ([v2 signatures](https://www.bls.gov/developers/api_signature_v2.htm)). The key only lives in CI, never in the client bundle. The script supports both modes, and v1 stays the zero-setup default.

---

## 6. `scripts/fetch-oews.mjs` design

### 6.1 Inputs and outputs

- **Input:** `docs/data/oews-series-plan.json`, which may move to `config/oews-series-plan.json`. It holds the occupations, the areas, the data type codes, API limits and the expected release.
- **Env:** `BLS_API_KEY` (optional; switches to v2), `OEWS_SOURCE` (`auto|api|xlsx|paycrunch`), `OEWS_DRY_RUN=1` (prints the batches and the query count without calling anything).
- **Output:** `data/wages-snapshot.json`, which the site imports at build time, plus `data/wages-diff-report.md` for review.

### 6.2 Pipeline

1. **Build series IDs** from the config. Assert `/^OEU[NSM]\d{7}000000\d{6}\d{2}$/` (25 characters, upper case).
2. **Probe** (§5.2 step 1). Exit early if nothing has changed.
3. **Batch** IDs into chunks of ≤25 (v1) or ≤50 (v2). Planned queries must be ≤ `maxQueriesPerDay − reserveQueriesForRetries`.
4. **Send** POST requests one at a time (no parallelism), with a gap of `minDelayMsBetweenRequests` (1.5 s, far below 50 per 10 s). Headers: `Content-Type: application/json`, plus a descriptive `User-Agent` such as `LumenAI-OrgDesigner-DataBot/1.0 (+https://<site>/about; contact: <project email>)`. A contact in the User-Agent is a courtesy convention so BLS can reach the operator instead of blocking the IP. The BLS API FAQ does not require it.
5. **Retry (D-38):** on HTTP 429/500/502/503/504 or network errors, retry with exponential backoff and up to 25% jitter (2 s, 4 s, 8 s; at most 4 attempts in total). Each retry counts against the daily budget. A response body whose status is `REQUEST_NOT_PROCESSED`, or whose message mentions the daily threshold, stops the run immediately and writes the cursor. Do not retry it.
6. **Parse** each series: take the `data[]` entry where `year === dataYear && period === "A01"`. Value: `Number(v)`, valid only if finite and > 0. Read footnote codes 5 (top-coded: keep the value as a lower bound and set `topCoded: true`) and 8 (not released: set to null).
7. **Fill gaps** in this order: `08` → `13` (annual-only, D-37) → mark `published: false` when BLS suppressed the cell. The **app**, not the script, falls back to Florida statewide, then national, so the snapshot stays a faithful copy of BLS. Cells the API never answered (budget, threshold, blocked IP) are different: the script fills those from the OEWS files, then PayCrunch (§8), unless run with `--no-fallbacks`.
8. **Validate** (§6.4), **diff** against the current snapshot, then write atomically (temp file + rename).

### 6.3 Snapshot schema (as built; one schema for the script and the app)

`scripts/fetch-oews.mjs` writes `data/wages-snapshot.json`; `netlify/functions/_lib/wages.ts` reads and validates it (`parseSnapshot`). An earlier draft of this section used a `records[]` layout with nested series IDs; the built layout is `entries[]`, one flat object per cell:

```json
{
  "$schemaVersion": 1,
  "seed": false,
  "generatedAt": "2026-12-11T14:09:31.000Z",
  "release": { "label": "May 2025", "apiYear": "2025", "apiPeriod": "A01", "releasedOn": "2026-05-15" },
  "formulas": { "medianMonthly": "medianHourly * 173.33 (derived)", "medianAnnual": "medianHourly * 2080 (derived)" },
  "queriesUsed": 23, "sources": { "api": 528 }, "complete": true,
  "entries": [
    { "key": "43-3031|0033100", "seriesId": "OEUM003310000000043303108", "soc": "43-3031", "title": "Bookkeeping, Accounting, and Auditing Clerks",
      "areaCode": "0033100", "areaType": "M", "areaName": "Miami-Fort Lauderdale-West Palm Beach, FL",
      "source": "bls-api-v1", "fetchedAt": "2026-12-11T14:09:31.000Z", "dataYear": "2025", "published": true,
      "medianHourly": 24.18, "medianMonthly": 4191.12, "medianAnnual": 50294.4,
      "derivedFields": ["medianMonthly", "medianAnnual"], "topCoded": false }
  ]
}
```

- `source` is `bls-api-v1`, `oews-xlsx` or `paycrunch-state` (the last also sets `lowerFidelity: true`). An annual-only cell (D-37) has `annualOnly: true` and `derivedFields: ["medianHourly", "medianMonthly"]`. A suppressed cell has `published: false` and `unpublishedReason`; the app then falls back (metro, Florida statewide, national).
- **Seed (shipped state).** Until the first real refresh, the committed file has `seed: true`, `complete: false` and exactly one entry: Miami 43-3031 hourly median 24.18 (series `OEUM003310000000043303108`, 2025 A01, retrieved 2026-12-11, §3.3). Every other cell is absent, and `wages.ts` returns `status: "pending"` with the note "Local median wage not loaded yet for this occupation." (the operator instruction lives only in the snapshot's `seedNote` and the README). The first complete script run writes `seed: false`. To refresh: GitHub Actions, *Refresh wage snapshot*, *Run workflow*, then merge the pull request.
- Monthly and annual figures are always recomputed by `wages.ts` from `medianHourly` (x 173.33 and x 2,080, labeled derived), so a hand-edited derived field cannot reach the report.
- The `13` annual median can differ from hourly x 2,080 by about $6 to $15 (§3.3); both are labeled.

### 6.4 Validation and diff gate (before replacing the snapshot)

The new snapshot replaces the old one only if every check passes:

- Every required cell (all 12 areas, D-38) is either filled or `published:false`; otherwise the script keeps the old snapshot and writes the cursor. At most 10% of metro cells may be unpublished, and **national must be 100% filled.** (The 10% and 100% gates are still to build; today the script enforces "every cell answered" and the never-downgrade rule.)
- `0 < medianHourly ≤ 115` and `|derived − official| ≤ 20` for the 13-validation sample.
- Sanity: a metro median should be within ×0.5 to ×2 of national, otherwise flag it. Year-over-year change per cell should be within ±25%, otherwise flag it. Flags go in the report and don't block, but more than 10% flagged blocks.
- `dataYear` must be ≥ the existing snapshot's year (never downgrade).
- The diff report lists added/removed cells, the 10 largest moves, and the source mix. In CI it becomes the pull request body (§7).

### 6.5 Code sketch

```js
// scripts/fetch-oews.mjs  (Node 20+, global fetch)
import fs from 'node:fs/promises';
const cfg = JSON.parse(await fs.readFile('docs/data/oews-series-plan.json', 'utf8'));
const KEY = process.env.BLS_API_KEY;
const API = KEY ? cfg.api.v2Upgrade.endpoint : cfg.api.endpoint;
const PER = KEY ? 50 : cfg.api.maxSeriesPerQuery;
const BUDGET = (KEY ? 500 : cfg.api.maxQueriesPerDay) - cfg.api.reserveQueriesForRetries;
const UA = 'LumenAI-OrgDesigner-DataBot/1.0 (+https://example.org/about; data@example.org)';
let used = 0;

const sid = (a, occ6, dt) => `OEU${a.areaType}${a.areaCode}000000${occ6}${dt}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(ids, year) {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (used >= BUDGET + cfg.api.reserveQueriesForRetries) throw new Error('BUDGET');
    used++;
    const body = { seriesid: ids, startyear: year, endyear: year, ...(KEY && { registrationkey: KEY }) };
    const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': UA }, body: JSON.stringify(body) });
    if ([429, 500, 502, 503, 504].includes(res.status)) { await sleep(2000 * 2 ** attempt + Math.random() * 500); continue; }
    const json = await res.json();
    if (json.status !== 'REQUEST_SUCCEEDED') throw new Error('BLS: ' + json.message?.join('; '));
    // Results is an array in the official v1 samples and an object in some responses: accept both.
    return [json.Results ?? []].flat().flatMap((r) => r?.series ?? []);
  }
  throw new Error('RETRIES_EXHAUSTED');
}

function parse(series, year) {
  const d = series.data?.find((x) => x.year === year && x.period === 'A01');
  const n = d ? Number(d.value) : NaN;
  const codes = (d?.footnotes ?? []).map((f) => f?.code).filter(Boolean);
  if (codes.includes('8') || !Number.isFinite(n) || n <= 0) return null;
  return { value: n, topCoded: codes.includes('5') };
}
// main: probe -> build ids for dt '08' -> chunk(PER) -> post + sleep(1500) -> parse
//   -> retry missing with dt '13' -> derive annual -> validate -> diff -> atomic write
//   -> on BUDGET error: write data/.oews-cursor.json + partial, exit 0
```

---

## 7. Refresh schedule

OEWS changes **once a year**: the next change is due **2027-04-08** ([notice](https://www.bls.gov/oes/notices/2026/may-2026-estimates.htm)). For a few months after each release, BLS may also post corrections, such as the [Columbus, GA-AL mechanical engineers notice](https://www.bls.gov/oes/) about May 2024 data.

**Recommendation: a GitHub Actions scheduled workflow, not a Netlify scheduled function.**

| | GitHub Actions `schedule` | Netlify scheduled function |
|---|---|---|
| Time limit | Hours per job | **30 seconds, not configurable** ([Netlify docs](https://docs.netlify.com/build/functions/scheduled-functions/); [config](https://docs.netlify.com/build/functions/configuration/)). A 20-query paced run takes about 60–90 s. A scheduled function could hand off to a background function (15-minute limit, [docs](https://docs.netlify.com/build/functions/background-functions/)), but that adds a second function and an invocation path to secure. |
| Where the output lives | Commits to the repo, which triggers a Netlify deploy, with review in a PR | Has to be written to Netlify Blobs or committed through the GitHub API, adding a storage path the static app must read at runtime or at the next build |
| Review gate | A PR with the diff report; a human merges it | None by default |
| Caveats | Cron runs in UTC, can be delayed or dropped at the top of the hour, and is **disabled after 60 days without activity in public repos** ([GitHub docs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)) | — |

Workflow `.github/workflows/refresh-wages.yml` (name used by D-05 and D-29):

- `on: schedule: - cron: "17 11 3 * *"` (the 3rd of each month at 11:17 UTC, avoiding minute 0) **plus** `workflow_dispatch`, so the owner can run it once from Actions → *Refresh wage snapshot* → *Run workflow* (D-29; this build environment can't reach `api.bls.gov`). Add an extra daily cron for **April 8–30** and **May 1–20** to catch the release and finish multi-day v1 runs through the resume cursor.
- Steps: checkout → `node scripts/fetch-oews.mjs` → if `data/wages-snapshot.json` changed, open or update a PR (`peter-evans/create-pull-request` or `gh pr create`) whose body is the diff report. The cursor survives between runs in the Actions cache (D-38), not on a branch; the change check looks only at `data/wages-snapshot.json`.
- Most monthly runs make only the 1-query probe.
- **Cloud-IP caveat:** api.bls.gov may throttle or block shared cloud ranges. The [Terms of Service](https://www.bls.gov/developers/termsOfService.htm) reserve the right to block access. The v1 limit counts per IP, and GitHub-hosted runners share IPs, so another tenant may already have used up the day's 25 queries. A v2 key (per-key quota) would avoid this, but D-03 keeps v1 with no key; the resume cursor and the next scheduled or manual run finish the job. As built (D-38), when the API can't finish, the same run fills the missing cells from the OEWS files and then PayCrunch, so the snapshot can still complete; `--no-fallbacks` turns that off.

---

## 8. Fallbacks (in order)

### 8.1 OEWS downloadable files (same data, same release)

From [tables.htm](https://www.bls.gov/oes/tables.htm), May 2025:

| File | URL |
|---|---|
| National | `https://www.bls.gov/oes/special-requests/oesm25nat.zip` |
| State | `https://www.bls.gov/oes/special-requests/oesm25st.zip` |
| Metro and nonmetro | `https://www.bls.gov/oes/special-requests/oesm25ma.zip` |
| All data | `https://www.bls.gov/oes/special-requests/oesm25all.zip` |
| Flat text (time-series format) | `https://download.bls.gov/pub/time.series/oe/` (`oe.data.0.Current`, `oe.series`, …) per [oe.txt](https://download.bls.gov/pub/time.series/oe/oe.txt) |

The URL pattern is `oesm{YY}{nat|st|ma|all}.zip`. As built (D-38), the script uses a small built-in zip reader (`node:zlib` inflateRaw) and a minimal xlsx sheet reader, so it needs no npm dependencies; the original plan was `yauzl`/`unzipper` plus SheetJS (`xlsx`). Filter `AREA ∈ config.areaCodes (5-digit CBSA, or 2-digit state FIPS)`, `OCC_CODE ∈ config.soc`, and `NAICS = 000000` (or I_GROUP = cross-industry) where those columns exist. Read `H_MEDIAN`, `A_MEDIAN` and (optionally) `TOT_EMP`. Column names follow the file's own *Field Descriptions* sheet, so the implementer must read that sheet and fail loudly if the expected headers are missing, rather than hard-coding positions.

Special values in wage cells (confirm against the Field Descriptions sheet in `oesm25ma.zip`):

- `*` means a wage estimate is not available → null.
- `**` means an employment estimate is not available.
- `#` means a wage is ≥ $115.00/hour or $239,200/year → top-coded. The thresholds match footnote 5 in [oe.footnote](https://download.bls.gov/pub/time.series/oe/oe.footnote).
- `~` means fewer than 0.5% of establishments report the occupation.

Cells may be numbers or strings with commas; strip them before `Number()`. Records get `source: "oews-xlsx"` and `derived: false`, since both hourly and annual are published. The `ma` zip is large (tens of MB), which is fine in CI and never needed in the browser. The same User-Agent courtesy applies to `www.bls.gov` downloads.

### 8.2 PayCrunch state-level JSON (lower fidelity, last resort)

The project brief pointed to a listing on `mcp-api.netlify.app`, but scraping that page on 2026-12-11 turned up only a generic "BLS Public Data API" entry, not PayCrunch. The dataset is documented at **[paycrunch.co/api.html](https://paycrunch.co/api.html)** and is listed in [public-apis](https://github.com/public-apis/public-apis) as "US wages for 1,008 occupations and by state, from BLS OEWS May 2025, static JSON, CC BY 4.0".

| Item | Detail |
|---|---|
| Base | `https://paycrunch.co/api/v1` (GitHub Pages, CORS `*`, no key, no rate limit; ETag and Last-Modified headers) |
| Endpoint to use | **`/api/v1/state-wages.json`**: annual `median` and `p90` by state, `employment`, for each occupation |
| Other endpoints | `/index.json` (metadata, `last_updated`), `/jobs.json`, `/jobs/{slug}.json`, `/soc/{code}.json`, `/states.json`, `/openapi.json` |
| Shape | `{ source_release: "BLS OEWS May 2025", last_updated: "2026-10-10", employment_floor: 500, license: "CC-BY-4.0", attribution: "...", occupations: [ { soc: "11-1021", bls_title, areas: [ { area: "Florida", median: 101580, p90: 226080, employment: 236290 } ] } ] }` (fetched 2026-12-11) |
| Coverage | **352 occupations**, state level only (no metros, no hourly figures). States with fewer than 500 employed in an occupation are left out. **Only 21 of the original 40 SOCs have a Florida row** (the four D-19 additions are not yet checked). Receptionists, secretaries, office clerks, data entry keyers, web developers, the sales occupations and others are missing. |
| Integrity | Records marked `estimated: true` or `source_release: "PayCrunch estimate"` are **not BLS figures** and must never be used. `state-wages.json` holds only BLS-sourced rows. |
| License | CC BY 4.0. Show a credit link to paycrunch.co, and its `attribution` string can be shown verbatim ([api.html](https://paycrunch.co/api.html)) |

Use it only when both the API and xlsx paths fail, and only for the Florida statewide cells (D-38). Map `area: "Florida"` to `areaType:"S", areaCode:"1200000"`. Set `medianHourly = round(median / 2080, 2)`, `derived: true`, `source: "paycrunch-state"`, and fill **metro cells with no value**: the app shows "Florida statewide (third-party copy of BLS data)". Check `index.json.last_updated` and `source_release` before use, and reject the data if the release is older than the current snapshot. Because PayCrunch is a third party, the UI must always label it as lower fidelity.

---

## 9. How the app uses the snapshot

- `data/wages-snapshot.json` (about 528 records: 44 occupations × 12 areas; roughly 150 KB raw and well under 30 KB gzipped) is imported by the Netlify Functions that compute costs (D-36). It is **server-only**: the browser never downloads it and the service worker does not precache it. It still needs zero calls to BLS at runtime. Offline, the app shows the bundled sample report (D-44); live runs need the network anyway.
- Lookup (as built, `netlify/functions/_lib/wages.ts`): `wage(soc, areaCode)` returns the metro cell; if that is unpublished or absent it returns Florida statewide, then national. The result always carries `{ seriesId, dataYear, period, areaName, fallbackLevel: "metro" | "florida-statewide" | "national" | "none", status: "published" | "pending" | "suppressed", source, lowerFidelity, note }`, so the UI can say "Statewide figure: Port St. Lucie not published for this occupation". A cell that was never fetched is `pending` ("Local median wage not loaded yet for this occupation."), never a guess; `suppressed` means BLS published nothing at any level. An area code outside the 12 covered areas skips straight to national, with a note. `snapshotInfo()` reports `seed: true` while the committed file is only the seed (§6.3).
- Costs (`economics.ts`): agent monthly cost is an **estimate** (low / expected / high) from the step-5 workload times the `data/pricing.json` model prices, plus review and oversight time priced at the approver's median wage when one is available. The wage-side figure is "median wage for these task hours" (hours x median hourly) beside the derived full-time monthly figure. `scripts/apply-economics.mjs` fills the economics block of the sample report from the same code, so `npm run sample:refresh` updates the sample after a wage refresh.
- Cost comparison in code (D-04): `humanMonthly = medianHourly × 173.33`, labeled **derived** (173.33 = 2,080 ÷ 12; never `medianAnnual / 12`, which would mix in BLS's own rounding). Compare it with the agent role's monthly cost. OEWS wages exclude employer benefit costs, overtime and nonproduction bonuses ([tech note, Concepts](https://www.bls.gov/news.release/ocwage.tn.htm)). Label the figure **"median wage (excludes benefits)"**. A loaded-cost multiplier would be a separate, clearly labeled assumption.
- Transparency on every comparison card (expandable "Source" row):
  `Median wage, Bookkeeping, Accounting, and Auditing Clerks (SOC 43-3031), Miami-Fort Lauderdale-West Palm Beach, FL — $24.18/hr · $50,294.40/yr (derived: hourly × 2,080) · BLS OEWS May 2025 · series OEUM003310000000043303108 · retrieved 2026-12-11.`
  Link the series ID to `https://data.bls.gov/timeseries/<id>` and the program to `https://www.bls.gov/oes/`.
- Footer citation, following the [OEWS FAQ](https://www.bls.gov/oes/oes_ques.htm) suggested format and the API [Terms of Service](https://www.bls.gov/developers/termsOfService.htm):
  > Source: Bureau of Labor Statistics, U.S. Department of Labor, *Occupational Employment and Wage Statistics*, May 2025 estimates, www.bls.gov/oes/ (data retrieved 2026-12-11). BLS.gov cannot vouch for the data or analyses derived from these data after the data have been retrieved from BLS.gov.

  The Terms also prohibit using the BLS logo and presenting modified content as BLS. Derived annual values and fallback values must therefore be labeled as such.
- Stale-data banner: if `today > nextRelease.scheduledOn + 45 days` and `snapshot.dataYear` hasn't advanced, show a quiet "newer BLS data may be available" note to admins only.

---

## 10. Open items for implementers

1. ~~Decide on v1 only, or a v2 key.~~ Resolved by D-03: v1, no key.
2. Confirm on a real file that the script's xlsx reader handles the headers and special codes from the Field Descriptions sheet in `oesm25ma.zip`. They could not be downloaded from this container.
3. Optionally add Pensacola (`0037860`, rank 11) and employment (`01`). Each costs about 2 queries on v1.
4. Build the ZIP/county → MSA lookup from `area_definitions_m2025.xlsx` at build time.

---

## Sources

- BLS API: [Developers home](https://www.bls.gov/developers/) · [v1 signatures](https://www.bls.gov/developers/api_signature.htm) · [v2 signatures](https://www.bls.gov/developers/api_signature_v2.htm) · [FAQ / limits](https://www.bls.gov/developers/api_faqs.htm) · [Terms of Service](https://www.bls.gov/developers/termsOfService.htm) · [Registration](https://data.bls.gov/registrationEngine/)
- OEWS time-series files: [oe.txt](https://download.bls.gov/pub/time.series/oe/oe.txt) · [oe.datatype](https://download.bls.gov/pub/time.series/oe/oe.datatype) · [oe.area](https://download.bls.gov/pub/time.series/oe/oe.area) · [oe.areatype](https://download.bls.gov/pub/time.series/oe/oe.areatype) · [oe.occupation](https://download.bls.gov/pub/time.series/oe/oe.occupation) · [oe.footnote](https://download.bls.gov/pub/time.series/oe/oe.footnote) · [oe.release](https://download.bls.gov/pub/time.series/oe/oe.release)
- Live API checks (2026-12-11): [OEUM003310000000043303108](https://api.bls.gov/publicAPI/v1/timeseries/data/OEUM003310000000043303108) · [OEUM003310000000043303113](https://api.bls.gov/publicAPI/v1/timeseries/data/OEUM003310000000043303113)
- OEWS program: [Home and May 2025 release](https://www.bls.gov/oes/) · [Tables and downloads](https://www.bls.gov/oes/tables.htm) · [May 2025 technical note](https://www.bls.gov/news.release/ocwage.tn.htm) · [May 2024 technical notes (OMB 23-01 adoption)](https://www.bls.gov/oes/current/oes_tec.htm) · [Next-release notice](https://www.bls.gov/oes/notices/2026/may-2026-estimates.htm) · [FAQ](https://www.bls.gov/oes/oes_ques.htm) · [Area definitions May 2025](https://www.bls.gov/oes/area_definitions_m2025.xlsx) · [OMB Bulletin 23-01](https://www.bls.gov/bls/omb-bulletin-23-01-revised-delineations-of-metropolitan-statistical-areas.pdf)
- Population: [FL EDR MSA estimates 2024 (OMB 23-01)](https://edr.state.fl.us/Content/population-demographics/data/MSA-2024-2023Delineation.pdf) · [Census Vintage 2024 metro release](https://www.census.gov/newsroom/press-releases/2025/population-estimates-counties-metro-micro.html)
- PayCrunch: [API docs](https://paycrunch.co/api.html) · [state-wages.json](https://paycrunch.co/api/v1/state-wages.json) · [public-apis listing](https://github.com/public-apis/public-apis) · [mcp-api.netlify.app](https://mcp-api.netlify.app/) (checked; no PayCrunch entry found)
- Scheduling: [Netlify scheduled functions](https://docs.netlify.com/build/functions/scheduled-functions/) · [Netlify function limits](https://docs.netlify.com/build/functions/configuration/) · [Netlify background functions](https://docs.netlify.com/build/functions/background-functions/) · [GitHub Actions schedule event](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
