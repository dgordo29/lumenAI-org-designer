# OEWS data years, May reference period and release timing
Source: https://www.bls.gov/news.release/ocwage.nr0.htm; https://www.bls.gov/news.release/ocwage.toc.htm; https://www.bls.gov/oes/notices/2026/may-2026-estimates.htm; https://download.bls.gov/pub/time.series/oe/oe.release; https://download.bls.gov/pub/time.series/oe/oe.txt; https://www.bls.gov/news.release/ocwage.tn.htm; https://www.bls.gov/oes/oes_ques.htm
Retrieved: 2026-12-11

## Current and next release
| Fact | Value | Source |
|---|---|---|
| Current estimates | **May 2025** | news release title "Occupational Employment and Wages -- May 2025" |
| Released | **10:00 a.m. ET, Friday, May 15, 2026** (USDL-26-0725) | ocwage.nr0.htm |
| API/flat-file release code | `oe.release`: `2025A01` → "May 2025" (the only row) | oe.release |
| API observation | `year "2025"`, `period "A01"` (the annual observation for OEWS) | API docs + oe.release |
| Next estimates | **May 2026 estimates "will be released on April 8, 2027"** | notice, last modified Dec 3, 2026 |
| Usual timing | oe.txt: "updated annually, normally in March". The last two dates (May 15, 2026 and the scheduled Apr 8, 2027) are later than that, so plan around the notice, not "March" | oe.txt, notice |

The May 2025 release came out later than usual. The news release says the federal funding lapse from **October 1 to November 12, 2025** required "additional collection and processing time" for the May 2025 panel, with no change to methodology.

## What "May 2025" means
- The estimates combine **six semiannual panels over 3 years**: May 2025, Nov 2024, May 2024, Nov 2023, May 2023 and Nov 2022 (technical note).
- Wages from the older panels are **adjusted to the May reference period** (technical note: "wages collected in earlier survey panels are adjusted to the reference date of the estimates"; FAQ says the same).
- The estimation method is model-based, using 3 years of data (**MB3**).
- Wages are straight-time gross pay. They **exclude** overtime, shift differentials, nonproduction bonuses and employer benefit costs, and **include** commissions, production bonuses and tips (technical note).
- Annual figures assume 2,080 hours (FAQ; footnote 2).
- The OEWS FAQ warns the data are "less useful for looking at changes over time": classification, method and area-definition changes break comparability. The May 2025 estimates use OMB Bulletin 23-01 MSAs (technical note). Doc 02 says 23-01 was first used for May 2024; that wasn't re-checked here.

## Labels to show
- Data year: **"May 2025"** (never "2025 average"). Published: **May 15, 2026**.
- Citation from doc 02 (keep it): U.S. Bureau of Labor Statistics, OEWS, May 2025, www.bls.gov/oes/, retrieved <date>.

## What this means for LumenAI
- The repo's dates are **correct**: doc 02 and the plan JSON say released 2026-05-15 and next release 2027-04-08, and decisions.md D-05 says "next: 2027-04-08". No contradiction.
- D-05 refresh: the monthly run (3rd of the month) makes **one probe query**. If the newest `year` equals `snapshot.dataYear`, stop. The daily April 8–May 20 window in decisions.md covers the scheduled April 8, 2027 date. Keep it, since a release can move (as the 2026 one did).
- When a new year appears, refetch everything in one run (21 queries, see `bls-api-limits.md`). Never mix two data years in one snapshot unless each record carries its own `dataYear` (doc 02 already requires this).
