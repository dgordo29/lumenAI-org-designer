# Florida Licensing Gates for Property Management Work
Source: https://www.leg.state.fl.us/statutes/index.cfm?App_mode=Display_Statute&URL=0400-0499/0475/Sections/0475.01.html ; https://www.leg.state.fl.us/statutes/index.cfm?App_mode=Display_Statute&URL=0400-0499/0468/Sections/0468.431.html
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-19

Both pages are labeled "The 2026 Florida Statutes." Only the definition sections were read.
The exemptions (s. 475.011) and the licensing requirement sections were **not** fetched, so
this note does not say who is exempt.

## Real estate broker (s. 475.01(1)(a))

- A "broker" is someone who, for another person and for compensation, "rents, or offers,
  attempts or agrees to ... negotiate the ... rental" of real property, or who takes part
  in procuring lessors or lessees.
- The definition also covers "all persons who advertise rental property information or
  lists."
- A broker "renders a professional service."
- s. 475.01(1)(b) defines a "broker associate" as someone qualified as a broker who works
  as a sales associate under another broker.
- The regulator is the Florida Real Estate Commission within the Department of Business
  and Professional Regulation (DBPR).

For a third-party manager like Bayside Keys, these activities fall inside the broker
definition: leasing other owners' units for a fee, advertising their vacancies, and
procuring tenants. That matches D-15, which has an "owner/broker" at the top.

## Community association management (s. 468.431)

- Community association management means certain practices done for pay when the
  association has more than 10 units or a budget over $100,000.
- Those practices include disbursing association funds, preparing budgets, noticing
  meetings, calculating quorum, preparing estoppel certificates, and coordinating
  maintenance.
- A "community association manager" is a natural person licensed under that part.
- Clerical or ministerial work done "under the direct supervision and control of a
  licensed manager" does not need its own license.

Bayside Keys is described as managing rental units, not HOAs or condo associations. If a
test business does manage associations, this second regime applies to it.

## Why this matters for task inventories

| Task type | Statute it touches | Implication |
|---|---|---|
| Negotiating lease terms and rent with a prospect | 475.01 broker definition | Licensed human decides |
| Writing and posting vacancy ads | 475.01 ("advertise rental property") | Agent can draft; licensee approves |
| Scheduling showings and answering FAQs | Procuring lessees (arguably) | Hybrid at most |
| Association budgets, estoppels, quorum | 468.431 | Licensed CAM; agent may draft clerical parts |
| Work-order dispatch | Neither, for rentals | No licensing gate (other gates may apply) |

The middle rows are this analyst's reading of a definition section, not legal advice.
Nothing here was checked against FREC rules or case law.

## What this means for LumenAI

- Leasing tasks should carry `legalOrTax: true` (or E ≤ 2) in step-1 outputs for Florida
  property managers. They cannot be agent-staffed. Ad drafting can be
  "agent-drafted / human-approved" at best, and only because a licensee signs off.
- The step-2 Org Designer should never make a "Leasing Agent (AI)" role agent-staffed.
  The leasing agent stays human. Since D-19, 41-9022 Real Estate Sales Agents is in the list, so
  the human leasing agent maps to 41-9022 and is costed. A hybrid "listing drafts" role can map
  to 43-6014.
- The hard gates in doc 01 §4 already catch most of this work. Gate 5 covers contracts,
  so lease commitments are gated. Gate 6 covers public content, so vacancy ads are gated.
  Gate 2 covers external messages, so prospect replies are gated. What the gates do not
  express is *why* a Florida licensee must sign off. A one-line note in step-4 output
  ("leasing for others is broker activity under s. 475.01") would make the reasoning
  visible to owners. This is a suggestion for ai-risk-approval-design; crew/ and docs/
  were not edited.
