# 2018 SOC code structure and the 44 LumenAI occupations
Source: https://www.bls.gov/soc/2018/soc_2018_user_guide.pdf; https://www.bls.gov/soc/2018/major_groups.htm; https://download.bls.gov/pub/time.series/oe/oe.occupation; https://www.bls.gov/news.release/ocwage.tn.htm
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-19 (four occupations added)

## Structure (SOC User Guide, "SOC coding structure")
- Four levels: **23 major groups → 98 minor groups → 459 broad occupations → 867 detailed occupations**. Each worker is classified into exactly one detailed occupation, **based on duties, not job title**.
- The code is **six digits**. "The hyphen between the second and third digit is used only for clarity."
  - digits 1–2 = major group, digit 3 = minor group, digits 4–5 = broad occupation, digit 6 = detailed occupation (guide example `19-3022`).
- Major groups end in `0000` (e.g. `43-0000`). Minor groups usually end in `000`; the exceptions are `15-1200`, `31-1100` and `51-5100`, which end in `00`. Broad occupations end in `0` (e.g. `29-1020`). **Detailed occupations end in a digit other than 0.**
- "All Other" catch-alls carry a `9` at their level (e.g. `33-9099`), and definitions exist only for detailed occupations.
- Computer occupations moved to minor group **15-1200** (formerly 15-1100) in 2018. That's why the IT codes in the plan are `15-12xx`.

OEWS (technical note): the May 2025 estimates cover about **830** occupational categories based on the 2018 SOC, in 22 of the 23 major groups (55-0000 Military is excluded). OEWS publishes some aggregates of detailed SOC codes, so always check codes against `oe.occupation`, not only the SOC list.

## Major groups used by the plan (major_groups.htm)
11-0000 Management · 13-0000 Business and Financial Operations · 15-0000 Computer and Mathematical · 23-0000 Legal · 27-0000 Arts, Design, Entertainment, Sports, and Media · 41-0000 Sales and Related · 43-0000 Office and Administrative Support Occupations · 49-0000 Installation, Maintenance, and Repair (added with D-19).

## Check of the SOC codes in docs/data/oews-series-plan.json (40 original + 4 added by D-19)
A script matched each plan entry against **both** the official 2018 SOC list (major_groups.htm, `code [Title]` entries) and the OEWS occupation file (`oe.occupation`, by `oewsOccCode`). **40/40 exist in both, and every title matches the official title exactly** (2026-12-11). All 40 end in a non-zero digit, so all are detailed occupations.

| SOC | Official 2018 SOC title | SOC | Official 2018 SOC title |
|---|---|---|---|
| 11-1021 | General and Operations Managers | 41-2031 | Retail Salespersons |
| 11-2021 | Marketing Managers | 41-3091 | Sales Representatives of Services, Except Advertising, Insurance, Financial Services, and Travel |
| 11-2022 | Sales Managers | 41-4012 | Sales Representatives, Wholesale and Manufacturing, Except Technical and Scientific Products |
| 11-3012 | Administrative Services Managers | 41-9041 | Telemarketers |
| 11-3031 | Financial Managers | 43-1011 | First-Line Supervisors of Office and Administrative Support Workers |
| 13-1071 | Human Resources Specialists | 43-3011 | Bill and Account Collectors |
| 13-1082 | Project Management Specialists | 43-3021 | Billing and Posting Clerks |
| 13-1111 | Management Analysts | 43-3031 | Bookkeeping, Accounting, and Auditing Clerks |
| 13-1151 | Training and Development Specialists | 43-3051 | Payroll and Timekeeping Clerks |
| 13-1161 | Market Research Analysts and Marketing Specialists | 43-4051 | Customer Service Representatives |
| 13-2011 | Accountants and Auditors | 43-4161 | Human Resources Assistants, Except Payroll and Timekeeping |
| 13-2082 | Tax Preparers | 43-4171 | Receptionists and Information Clerks |
| 15-1232 | Computer User Support Specialists | 43-5032 | Dispatchers, Except Police, Fire, and Ambulance |
| 15-1244 | Network and Computer Systems Administrators | 43-5071 | Shipping, Receiving, and Inventory Clerks |
| 15-1254 | Web Developers | 43-6011 | Executive Secretaries and Executive Administrative Assistants |
| 15-1255 | Web and Digital Interface Designers | 43-6013 | Medical Secretaries and Administrative Assistants |
| 23-2011 | Paralegals and Legal Assistants | 43-6014 | Secretaries and Administrative Assistants, Except Legal, Medical, and Executive |
| 27-1024 | Graphic Designers | 43-9021 | Data Entry Keyers |
| 27-3031 | Public Relations Specialists | 43-9041 | Insurance Claims and Policy Processing Clerks |
| 27-3043 | Writers and Authors | 43-9061 | Office Clerks, General |

**Added by D-19 (2026-12-11), 44 in total:**

| SOC | Title (as recorded in decisions.md D-19 and the plan) |
|---|---|
| 11-9141 | Property, Real Estate, and Community Association Managers |
| 41-9021 | Real Estate Brokers |
| 41-9022 | Real Estate Sales Agents |
| 49-9071 | Maintenance and Repair Workers, General |

These four end in a non-zero digit (detailed occupations) and pass the builder in `examples/02-series-id.mjs`. They were **not** re-matched against `oe.occupation` in this round (bls.gov isn't reachable from this session); run the same script check before the first refresh.

Doc 02 §4.2 shortens two titles ("Sales Reps of Services…", "Sales Reps, Wholesale…"). The JSON plan uses the full official titles, which is correct. Show the full titles in the UI.

## What this means for LumenAI
- The crew's Org Designer emits SOC codes. Validate them against this list (or the full `oe.occupation`) in code, and reject broad codes ending in 0 and unknown codes, because the wage lookup only has these 44 × 12 cells (D-19).
- "Social media manager" has no SOC code of its own. Doc 02 maps it to 27-3031 or 13-1161 in app code. That's an app mapping, not an official SOC equivalence, so label it as such.
- No contradiction with the repo: the original 40 codes and titles are correct; the four D-19 additions still need the `oe.occupation` match.
