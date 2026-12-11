---
name: business-tools-mcp
description: "Business tools, connectors and Model Context Protocol availability for small-business roles. Use when picking or checking connectors in crew outputs or the connector catalog."
user-invocable: false
---
# Business tools and MCP connectors

- **D-02: the app recommends connectors; it never connects to a customer's systems** and never asks for their credentials.
- `data/connectors.json` is the connector catalog: `id`, `name`, `category`, `mcp` (`official` | `community` | `none` | `unknown`), `mcpSource` URL, `typicalScopes`, `monthlyCostRange` (for economics), `lastVerified`. The crew picks from it; code overwrites MCP status from the catalog so a model can't invent it.
- Official vendor MCP servers verified 2026-12 (doc 01): QuickBooks, Xero, HubSpot, Stripe, Square (beta), Gmail, Google Calendar, Calendly, Slack, Gusto, Zoho, Canva, Meta Ads. Outlook is in preview. Unverified: Zendesk server, Intercom, Mailchimp, Bill.com. Shopify has developer-docs and shopping MCPs only.
- Re-check catalog entries quarterly and update `lastVerified`.
- Scope advice: least privilege per role (read-only where possible; write access only behind an approval gate). Flag any connector that needs payment, payroll or bank permissions as high risk.
- MCP basics (https://modelcontextprotocol.io): hosts and clients connect to servers over stdio or Streamable HTTP; remote servers authorize with OAuth 2.1.
