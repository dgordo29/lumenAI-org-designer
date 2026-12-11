# Model Context Protocol: architecture, server primitives, registry
Source: https://modelcontextprotocol.io/docs/learn/architecture ,
https://modelcontextprotocol.io/docs/learn/server-concepts ,
https://modelcontextprotocol.io/registry/about
Retrieved: 2026-12-11 (the docs site served the protocol version 2026-07-28 pages)

## Participants
- **MCP host**: the AI application (e.g. Claude Code, Claude Desktop, VS Code) that coordinates
  one or more MCP clients.
- **MCP client**: one per server; keeps a dedicated connection and gets context for the host.
- **MCP server**: a program that provides context, local or remote.
  - "Local" servers usually use **stdio** and serve one client.
  - "Remote" servers use **Streamable HTTP** and serve many clients.

## Layers
- **Data layer**: JSON-RPC 2.0. Discovery (`server/discover`: versions, capabilities, identity),
  server features (tools, resources, prompts), client features (elicitation), utilities
  (notifications, progress).
- **Transport layer**: stdio (local processes, no network) or Streamable HTTP (HTTP POST, optional
  SSE; bearer tokens, API keys, custom headers; **MCP recommends OAuth** for tokens).
- Protocol 2026-07-28 is **stateless**: each request carries the protocol version and
  capabilities in `_meta`. Roots, sampling and protocol logging are deprecated as of 2026-07-28.
- Change notifications are opt-in via a `subscriptions/listen` stream.

## Server primitives
| Primitive | What | Controlled by | Methods |
|---|---|---|---|
| Tools | Functions the model can call (write to DBs, call APIs, send messages) | Model | `tools/list`, `tools/call` |
| Resources | Read-only context data, each with a URI and MIME type; direct or templated URIs | Application | `resources/list`, `resources/templates/list`, `resources/read`, `subscriptions/listen` |
| Prompts | Reusable parameterized templates, explicitly invoked (e.g. slash commands) | User | `prompts/list`, `prompts/get` |
- Tools use JSON Schema for inputs. Hosts can add human oversight: show available tools, approval
  dialogs per call, pre-approved safe operations, activity logs.
- Client primitive **elicitation** (`elicitation/create`) lets a server ask the user for input or
  confirmation.

## The MCP Registry (preview)
- Official centralized **metadata** repository for **publicly accessible** MCP servers, backed by
  Anthropic, GitHub, PulseMCP, Microsoft and others. In preview: breaking changes or data resets
  may happen.
- Stores `server.json`: unique reverse-DNS name (e.g. `io.github.user/server-name`), where to get
  it (npm package, remote URL), execution instructions, description, capabilities.
- Namespace authentication via GitHub, DNS or HTTP challenges; security scanning is delegated to
  package registries and downstream aggregators. No private servers.
- Intended for **downstream aggregators** (marketplaces) that pull infrequently (e.g. hourly);
  host applications should consume aggregators, not the registry directly.

## What this means for LumenAI
- LumenAI is **not** an MCP host or client and never connects to any server for a customer (D-02).
  MCP shows up only as catalog data: "this business tool has an MCP server (local/remote, by
  whom)" in `data/connectors.json`.
- The Connector Architect (step 3) never states MCP availability itself: code attaches `mcp`
  status and `mcpSource` from the catalog, and ignores MCP claims in model text (crew spec 03).
- Good catalog fields, grounded in these docs: transport (`stdio` local vs `streamable-http`
  remote), publisher/namespace (reverse-DNS name if listed in the registry), auth style (OAuth
  recommended), primitives offered (tools that write vs read-only resources), source URL and
  retrieval date. Treat registry data as preview: re-verify at each catalog refresh.
- "Least privilege" in step 3 maps naturally onto MCP: read-only needs → resources / read tools;
  write needs → write tools behind host approval dialogs. The Approval Officer's gates are the
  product-level version of MCP's "approval dialogs for individual tool executions".
- UI copy: "Recommended connectors" only — no connect buttons, OAuth links or credential fields.
