# 01 — Use Case and Market

> **Owner decisions in [decisions.md](decisions.md) override this doc** wherever they differ (2026-12-11). This doc keeps the research and the options considered.

**Project:** LumenAI Org Designer
**Purpose of this doc:** Give the build team (human or agent) a grounded picture of who the product serves, what the market looks like as of December 2026, which small-business roles AI agents can realistically staff, and how the Process Archaeologist and Approval Officer agents should score "agent-readiness."
**Date of research:** 2026-12-11. All sources were accessed on that date unless noted.

> Product boundary, repeated on purpose: LumenAI Org Designer **scopes and qualifies** an AI deployment. It does not connect to a customer's systems, move money, send messages, or deploy agents. Every output is a planning artifact.

---

## 1. How small businesses are adopting AI and agents (2025–2026)

### 1.1 The headline numbers depend on the question asked

Adoption figures for small businesses run anywhere from under 20% to 90%. The gap is mostly about wording: "uses AI in a business function" (strict) versus "has used a generative AI tool" (broad). The app should show the strict number when it talks about real deployment.

| Source | Population / date | Figure | What it measures |
|---|---|---|---|
| U.S. Census Bureau, BTOS | Nationally representative U.S. employer firms, Dec 2025 – May 2026 | **17%–20%** of firms used AI in the past two weeks; 20%–23% expect to within six months. National rate 19.8% as of May 3, 2026 | AI used "in any business function" (wording revised Nov 2025) |
| Census BTOS, by size | Same | **Under 20%** of firms with 1–4 employees; 32% at 100–249; 37% at 250+. Use rose for firms with 20+ employees but **did not change significantly for firms under 20** | Same |
| Census BTOS, by sector | Same | Information 39.7%, Finance & Insurance 33.9%, Retail Trade ~14% | Same |
| JPMorganChase Institute | 4.6M small firms with Chase business accounts, 2019–2025 | Paid AI adoption **17.7%** by Dec 2025; the 2025 cohort of new firms hit 10% adoption in six months (the 2019 cohort took six-plus years) | Actual payments to AI services (excludes free tools) |
| U.S. Chamber of Commerce | Small businesses, 2025 report | **58%** use generative AI (40% in 2024; 23% in 2023) | Self-reported gen-AI use |
| Intuit QuickBooks | U.S. small businesses, April 2025 | 68% use AI regularly (48% in July 2024); 28% daily | Self-reported |
| Goldman Sachs 10,000 Small Businesses Voices | 1,256 program alumni, Jan–Feb 2026 | 76% use AI; **only 14% say AI is fully embedded in core operations**; 73% want more training and implementation help | Self-reported; alumni skew toward growth-oriented owners |
| Salesforce SMB Trends, 7th ed. | 3,100 SMB leaders (≤300 employees), 18 markets, Jul–Sep 2026 | 90% use AI; **50% use AI agents**; 94% use or expect to within two years; **54% say setting up agents takes more expertise than they have in-house** | Self-reported, global, vendor-run |

**What this means for LumenAI:** Lots of owners have tried a chatbot. Far fewer have AI doing operational work. The smallest firms (fewer than 20 employees), who are LumenAI's core users, are the group whose real AI use has been flat. The product's job is to close the gap between "I use ChatGPT" and "an agent handles my invoices with me approving the payments."

### 1.2 What they use it for

- Salesforce (2026): customer service (75% of AI users) and advertising/campaigns (73%) are the top uses. On average, users apply AI to six of the nine tasks surveyed. 68% say output usually needs editing.
- Intuit QuickBooks: customer service (39%), data processing (36%), and marketing (35%) are the top uses among AI users.
- Anthropic Economic Index (Sept 2025): 77% of business API transcripts show automation patterns (mostly full task delegation), versus roughly an even split between automation and augmentation on the consumer app. "Directive" delegation on Claude.ai rose from 27% to 39% in about eight months. In short, businesses wiring AI into systems tend to delegate whole tasks, and that delegation is exactly where approval design matters.

### 1.3 Barriers

- **"Not applicable to my business"** is the top reason firms that don't plan to use AI give for not using it. In the 2023–24 BTOS supplement it was 80.9% (NBER w32319). In the newer Census working paper CES-WP-26-25 it is reported at about 65%, with lack of knowledge about AI capabilities at 22% and privacy/security concerns at 21%. Cost and regulation rank near the bottom. (The 2026 percentages come from the Bipartisan Policy Center's summary of that paper. I could not confirm them directly in the PDF.)
- **Skills and expertise.** 54% of SMBs say agent setup needs more expertise than they have (Salesforce 2026). 73% want training and implementation resources (Goldman 2026). Goldman respondents also name difficulty choosing tools and data privacy as barriers.
- **Data fragmentation.** The average SMB uses 10 applications but connects only 3 data sources to AI (Salesforce SMB Trends 7th ed.). Agents connected to collaboration tools were 15% more likely to meet quality standards.
- **Trust/security.** Security and compliance ranked first or tied for first among concerns in 17 of 18 markets (Salesforce 2026).

**Product implication:** "Not applicable" is very often a knowledge gap, not a real verdict. A plain-language org chart that shows *which of your tasks* fit an agent, and which don't, goes straight at the largest barrier. It also addresses the expertise and tool-choice barriers without asking the owner to connect anything.

---

## 2. The consulting shift: from decks to deployed agents and outcome pricing

### 2.1 Delivery has moved from advice to build-and-run

- **Forward-deployed engineering (FDE).** AI labs put engineers inside customer environments to get systems into production. Industry job postings for FDEs reportedly rose more than 800% between January and September 2025 (The New Stack, May 2026). In 2026 both OpenAI and Anthropic set up separate deployment/consulting entities. Anthropic's targets mid-sized companies (Pragmatic Engineer). Commentators note the FDE role is converging with solutions architect and systems integrator work.
- **Large consultancies sell agent platforms alongside advice.** Accenture reported $2.2B in advanced-AI bookings in Q1 FY26. Roughly a quarter of McKinsey's global fees reportedly now come from outcome-based arrangements (both reported via ITRex's 2026 market guide and a Stanford Digital Economy Lab paper. Treat these as secondary reporting.) Fixed-price discovery workshops and readiness assessments ($7k–$60k at one boutique) have become the common entry point.

### 2.2 Software pricing has moved to per-outcome

| Vendor | Pricing unit (as published) | Note |
|---|---|---|
| Intercom Fin | **$0.99 per outcome** (chat/email); Fin Voice $1.99 per outcome | Standalone Fin billed with a $49/month base; minimums apply per third-party analyses |
| Zendesk AI agents | **$1.50 per automated resolution** (no human intervention) | Billing moved to automated resolutions Nov 2024; starter usage included in Suite plans |
| Salesforce Agentforce | **$2 per conversation** (original); since May 2025, Flex Credits at $500 per 100k credits = **$0.10 per action** (20 credits); per-user options ($5/user add-on, $125/user flat-fee access) | Shows the market testing per-conversation, per-action and per-seat side by side |
| Sierra | Outcome-based: a pre-negotiated rate when the agent resolves autonomously; escalations to a human are free | Per Bret Taylor (Sequoia Training Data podcast) |

### 2.3 Implications for positioning a scoping and qualification product

1. **Scoping is now the cheap front door to expensive delivery.** Buyers increasingly pay for outcomes once agents run, so someone has to decide *which* outcomes are realistic before anyone signs. LumenAI should present itself as that pre-sales or pre-build qualification step. It is not a replacement for the FDE or integrator.
2. **Speak in unit economics the buyer will see later.** If deployment pricing is per resolution or per action, the Unit Economist should estimate monthly *volumes* (tickets, invoices, leads) as well as seats. It should show cost ranges built from those published unit prices.
3. **Approval design is the differentiator.** Outcome pricing rewards autonomy, and small businesses fear autonomy over money and customers. A credible map of where a human must approve is the trust artifact neither vendors nor consultants hand a small-business owner for free.
4. **Hand-off-ready output.** Export the org chart, connector list and approval gates in a form a consultant, FDE or the owner can take to a vendor (for example JSON plus a one-page PDF).

---

## 3. Role-by-role assessment

MCP column legend: **Official** = server published by the vendor (or vendor GitHub org). **Preview** = vendor-announced, not GA. **Community** = third-party only. Verify all of these at build time; the MCP ecosystem changes monthly. The official registry is at registry.modelcontextprotocol.io (preview since Sept 2025).

### 3.1 Summary table

| Role | Agents do well today | Do poorly / must not do unsupervised | Human approval points | Key connectors (MCP status) | SOC code(s) |
|---|---|---|---|---|---|
| **Bookkeeping** | Categorize transactions, match receipts, draft reconciliations, flag duplicates/anomalies, draft month-end P&L narrative | Final judgment on ambiguous coding, period closes, anything touching tax positions; can hallucinate account mappings | Posting journal entries, closing periods, filing sales tax/payroll tax, any payment | QuickBooks Online (Official, Intuit GitHub), Xero (Official), Zoho Books (Official via Zoho MCP), Stripe (Official), Square (Official, beta) | 43-3031 Bookkeeping, Accounting, and Auditing Clerks |
| **Accounts payable / receivable** | Extract bill data from PDFs/email, 3-way match, draft payment runs, draft dunning emails by customer history | Paying vendors, changing vendor bank details (fraud vector), write-offs | **Every payment run**, vendor bank-detail changes, sending collection notices, credits/write-offs | QuickBooks/Xero, Gmail (Official, Google), Outlook (Preview, Microsoft Work IQ), Stripe, Bill.com (not verified) | 43-3021 Billing and Posting Clerks; 43-3011 Bill and Account Collectors; 43-3061 Procurement Clerks |
| **Scheduling / receptionist** | Answer FAQs, book/reschedule within rules, send reminders, triage calls/messages, after-hours coverage | Handling emergencies, medical/legal questions, angry or vulnerable callers; double-booking when calendars are out of sync | Exceptions to booking policy, cancellations with fees, anything clinical (dental/medical) | Google Calendar (Official), Calendly (Official), Outlook Calendar (Preview), Square Appointments (via Square MCP), phone/voice platform (varies) | 43-4171 Receptionists and Information Clerks; 43-6013 Medical Secretaries and Administrative Assistants (healthcare practices) |
| **Customer service** | Tier-1 answers from a knowledge base, order status, policy lookups, drafting replies, routing | Policy exceptions, refunds above a threshold, complaints with legal/safety exposure; confident wrong answers | **Refunds/credits**, account changes, anything promising compensation, public review replies | Zendesk (client GA; first-party server reported, verify), Intercom (not verified), Shopify (Dev MCP + Shop MCP Official; admin-data MCP not confirmed), Square, Stripe, Gmail | 43-4051 Customer Service Representatives |
| **Lead follow-up / sales development** | Speed-to-lead replies, qualification against criteria, CRM logging, drafting sequences, call-list ranking | Pricing commitments, contract terms, high-volume cold outreach (deliverability and TCPA/CAN-SPAM risk) | **Sending external messages** (at least until trust is built), quotes/discounts, contract sends | HubSpot (Official remote MCP), Zoho CRM (Official via Zoho MCP), Salesforce (Agentforce), Gmail/Outlook, Calendly | 41-3091 Sales Representatives of Services (except advertising, insurance, financial, travel); 41-9041 Telemarketers; 41-4012 Sales Reps, Wholesale and Manufacturing (product businesses) |
| **Marketing content** | Drafting posts, captions, emails, repurposing content, generating on-brand graphics, scheduling drafts | Claims about results/prices, regulated industries (dental, medical, financial ad rules), brand voice drift, image rights | **Publishing anything public**, ad spend changes, offers/giveaways | Canva (Official AI connector), Meta Ads (Official, mcp.facebook.com/ads), HubSpot, Mailchimp (not verified), Google Business Profile (not verified) | 13-1161 Market Research Analysts and Marketing Specialists; 27-3043 Writers and Authors; 27-1024 Graphic Designers |
| **Reporting / analytics** | Pulling KPIs across tools, weekly summaries, variance explanations, simple forecasts | Causal claims, forecasts presented as certain, numbers from tools it can't actually reach | Reports sent to lenders/investors/tax preparers; decisions based on forecasts | QuickBooks/Xero, Stripe/Square, Shopify, HubSpot, Google Sheets (Official Google Workspace MCP coverage varies by product) | 13-2051 Financial and Investment Analysts; 13-1111 Management Analysts (small firms rarely employ either; often the owner's time) |
| **Office administration** | Inbox triage, drafting replies, filing, meeting notes, task lists, document prep, vendor coordination | Signing, committing the business, handling sensitive personal data without controls | Sending on the owner's behalf, signing/accepting terms, sharing files externally | Gmail/Google Calendar/Drive (Official), Outlook (Preview), Slack (Official), Notion/Trello (not verified) | 43-6014 Secretaries and Administrative Assistants (except legal, medical, executive); 43-9061 Office Clerks, General; 43-6011 Executive Secretaries (owner-support roles) |
| **HR onboarding / payroll prep** | Onboarding checklists, document collection reminders, policy Q&A, timesheet anomaly flags, job-post drafts, resume screening against a stated rubric | Hiring/firing decisions, compensation, anything with discrimination risk; I-9/E-Verify judgment | **Hiring decisions**, offer letters, payroll submission, terminations | Gusto (Official), QuickBooks Payroll, Google Workspace, Slack | 43-4161 Human Resources Assistants (except payroll and timekeeping); 43-3051 Payroll and Timekeeping Clerks; 13-1071 Human Resources Specialists |
| **Inventory / purchasing** | Sales-velocity calculation, stockout projections, reorder suggestions, draft POs and vendor emails | Committing spend, supplier negotiations, physical counts | **Placing purchase orders**, new suppliers | Shopify, Square (inventory), QuickBooks/NetSuite, Gmail | 43-5071 Shipping, Receiving, and Inventory Clerks; 43-3061 Procurement Clerks |

### 3.2 Short notes for the build team

- **SOC mapping is approximate.** One small-business "role" is usually a slice of several SOC occupations, and often part of the owner's own job. The Unit Economist should show the SOC code and title it used, and let the user change it. All codes above were checked against the BLS May 2025 OEWS occupation list, the latest release, published spring 2026. The wage snapshot covers **44 occupations** (D-19; list in doc 02 §4.2), and agent and hybrid roles must map to one of them. Two codes in the table are not on that list: 43-3061 Procurement Clerks and 13-2051 Financial and Investment Analysts. Map those roles to a listed code (for example 43-5071, 43-3021 or 13-1111) or leave them uncosted.
- **Wage comparisons use OEWS metro data.** For Florida, pull MSA-level median hourly wages (Miami–Fort Lauderdale–West Palm Beach, Tampa–St. Petersburg–Clearwater, Orlando–Kissimmee–Sanford, Jacksonville, etc.) from the BLS API v1 at build time, with the May 2025 metro file as the fallback (D-03, D-06). Monthly = hourly × 173.33, labeled derived (D-04). Some metro/occupation cells are suppressed. Fall back to the state figure and label it.
- **"Official MCP exists" does not mean "agent-ready."** Many official servers are beta (Square) or preview (Outlook). Some only cover developer documentation (Shopify Dev MCP; HubSpot's Developer MCP is distinct from its CRM MCP). The Connector Architect should record: tool, MCP status, read vs. write scopes needed, and whether write access is required at all for the proposed agent.
- **Read-first deployments are safer.** Many high-value agent roles (reporting, triage, drafting) need only read scopes plus a "draft" action. Recommend read and draft scopes before send, post or pay scopes.
- **Regulated verticals.** Dental and medical practices (common in Florida) add HIPAA and state advertising rules to scheduling, customer service and marketing. When the business description mentions health or legal services, the Approval Officer should raise regulatory exposure.

---

## 4. Agent-readiness rubric

The Process Archaeologist scores each task (not each role). The Approval Officer then applies the gating rules. Score each dimension 1–5, where 5 favors agent staffing.

| # | Dimension | 1 (poor fit) | 3 | 5 (strong fit) | Weight |
|---|---|---|---|---|---|
| V | **Volume and frequency** | A few times a month | Weekly, moderate volume | Daily, high volume, repetitive | 1.0 |
| R | **Rule-boundedness** | Judgment-heavy, novel each time | Mostly routine with frequent exceptions | Clear rules, documented SOP, few exceptions | 1.5 |
| D | **Data and tool access** | Paper, phone-only, or tool with no API | API exists but no MCP or messy data | Official MCP/API, clean structured data | 1.5 |
| E | **Error cost** (inverted) | Mistake costs > $1,000, harms a customer, or creates legal exposure | Moderate, recoverable cost | Trivial cost, easily caught | 1.5 |
| X | **Reversibility** | Irreversible (payment sent, message delivered, filing submitted) | Reversible with effort | Fully reversible (draft, internal note) | 1.0 |
| G | **Regulatory exposure** (inverted) | Tax filing, HIPAA, employment law, financial advice, TCPA | Some consumer-protection or privacy obligations | None beyond ordinary business | 1.0 |
| H | **Human-touch value** (inverted) | Relationship or empathy is the product | Mixed | Customer doesn't care who does it | 0.5 |

**Composite:** weighted average on a 1–5 scale.

| Composite | Label in org chart | Meaning |
|---|---|---|
| ≥ 4.0 | **Agent-staffed** | Agent does the work; human spot-checks |
| 3.0 – 3.9 | **Agent-drafted, human-approved** | Agent prepares; human approves each output or batch |
| 2.0 – 2.9 | **Human-led, agent-assisted** | Human does the work with agent research/drafts |
| < 2.0 | **Human only** | Not recommended for agents today |

**Hard gates (override the score). The Approval Officer must insert a human approval step whenever a task:**
1. Moves money (payments, refunds, payroll, transfers, vendor bank-detail changes).
2. Sends an external message in the business's name, until the owner explicitly graduates that task after a review period.
3. Files with a government body (tax, licensing, employment).
4. Makes or communicates an employment decision (hire, fire, discipline, pay).
5. Commits the business contractually (quotes, discounts beyond policy, signatures).
6. Publishes public content or changes ad spend. (Step 4 `hardGate` value `public_content`; step 1 sets the task flag `publishesPublicContent`. Added 2026-12-12, D-45.)
7. Touches regulated personal data (health, financial account numbers, SSNs).

Owner-written dollar thresholds (for example "repairs over $500") are allowed in the description; the crew never repeats the amount and calls it "the owner-set limit" (D-45).

Any task with E = 1 or X = 1 cannot be labeled "Agent-staffed," whatever its composite score. Record *why* each gate fired so the owner sees the reasoning.

**Confidence flag.** If the owner's description gives too little information to score a dimension, mark it "assumed" and lower the confidence. Do not silently default it to 3.

---

## 5. Risks and honest caveats

- **Hallucination and silent errors.** Even satisfied SMB users report that 68% of AI output usually needs editing (Salesforce 2026). Agents connected to real data do better, but they still fabricate plausible values when a tool call fails. Every agent role the app proposes should include a verification step.
- **The app itself can hallucinate.** LumenAI's five agents may invent connectors, MCP servers or wages. Ground connector status in a maintained lookup table and wages in OEWS data files, not in model memory. Show the source for each figure.
- **Data privacy.** The app should collect a *description* of the business, not credentials or customer data. Tell users not to paste customer PII. If descriptions are stored, disclose that and offer deletion.
- **Liability.** The output is a planning aid, not legal, tax, employment or financial advice. Say so on every result and in exports. This matters most for HR, tax and regulated-industry recommendations.
- **Do not overclaim savings.** Agent cost compared with wage is **not** the same as headcount reduction:
  - Small-business roles are bundles. Automating 40% of a receptionist's tasks rarely removes the receptionist.
  - Agent costs include setup, integration, supervision time, vendor minimums, and error handling, not just per-resolution or token fees.
  - Owners mostly see AI as augmentation. 87% say it augments rather than replaces employees (Goldman 2026), and 71% of SMBs with AI still plan to hire (Salesforce 2026). Census research found most technology adopters reported no change in worker numbers.
  - Present the comparison as "monthly cost of agent capacity vs. local wage for equivalent hours." Use ranges, label assumptions, and never print a "you will save $X" headline.
- **Survey bias.** Vendor surveys (Salesforce, Intuit) and alumni surveys (Goldman) show much higher adoption than Census BTOS. Use BTOS as the baseline and present the others as signals of intent and attitude.
- **Fast-moving facts.** Pricing (Agentforce has changed models at least twice) and MCP availability will be stale within months. Store them as dated data, not hard-coded copy.

---

## 6. Sources

All accessed 2026-12-11.

**Adoption and barriers**
- https://www.census.gov/library/stories/2026/05/ai-use-businesses.html — Census "AI Use at U.S. Businesses" (May 26, 2026): BTOS AI use 17–20%, firm-size and sector breakdowns, Nov 2025 question revision.
- https://www.census.gov/programs-surveys/btos.html — Census BTOS program home.
- https://www.census.gov/library/visualizations/interactive/btos-data.html — BTOS interactive data (AI use by sector/state; updated Oct 2026).
- https://www2.census.gov/library/working-papers/2026/adrm/ces/CES-WP-26-25.pdf — Census working paper "The Microstructure of AI Diffusion" (April 2026): AI use by business function; reasons for non-use.
- https://bipartisanpolicy.org/article/ai-and-the-workforce-what-is-actually-going-on-inside-american-firms/ — Bipartisan Policy Center summary of BTOS barrier data (lack of knowledge 22%, privacy/security 21%).
- https://www.nber.org/system/files/working_papers/w32319/w32319.pdf — NBER w32319, "Tracking Firm Use of AI in Real Time" (BTOS 2023–24; 80.9% cite "not applicable").
- https://www.federalreserve.gov/econres/notes/feds-notes/monitoring-ai-adoption-in-the-u-s-economy-20260403.html — Federal Reserve FEDS Note on AI adoption (Apr 2026).
- https://www.jpmorganchase.com/institute/all-topics/business-growth-and-entrepreneurship/understanding-ai-use-by-small-businesses — JPMorganChase Institute (Apr 14, 2026): transaction-based small-business AI adoption, 17.7% by Dec 2025.
- https://www.uschamber.com/technology/artificial-intelligence/u-s-chambers-latest-empowering-small-business-report-shows-majority-of-businesses-in-all-50-states-are-embracing-ai — U.S. Chamber 2025 report: 58% of small businesses use gen AI.
- https://www.uschamber.com/assets/documents/Empowering-Small-Business-Report-2025.pdf — U.S. Chamber "Empowering Small Business" 2025 PDF.
- https://quickbooks.intuit.com/r/small-business-data/april-2025-survey/ — Intuit QuickBooks April 2025 survey: 68% use AI regularly.
- https://quickbooks.intuit.com/r/small-business-data/small-business-insights/ — Intuit QuickBooks small business insights: top AI use cases.
- https://www.goldmansachs.com/pressroom/press-releases/2026/small-businesses-embrace-ai-but-need-training-and-support-to-fully-harness-it — Goldman Sachs 10KSB Voices (Mar 17, 2026): 76% use AI, 14% fully integrated, 73% want training.
- https://www.salesforce.com/news/stories/smb-ai-trends/ — Salesforce SMB Trends 7th ed. news release (Dec 8, 2026): 50% use agents, 54% lack expertise, 68% output needs editing.
- https://www.salesforce.com/small-business/smb-trends/ — Salesforce SMB Trends 7th ed. landing page: 10 apps vs. 3 connected data sources.
- https://www.anthropic.com/research/anthropic-economic-index-september-2025-report — Anthropic Economic Index (Sept 2025): 77% of API transcripts automation-dominant.
- https://www.anthropic.com/research/economic-index-geography — Anthropic Economic Index: directive automation rose from 27% to 39%.
- https://www.census.gov/library/stories/2025/09/technology-impact.html — Census (Sept 2025): most tech adopters report no change in worker numbers.

**Consulting shift and pricing**
- https://thenewstack.io/forward-deployed-engineers-ai/ — The New Stack (May 28, 2026): FDE postings up >800% Jan–Sep 2025.
- https://blog.pragmaticengineer.com/the-pulse-forward-deployed-engineering-heats-up-again/ — Pragmatic Engineer: OpenAI and Anthropic FDE/deployment companies.
- https://itrexgroup.com/blog/top-ai-consulting-firms/ — ITRex 2026 guide: Accenture AI bookings, McKinsey outcome-based fee share, entry-point pricing (secondary).
- https://digitaleconomy.stanford.edu/app/uploads/2026/08/AI_Agents_and_Consulting_Service_Pricing.pdf — Stanford Digital Economy Lab (Aug 2026): consulting pricing with agentic AI.
- https://www.intercom.com/pricing — Intercom pricing: Fin $0.99 per outcome.
- https://www.intercom.com/help/en/articles/8205718-fin-ai-agent-outcomes — Intercom help: outcome definition; Fin Voice $1.99.
- https://fin.ai/help/en/articles/13975800-fin-pricing-outcomes — Fin help: $0.99 per outcome with $49/month base plan.
- https://www.zendesk.com/newsroom/articles/zendesk-outcome-based-pricing/ — Zendesk outcome-based pricing announcement.
- https://www.zendesk.com/blog/ai/agentic-ai/outcome-based-pricing/ — Zendesk: $1.50 per automated resolution.
- https://www.salesforce.com/agentforce/pricing/ — Agentforce pricing page (Flex Credits, per-conversation, per-user).
- https://www.salesforce.com/news/press-releases/2025/05/15/agentforce-flexible-pricing-news/ — Salesforce (May 15, 2025): Flex Credits, $0.10 per action.
- https://sequoiacap.com/podcast/training-data-bret-taylor — Sequoia podcast: Bret Taylor on Sierra's outcome-based pricing.

**Connectors / MCP**
- https://modelcontextprotocol.io — Model Context Protocol home.
- https://registry.modelcontextprotocol.io/ — Official MCP Registry.
- https://blog.modelcontextprotocol.io/posts/2025-09-08-mcp-registry-preview/ — MCP Registry preview announcement (Sept 8, 2025).
- https://github.com/intuit/quickbooks-online-mcp-server — Intuit QuickBooks Online MCP server.
- https://github.com/xeroapi/xero-mcp-server — Xero MCP server.
- https://developers.hubspot.com/ai-tools/mcp — HubSpot MCP server (CRM) and Developer MCP.
- https://docs.stripe.com/mcp — Stripe MCP server.
- https://developer.squareup.com/docs/mcp — Square MCP server (beta), remote at mcp.squareup.com.
- https://shopify.dev/docs/api/ai-toolkit — Shopify AI Toolkit / Dev MCP.
- https://shopify.dev/docs/apps/build/storefront-mcp — Shopify: Storefront MCP migration to Shop MCP / UCP.
- https://support.zendesk.com/hc/en-us/articles/11105393853210-Announcing-the-general-availability-of-the-MCP-client — Zendesk MCP client GA.
- https://tldv.io/blog/zendesk-mcp/ — Third-party explainer on Zendesk MCP status (client vs. server).
- https://community.calendly.com/developer-faq-62/announcing-the-calendly-mcp-server-5450 — Calendly MCP server announcement.
- https://gusto.com/product/integrations/gusto_mcp — Gusto MCP.
- https://docs.slack.dev/ai/slack-mcp-server — Slack MCP server.
- https://developers.google.com/workspace/guides/configure-mcp-servers — Google Workspace remote MCP servers (Gmail, Calendar, etc.).
- https://www.zoho.com/mcp/ — Zoho MCP.
- https://www.canva.com/help/mcp-agent-setup/ — Canva AI Connector (MCP).
- https://developers.facebook.com/documentation/ads-commerce/ads-ai-connectors/ads-mcp-server/ads-mcp-server-overview — Meta Ads MCP server.
- https://www.scalekit.com/blog/outlook-mcp-vs-api — Third-party note: Outlook MCP (Work IQ Mail/Calendar) in preview as of mid-2026.

**Wages / occupations**
- https://www.bls.gov/oes/tables.htm — BLS OEWS data tables (May 2025 is latest; national, state, metro files).
- https://www.bls.gov/oes/2025/may/oes_stru.htm — BLS May 2025 occupation profiles (used to verify every SOC code above).
