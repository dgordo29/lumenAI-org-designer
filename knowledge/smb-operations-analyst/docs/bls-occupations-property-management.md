# BLS occupation profiles for the Bayside Keys roles (May 2025 wages)
Source:
- https://www.bls.gov/ooh/management/property-real-estate-and-community-association-managers.htm
- https://www.bls.gov/ooh/office-and-administrative-support/bookkeeping-accounting-and-auditing-clerks.htm
- https://www.bls.gov/ooh/office-and-administrative-support/general-office-clerks.htm
- https://www.bls.gov/ooh/office-and-administrative-support/secretaries-and-administrative-assistants.htm
- https://www.bls.gov/ooh/office-and-administrative-support/receptionists.htm
- https://www.bls.gov/ooh/installation-maintenance-and-repair/general-maintenance-and-repair-workers.htm
- https://www.bls.gov/ooh/sales/real-estate-brokers-and-sales-agents.htm
- https://www.bls.gov/ooh/office-and-administrative-support/customer-service-representatives.htm
- https://www.bls.gov/oes/tables.htm (OEWS release page; May 2025 tables, last modified 2026-05-15)
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-19 (11-9141, 49-9071, 41-9022, 41-9021 added to the list)

The current Occupational Outlook Handbook (OOH) edition shows **"2025 Median Pay"**, i.e.
**May 2025 OEWS** national medians, with projections for 2025–35. That matches the release in
`docs/data/oews-series-plan.json` (May 2025, released 2026-05-15).

These are **national** medians, for orientation only. The app compares against the **Tampa
metro** (`0045300`) median from the build-time snapshot (D-03). OEWS metro HTML pages and the
BLS API were not reachable from this container, so no Tampa figures are quoted here.

## Summary table (as published, May 2025, national)

| D-15 role | SOC | In the 44-SOC list (D-19)? | Median hourly | Median annual | Jobs 2025 | Outlook 2025–35 |
|---|---|---|---|---|---|---|
| Owner/broker, property managers | 11-9141 Property, Real Estate, and Community Association Managers | **Yes (added by D-19)** | $33.65 | $69,990 | 460,400 | +4% |
| Bookkeeper | 43-3031 Bookkeeping, Accounting, and Auditing Clerks | Yes | $24.36 | $50,670 | 1,532,400 | **−6%** |
| Office manager (clerical side) | 43-9061 Office Clerks, General | Yes | $21.64 | $45,010 | 2,600,000 | −6% |
| Office manager / marketing-leasing asst. | 43-6014 Secretaries and Admin. Assistants, exc. legal/medical/exec. | Yes | (annual only quoted) | $47,540 | 1,889,800 | −6% |
| (owner support) | 43-6011 Executive Secretaries and Exec. Admin. Assistants | Yes | — | $76,590 | 489,300 | 0% |
| Receptionist | 43-4171 Receptionists and Information Clerks | Yes | $18.27 | $38,010 | 947,500 | −2% |
| Maintenance technicians | 49-9071 Maintenance and Repair Workers, General | **Yes (added by D-19)** | $23.84 | $49,590 | 1,621,800 | +4% |
| Leasing agent | 41-9022 Real Estate Sales Agents | **Yes (added by D-19)** | — | $52,830 | 427,000 | +2% |
| (owner/broker) | 41-9021 Real Estate Brokers | **Yes (added by D-19)** | — | $73,220 | 103,500 | +1% |
| Resident calls / service | 43-4051 Customer Service Representatives | Yes | $21.53 | $44,770 | 2,666,000 | −5% |

"Total, all occupations" median: $24.51/hour, $50,980/year (May 2025).
Hourly figures above are as BLS published them; the app still derives monthly/annual from
hourly × 173.33 / × 2,080 and labels them derived (D-04). BLS's own annual medians will differ
slightly from hourly × 2,080 for some occupations; don't mix the two in one view.

## Duties, in brief (from OOH "What they do")

**Property, real estate, and community association managers (11-9141).** Show units to
prospects; explain leases; collect monthly fees/rent; inspect grounds and equipment; arrange
repairs; pay or delegate bills (insurance, maintenance, payroll, taxes); contract vendors
(landscaping, trash); settle complaints and violations; keep rental records; prepare budgets
and owner reports; comply with ADA and Fair Housing rules in advertising and leasing.
OOH notes property managers "periodically report to the proprietors on ... occupancy rates,
expiration dates of leases" and may hire a leasing agent when vacancies occur.
OOH outlook text: "the automation of some property management tasks, such as **posting
vacancies and assigning maintenance requests**, may slow employment growth." Schedules include
after-hours emergencies and evening board/owner meetings.

**Bookkeeping clerks (43-3031).** Post transactions in accounting software, record cash and
checks, code debits/credits, produce balance sheets and income statements, check accuracy,
reconcile. May add payroll, billing, purchasing and overdue-bill tracking. OOH: "Software
innovations have automated many of the tasks", which drives the −6% outlook.

**General office clerks (43-9061).** Phones, email, mail, scheduling, visitors, routine memos,
filing, billing documents, data entry; duties "often change daily". OOH cites automated phone
systems and electronic filing as reasons for decline.

**Secretaries and administrative assistants (43-6000 family).** Phones, scheduling, meetings,
mail, memos/invoices/reports, document editing, databases and filing, basic bookkeeping;
may negotiate with vendors and buy supplies.

**Receptionists (43-4171).** Answer/forward calls, schedule and confirm appointments, greet
and check in visitors, enter customer data, file, handle correspondence. OOH: employment
"constrained as organizations continue to automate or consolidate administrative functions."

**General maintenance and repair workers (49-9071).** Repair machines, equipment and
buildings; fix switches, outlets, breakers; diagnose; preventive maintenance; order parts;
estimate repairs; keep work records. Hand off work needing a licensed plumber, electrician or
HVAC mechanic.

**Real estate brokers and sales agents (41-9021/41-9022).** Solicit clients to buy, sell and
**rent**; compare properties; advertise listings; show properties to renters; prepare
documents including **leases**. (A leasing agent in a property manager overlaps this
occupation; OEWS also counts many leasing staff under 11-9141 or 41-9022 depending on duties.)

**Customer service representatives (43-4051).** Answer questions, give information, take
payments, update accounts, handle complaints, log contacts, escalate. OOH: self-service and
automated systems will "gradually ... do even more tasks", while complex inquiries stay human.

## What this means for LumenAI
- **Resolved by D-19:** property managers (11-9141), maintenance technicians (49-9071), leasing
  agents (41-9022) and the owner/broker (41-9021) are now in the list (44 occupations), so the
  sample company's human roles can carry these codes and be costed. Their agent-suitable *tasks*
  should still be split into a separate agent/hybrid role that maps to a clerical SOC (e.g.
  43-4051, 43-6014, 43-5032); the four added codes are mainly for costing the human roles.
- OOH quotes only an annual median for 41-9022 and 41-9021 (the table's "—"). If OEWS has no hourly
  median (datatype 08) for them in an area, the snapshot uses the annual median (13) and derives
  hourly = annual ÷ 2,080, labeled derived (decisions.md, D-03/D-04 section). Check this at the
  first refresh.
- The occupations BLS itself flags for automation pressure (43-3031, 43-9061, 43-4171,
  43-4051) were all in the original 40-SOC list. Copy must still say "frees hours inside
  existing roles", never "replaces" (D-16). BLS outlook text is about national trends, not a
  recommendation for any one business.
- OOH confirms two concrete property-management agent tasks: posting vacancies and assigning
  maintenance requests. These are good anchors for the sample report's hybrid roles.
- Always print the wage year ("May 2025 OEWS") and area next to any wage (D-16 assumptions).
