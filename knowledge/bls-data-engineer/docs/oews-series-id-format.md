# OEWS series ID format and datatype codes
Source: https://download.bls.gov/pub/time.series/oe/oe.txt; https://download.bls.gov/pub/time.series/oe/oe.datatype; https://download.bls.gov/pub/time.series/oe/oe.area; https://www.bls.gov/developers/api_faqs.htm (links to https://www.bls.gov/help/hlpforma.htm)
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-19

Note: the general BLS format page (help/hlpforma.htm) was fetched, but its OE section didn't come through in the scrape. The layout below comes from the OEWS survey's own definition file `oe.txt` (Section 4), which BLS publishes in the time-series directory.

## Layout (25 characters)
oe.txt breaks the example `OEUM000040000000000000001` into:

| # | Part | Length | Example | Values |
|---|---|---|---|---|
| 1 | survey abbreviation | 2 | `OE` | always `OE` |
| 2 | seasonal code | 1 | `U` | `U` (not seasonally adjusted) |
| 3 | areatype_code | 1 | `M` | `N` National, `S` State, `M` metropolitan or nonmetropolitan area (oe.areatype) |
| 4 | area_code | 7 | `0000400` | national `0000000`; state = 2-digit FIPS + `00000` (Florida `1200000`); MSA = `00` + 5-digit CBSA (Tampa `0045300`); nonmetro areas use state FIPS + a 5-digit code (e.g. `1200003`) |
| 5 | industry_code | 6 | `000000` | `000000` = cross-industry. Industry detail is national-only ("Cross-industry estimates are available by Nation, State, and metropolitan area"; industry-specific "at the National level") |
| 6 | occupation_code | 6 | `000000` | 2018 SOC without the hyphen: `43-3031` → `433031`; `000000` = All Occupations |
| 7 | datatype_code | 2 | `01` | see table below |

oe.txt lists the `series_id` field as length 30 (the column width), but the parts add up to 25. Validate with `/^OEU[NSM]\d{7}\d{6}\d{6}\d{2}$/`.

### Worked example
`OEUM004530000000043303108` = `OE` · `U` · `M` · `0045300` (Tampa-St. Petersburg-Clearwater, FL in oe.area) · `000000` (cross-industry) · `433031` (Bookkeeping, Accounting, and Auditing Clerks in oe.occupation) · `08` (Hourly median wage). **Confirmed: Tampa metro, SOC 43-3031, hourly median.**

## Datatype codes (oe.datatype, complete)
| Code | Name | Code | Name |
|---|---|---|---|
| 01 | Employment | 10 | Hourly 90th percentile wage |
| 02 | Employment percent relative standard error | 11 | Annual 10th percentile wage |
| 03 | Hourly mean wage | 12 | Annual 25th percentile wage |
| 04 | Annual mean wage | **13** | **Annual median wage** |
| 05 | Wage percent relative standard error | 14 | Annual 75th percentile wage |
| 06 | Hourly 10th percentile wage | 15 | Annual 90th percentile wage |
| 07 | Hourly 25th percentile wage | 16 | Employment per 1,000 jobs |
| **08** | **Hourly median wage** | 17 | Location Quotient |
| 09 | Hourly 75th percentile wage | | |

## Data characteristics (oe.txt §1)
- Hourly wages are rounded to the nearest cent (2 decimals). **Annual wages are rounded to the nearest dollar.** Employment is rounded to the nearest ten.
- So a derived annual figure (published hourly × 2,080) can differ slightly from BLS's own annual figure (datatype 13), which footnote 2 says comes from hourly × 2,080 before rounding.

## Templates
```
National : OEUN 0000000 000000 {occ6} {dt}   → OEUN000000000000043303108
Florida  : OEUS 1200000 000000 {occ6} {dt}   → OEUS120000000000043303108
Metro    : OEUM 00{cbsa} 000000 {occ6} {dt}  → OEUM004530000000043303108
```

## What this means for LumenAI
- D-03: build `08` IDs only. Build `13` only for the documented annual-only case (decisions.md D-03/D-04 notes).
- Use the builder/validator in `examples/02-series-id.mjs`. Its tests check that the repo plan produces exactly 528 unique valid IDs (44 occupations × 12 areas, D-19), and that each `oewsOccCode` equals its SOC without the hyphen.
- Always store `seriesId` in each snapshot record, so the UI can cite the exact BLS series.
