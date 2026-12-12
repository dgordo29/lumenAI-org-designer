# 05 — Agent Console: design and security research

> **Owner decisions in [decisions.md](decisions.md) override this doc** wherever they differ. This doc keeps the research and the options considered.

> **Round three (2026-12-12): D-31 to D-35, D-40 to D-42 and D-48 apply.** The console password is gone: the Agents page (`/console`), chat and Approve need a Supabase sign-in plus the `super_admin` role, and Approve needs a sign-in within the last 15 minutes (D-40). Enforcing code lives in `netlify/functions/_lib/` (D-31). The deny-list grows and agent/skill files are body-only (D-32). Console chat has its own key `ANTHROPIC_API_KEY_CONSOLE` and caps of $3/day and $10/month (D-41, D-42). The PAT is `GITHUB_TOKEN`. Sections below are updated; the password design is kept in §5.1 as the option not taken.

Status: research / design input for implementers. Date: 2026-12-11, revised 2026-12-12.

## 0. As built (2026-12-12, Ezra)

The console backend is implemented. Where this section and the research below differ, this section describes the code; `decisions.md` still wins over both.

| Piece | File | Notes |
|---|---|---|
| Manifest builder | `scripts/build-agents-manifest.mjs` (`npm run build:agents`) | Writes `netlify/functions/_generated/agents.server.json` (instructions + knowledge text, functions only) and `agents.public.json` (name, display name, model, personality and model rationale from `docs/agent-brains.md`, skills, knowledge file list; **no instructions**). The public file is served by `GET /api/console/agents` after the role check, not as a static asset (§2.2, LLM07). Frontmatter: first line exactly `---` (so `---js` can never run), `yaml` core schema, unique keys, no custom tags. `fable`, any Fable/Mythos ID and unknown models fail the build (D-10). |
| Manifest caps | same | Instructions ≤ 40,000 chars (over = build fails). Knowledge ≤ 100,000 chars per agent, ≤ 40,000 per file, in the order README → `docs/` → `examples/`; files that don't fit are listed with `included: false` and named to the agent, never dropped silently. On 2026-12-12 only `diagnostic-crew-engineer` hits the cap. |
| Path guard | `netlify/functions/_lib/policy.ts` | Port of Rook's reference guard plus: explicit denies for `data/`, `supabase/`, `tests/`, `knowledge/`; dotfiles and dot-folders refused except `.claude/` and `site/.well-known/`; allow-list prefixes matched case-sensitively (deny rules case-insensitively); content must be well-formed text without NUL and without imports reaching `netlify/functions`; unchanged files refused. `validateProposalFiles()` is the one validator used at proposal time and again at Approve, each time against a fresh read of `main`. |
| Chat | `_lib/console-chat.ts`, `console-chat.mts` | System prompt = console preamble + the agent's body + its knowledge text, all from the bundled manifest. Model from the agent's frontmatter, allowed only if it is Opus/Sonnet/Haiku 5.5 **and** priced in `data/pricing.json` (D-33); `inherit` → `CONSOLE_DEFAULT_MODEL` (default `claude-sonnet-5-5`). `max_tokens` 8,000; effort from frontmatter or `medium`; adaptive thinking (the default on the 5.5 models). One strict tool `propose_change {summary, files:[{path, newContent}]}` with `tool_choice: auto` and `disable_parallel_tool_use`. One Claude call per request (no tool loop); deadline 50 s. SDK client: `ANTHROPIC_API_KEY_CONSOLE`, `baseURL` `https://api.anthropic.com`, `maxRetries: 0`, `timeout: 45_000`; refuses to start if `ANTHROPIC_BASE_URL` is set. Caps (D-48): ≤ 8,000 chars per message, ≤ 20 owner turns (≤ 39 messages), ≤ 60,000 chars in total, body ≤ 256 KB. |
| Chat stream | same | SSE `data:` events: `start`, `text`, `proposal` (full public view with diff, hash, highlights), `proposal_rejected` (reasons), `notice` (`refusal`, `truncated`, `max_tokens`, `proposals_unavailable`, `one_proposal_per_reply`), `error` (generic, never the upstream body), `done` (stop reason and estimated cost). `: ping` comments every 10 s. Proposal deletes are not supported. |
| Spend | `_lib/console-spend.ts` | Store `spend`, keys `console/{YYYY-MM-DD}` and `console/month-{YYYY-MM}` (Eastern), value `{usd, calls}`. Before each call the worst case (input chars ÷ 3 as cache-write tokens + 8,000 output tokens) is **reserved** on both keys with CAS writes; over `CONSOLE_DAILY_SPEND_CAP_USD` (3) or `CONSOLE_MONTHLY_SPEND_CAP_USD` (10) → `429 spend_cap_reached`. After the call it is settled to the actual usage cost. A crash leaves the reservation (over-counts, never under-counts). Prices from `data/pricing.json`; all costs are estimates (D-16). |
| Proposals | `_lib/proposals.ts`, `console-proposals.mts` | Store `console`, key `proposals/{uuid}` (`createdAt` epoch ms). Stored with base commit SHA, per-file base blob SHA, a server-rendered unified diff (`diff` package) and risk highlights on added lines: new external hosts, external URLs, `<script`, `fetch(`, `serviceWorker.register(`, inline `on*=` handlers, `innerHTML`-type sinks, `eval`/`new Function`/remote `import()`, `<iframe`, import attributes (`with { type: … }`, `assert { type: … }`; highlight only), and any agent/skill instruction change. `contentHash` = sha256 of canonical JSON of agent, summary, base commit and each file's path, base blob SHA and new content. Pending proposals expire after 24 h. |
| Approve | `console-approve.mts` → `approveProposal()` | Order: kill switch → Origin + JSON → `requireSuperAdmin` + idle/absolute session check → `requireRecentSignIn` (≤ 900 s, else `401 reauth_required`) → body → hash must match the request and the stored content → CAS `pending → committing` (`onlyIfMatch`; a second click gets `409 not_pending`) → read `main` head and each touched file → freshness (blob SHA = base, else `409 stale`) → same validator → blobs → tree with `base_tree` (mode `100644`, type `blob` pinned) → commit with `parents: [head]` → `PATCH refs/heads/main {force: false}` (409/422 → `stale`, never forced). GitHub 403/429/5xx/network → `502 github_unavailable` and the record goes back to `pending`. Response: `commitSha`, `commitUrl`, `deploy.expected` and a note; when every path is under `docs/`, `knowledge/`, `.claude/` or `crew/` the note says, in plain words with no decision IDs, that only documentation, agent or crew files changed, so no deploy runs and the change goes live with the next deploy (D-17). Live deploy status needs a Netlify API token, which we don't hold; the UI links the commit. |
| Reject | `console-reject.mts` | CAS `pending → rejected`. |
| Session and audit | `_lib/console-common.ts` | `sessions/{session_id}` holds `{lastSeen}` (epoch ms); `checkConsoleSession` enforces 15 min idle and 8 h since sign-in. Audit records are new keys `audit/{ISO time}-{uuid}` written with `onlyIfNew`: role denials, `reauth_required`, proposals created/refused, approve started, committed, stale, failures, spend-cap refusals, chat errors. User ID and a 16-hex session tag only; no tokens, no message text. |
| GitHub | `_lib/github.ts` | `GITHUB_TOKEN`, `CONSOLE_REPO` (default `dgordo29/lumenAI-org-designer`), `CONSOLE_BRANCH` (default `main`), API version `2026-03-10`. `GITHUB_API_URL` may only be `https://api.github.com` or a localhost mock, so an env var can't send the PAT elsewhere. Reads refuse anything that isn't a UTF-8 regular file ≤ 400 KB. |
| Kill switch | every console route | `CONSOLE_ENABLED` must be exactly `"true"`; anything else → 404 before any auth, Blobs or Claude work. |

Tests (Vitest, no network): `tests/console-policy.test.ts`, `tests/console-chat.test.ts`, `tests/console-approve.test.ts` (fake Git Data API), `tests/console-spend.test.ts`; `node --test tests/console-manifest.test.mjs`. Known limit: the policy's "imports from `netlify/functions`" text check is a hard reject on every file type, so files whose prose quotes such an import (today `docs/04-architecture.md`, this doc, and `src/web/lib/{api,report-render,shell}.ts`, which import contract types) can't be edited from the console; kept as is pending a security-engineer decision. End to end against the dev server: `node --test scripts/dev-console-flow.test.mjs` (chat → proposal → approve → commit, deny-list, D-32 frontmatter, both stale paths, reauth).

**Local dev (`npm run dev`, dev only, nothing here is imported by functions):**

| What | How |
|---|---|
| Dev users (any password) | `owner@lumenai.test` (super_admin), `user@lumenai.test` (403 on the console), `owner-stale@lumenai.test` (super_admin whose `amr` sign-in is always 20 min old: chat works, Approve → `401 reauth_required`; signing in again as owner-stale@ stays stale, so finish with owner@). |
| Chat trigger words (last owner message) | `propose` → update `site/content/copy.json` (`console.intro`, deploys); `propose docs` → update `docs/README.md` (docs-only, no deploy, D-17); `propose netlify` → `netlify.toml`, refused by the path guard; `propose frontmatter` → frontmatter edit of `.claude/agents/frontend-engineer.md`, refused (D-32). Anything else gets a short canned reply. Code: `mockProposalInput()` in `scripts/dev-mocks.mjs`. |
| GitHub | `scripts/dev-mock-github.mjs`: in-memory Git Data + Contents API on `127.0.0.1:<random>`, set as `GITHUB_API_URL` (a shell value is ignored); requires `Bearer localdevmock`. The seed commit reads files lazily from the working tree, only under the console allow-list roots and never secret-looking names. Approved commits live in memory only; the disk is never written. `api.github.com` is still refused. |
| Stale paths | `GET /__dev/github` (head, commits, last calls, `apiUrl`). `POST /__dev/github/move-main` with `{}` commits on main touching the files the last proposal read (Approve → `409 stale`), `{"unrelated": true}` touches an unrelated file (Approve still commits, on the new head), `{"paths": [...]}` picks files. `POST /__dev/github/race` makes the next `PATCH` ref lose a race (`422` → `409 stale`). `POST /__dev/github/reset`. All need `content-type: application/json`. |

The dev server and the GitHub mock listen on `127.0.0.1` only (W3-07). Not built yet: the background job path (§6 pattern 2) and the optional read-only `read_file` tool; agents ask the owner to paste a file's current content instead.

Scope: the "Agent Console" (Agents page) inside the deployed LumenAI Org Designer PWA (Netlify static site + Netlify Functions, Node/TypeScript, one GitHub repo).

The console has three jobs:

1. **List agents.** Show every agent defined in `.claude/agents/*.md` with its name, model and personality.
2. **Chat.** Let the admin chat with any agent. Claude is called only from a Netlify Function, and the API key stays in a server-side env var.
3. **Propose and approve changes.** An agent can propose code changes. Nothing is committed to GitHub until the human clicks **Approve**. The commit then triggers a Netlify production build.

The core security principle: **the model never holds a credential and never decides what gets committed.** The model only produces a *proposal* (data). Deterministic server code validates the proposal twice, a human approves it, and only then does server code use the GitHub token.

---

## 1. Feature overview and user flow

| Step | Actor | Endpoint | Notes |
|---|---|---|---|
| Sign in | Owner | Supabase Auth (browser, `/signin`) | Email + password or Google (D-43). Every console request then sends `Authorization: Bearer <access token>`; the server requires the `super_admin` role (D-40). |
| List agents | UI | `GET /api/console/agents` | Returns the public fields of `agents.json`. |
| Chat | UI → Function → Claude | `POST /api/console/chat` | Streams the reply. The agent may call `propose_change`. |
| Review | UI | `GET /api/console/proposals/:id` | The server renders the diff against the current `main`. |
| Approve / Reject | Owner | `POST /api/console/approve` / `reject` | Approve needs a sign-in within the last 15 minutes (`amr` timestamp, D-40). Re-validates the proposal, then commits atomically. |
| Status | UI | `GET /api/console/proposals/:id/status` | Shows the commit SHA and a link to the Netlify deploy. |

```mermaid
sequenceDiagram
    autonumber
    actor U as Admin (browser)
    participant UI as Console UI (static)
    participant F as Netlify Functions
    participant B as Netlify Blobs
    participant C as Claude API
    participant G as GitHub API
    participant N as Netlify Build

    U->>UI: open /console (signed in with Supabase)
    UI->>F: GET /api/console/agents + Bearer token
    F->>F: getClaims(token), profiles.role = super_admin (D-40)
    F-->>UI: [{name, model, description, personality}]
    U->>UI: chat with agent X
    UI->>F: POST /api/console/chat {agentName, messages}
    F->>F: load system prompt for X from bundled manifest (never from client)
    F->>C: messages.stream(model(X), system, tools=[propose_change])
    C-->>F: text deltas + tool_use propose_change{files, rationale}
    F->>F: validate proposal (paths, size, count, text-only, deny-list)
    F->>B: put proposal {status: pending, baseSha, contentHash}
    F-->>UI: stream text + proposal card {proposalId, contentHash}
    UI->>F: GET /api/console/proposals/:id
    F->>G: GET current file contents (read)
    F-->>UI: server-rendered diff
    U->>UI: Approve
    UI->>F: POST /api/console/approve {proposalId, contentHash} + Bearer token
    F->>F: role + sign-in ≤ 15 min (amr), Origin, re-validate, check hash, CAS pending→committing
    F->>G: git refs/commits/trees/blobs → PATCH ref (force:false)
    G-->>F: new commit SHA
    F->>B: status=committed, audit log entry
    G-->>N: push to production branch triggers build
    UI->>F: poll status
    F-->>UI: committed (sha, deploy link)
```

---

## 2. Listing agents

### 2.1 Source format (verified)

Claude Code subagents are Markdown files with YAML frontmatter. The body becomes the subagent's system prompt ([sub-agents doc](https://code.claude.com/docs/en/sub-agents)). Project subagents live in `.claude/agents/`, and Claude Code scans that directory **recursively**: subfolders are allowed, and identity comes only from the `name` field ([ibid.](https://code.claude.com/docs/en/sub-agents)). Example from the docs:

```markdown
---
name: code-reviewer
description: Reviews code for quality and best practices
tools: Read, Glob, Grep
model: sonnet
---
You are a code reviewer. ...
```

Frontmatter fields (only `name` and `description` are required). Unknown fields are ignored silently ([ibid.](https://code.claude.com/docs/en/sub-agents)):

| Field | Meaning (summary) | Console use |
|---|---|---|
| `name` | Unique ID, ≤256 chars, no `:`, must not start with `-` | Key, display |
| `description` | When Claude should delegate to it | Display |
| `tools` | Comma string or YAML list. Inherits all if omitted | Display only. **Not** mapped to API tools |
| `disallowedTools` | Tools to remove | Ignore |
| `model` | `sonnet`, `opus`, `haiku`, `fable`, a full model ID (e.g. `claude-opus-5-5`), or `inherit` | Map to API model (§3.2). `fable` is rejected (D-10); CI's `scripts/check-agent-frontmatter.py` also fails on it (D-25) |
| `permissionMode`, `mcpServers`, `hooks`, `maxTurns`, `autoCompactWindow`, `skills`, `memory`, `background`, `omitClaudeMd`, `effort`, `isolation`, `color`, `initialPrompt`, `experimental` | Claude Code runtime settings | `effort` → `output_config.effort`. `color` → UI. **Ignore** `mcpServers`/`hooks`/`permissionMode` (they never grant capabilities in the console) |

Claude Code skips a file when it has no `name`, when the opening `---` is not on line 1, when `name` is invalid, when `description` is missing, or when the YAML does not parse ([ibid.](https://code.claude.com/docs/en/sub-agents)). The manifest builder should apply the same rules and **fail the build** on duplicate names.

### 2.2 Build-time manifest

A build script (`scripts/build-agents-manifest.mjs`, run in the Netlify build command before bundling) parses the agent files with a **strict YAML-only parser** and emits two artifacts. **Don't use `gray-matter` with its defaults:** it ships a JavaScript front-matter engine, so a file starting `---js` (or `---javascript`) would have its frontmatter *evaluated* at build time, where every env var is visible on the Free plan (D-13, D-33, D-34). Split the frontmatter by hand (first line exactly `---`, next line exactly `---`) and parse it with `yaml`'s `parse()` (core schema, no custom tags); refuse any other opening fence.

- `netlify/functions/_generated/agents.public.json`: `name`, `description`, `model` (resolved), `color`, and the `personality` from `docs/agent-brains.md` (as built, §0; not a slice of the system prompt). It is **not** a static asset: `GET /api/console/agents` returns it after the role check (`site/console/**` is deny-listed and holds only the UI, D-32).
- `netlify/functions/_generated/agents.server.json`: the above **plus the full system prompt**. It is bundled into the functions only and used by `chat`, so the system prompt is never trusted from the client.

Showing "personality" means showing the system prompt to the admin. That is acceptable because the admin owns the repo. Still, serve `agents.public.json` through `GET /api/console/agents` (session-checked) instead of as a public static file, so that an anonymous visitor cannot enumerate prompts (OWASP [LLM07 System Prompt Leakage](https://genai.owasp.org/llmrisk/llm072025-system-prompt-leakage/)). Never put secrets in agent files. Netlify secret scanning fails a build if a value of an env var flagged as secret appears in repo code or build output ([Netlify Secrets Controller](https://docs.netlify.com/build/environment-variables/secrets-controller.md)).

```ts
// scripts/build-agents-manifest.mjs (sketch; scripts/** is deny-listed, D-12)
import { parse as parseYaml } from "yaml";   // YAML only; no JS front-matter engine (D-33)
import fg from "fast-glob";
import { readFileSync, writeFileSync } from "node:fs";

function splitFrontmatter(raw) {             // refuses ---js, ---json, missing fence
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  return m ? { data: parseYaml(m[1]) ?? {}, content: m[2] } : null;
}

const NAME_RE = /^(?!-)[^:]{1,256}$/;
const files = await fg(".claude/agents/**/*.md");
const seen = new Set<string>();
const agents = files.flatMap((path) => {
  const raw = readFileSync(path, "utf8");
  if (!raw.startsWith("---")) return [];                 // treated as docs by Claude Code
  const fm = splitFrontmatter(raw); if (!fm) return [];
  const { data, content } = fm;
  if (!data.name || !data.description) return [];
  if (!NAME_RE.test(String(data.name))) throw new Error(`bad name in ${path}`);
  if (seen.has(data.name)) throw new Error(`duplicate agent name ${data.name}`);
  seen.add(data.name);
  return [{ name: data.name, description: String(data.description),
            modelAlias: String(data.model ?? "inherit"),
            effort: data.effort, color: data.color,
            systemPrompt: content.trim(), sourcePath: path }];
});
writeFileSync("netlify/functions/_generated/agents.server.json", JSON.stringify(agents));
writeFileSync("netlify/functions/_generated/agents.public.json",
  JSON.stringify(agents.map(({ systemPrompt, sourcePath, ...pub }) =>
    ({ ...pub, personality: systemPrompt.slice(0, 600) }))));
```

---

## 3. Chat function

### 3.1 Contract

`POST /api/console/chat`, body `{ agentName: string, messages: {role:"user"|"assistant", content:string}[] }`.

Server rules:

- **Access check** first (D-40): verify the Supabase token (`getClaims`), reject anonymous users, require `profiles.role = 'super_admin'`, check `Origin`, the 15-minute idle and 8-hour absolute limits. Reject with 401/403 before any parsing work.
- `agentName` must exist in `agents.server.json`. The system prompt comes from there, **never** from the request body.
- **Input caps (D-48):** each message ≤ 8,000 chars; ≤ 20 turns; total ≤ 60,000 chars. Return 413 if exceeded. Strip any client-sent `system` or `tool_use` blocks, because the client can only send plain text turns.
- Calls are bounded: `max_tokens` (e.g. 8k for chat), `output_config.effort` from the agent's `effort` or `medium`. This addresses OWASP [LLM10 Unbounded Consumption](https://genai.owasp.org/llmrisk/llm102025-unbounded-consumption/).
- Netlify's code-based `rateLimit` is available on all plans (2 rules per project on Free/Personal, 5 on Pro), `windowSize` max 180 s, and enforcement can lag up to ~10 s ([Netlify rate limiting](https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting.md)). On the Free plan the 2 rules go on `/api/diagnostic/start` and, since `/api/console/login` is gone (D-40), `/api/console/chat` (e.g. 20 requests per 60 s per IP). Chat is also bounded by the `super_admin` gate and by the console spend ledger: **$3 a day and $10 a month** (`CONSOLE_DAILY_SPEND_CAP_USD`, `CONSOLE_MONTHLY_SPEND_CAP_USD`), checked before every Claude call and updated from each response's `usage`. Console spend is a separate ledger from diagnostics (`spend/console/{date}`), so console use can't eat the diagnostics budget.

### 3.2 Model mapping

Model facts below were supplied as verified from Anthropic docs ([models overview](https://platform.claude.com/docs/en/about-claude/models/overview)): `claude-opus-5-5` costs $4/$20 per MTok, has thinking always on, and takes effort via `output_config.effort` (default `medium`). D-10 allows only the `opus`, `sonnet`, `haiku` and `inherit` aliases. `claude-sonnet-5-5` costs $2/$10. `claude-haiku-5-5` costs $0.10/$0.50.

| Frontmatter `model` | API model |
|---|---|
| `opus` | `claude-opus-5-5` |
| `sonnet` | `claude-sonnet-5-5` |
| `haiku` | `claude-haiku-5-5` |
| `inherit` / omitted | `CONSOLE_DEFAULT_MODEL` env (default `claude-sonnet-5-5`, cheaper under the $3/day cap) |
| full ID (e.g. `claude-opus-5-5`) | passed through **only if** it is in a server allow-list |
| `fable` | **rejected** (decision D-10): the manifest build fails |
| unknown | app default, plus a build-time warning |

### 3.3 The `propose_change` tool

Notes on the API (as supplied from Anthropic docs, [tool use](https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview)):

- On `claude-opus-5-5` and `claude-sonnet-5-5`, forced `tool_choice` (`any`/`tool`) returns 400 (Haiku 5.5 accepts it, but the console never forces a tool). Use `tool_choice: {type:"auto"}` with `strict: true` on the tool so that inputs match the schema exactly.
- Stream with `client.messages.stream()` and call `finalMessage()` at the end.
- Check `stop_reason === "refusal"`.
- Use prompt caching for the system prompt and tools ([prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)).

**Proposal format: send full new file content, not unified diffs.** With full content the server computes the diff for display, and there is no fuzzy patch application. A malformed hunk cannot apply differently from what the human saw.

```ts
const proposeChangeTool = {
  name: "propose_change",
  description:
    "Propose edits to repository files for human review. Nothing is committed until a human approves. " +
    "Provide the COMPLETE new content of each file. Only allow-listed paths are accepted (site/, src/, docs/, crew/, and the body of .claude/agents/ and .claude/skills/ files).",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["title", "rationale", "files"],
    properties: {
      title: { type: "string", description: "Short commit title (<=72 chars)" },
      rationale: { type: "string", description: "Why this change; shown to the reviewer" },
      files: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["path", "action", "content"],
          properties: {
            path: { type: "string", description: "Repo-relative POSIX path" },
            action: { type: "string", enum: ["create", "update", "delete"] },
            content: { type: "string", description: "Full new UTF-8 content; empty string for delete" },
          },
        },
      },
    },
  },
} as const;
```

Length and count limits are enforced in server code rather than relied on in the schema.

### 3.4 Streaming function sketch

Netlify Functions stream when you return a `Response` whose body is a `ReadableStream` ([Functions API](https://docs.netlify.com/build/functions/api/)). Streamed responses can be up to 20 MB. The synchronous execution limit is **60 seconds** and is not configurable ([Functions configuration](https://docs.netlify.com/build/functions/configuration.md)). Treat 60 s as the hard ceiling for a streamed chat turn as well.

```ts
// netlify/functions/console-chat.mts
import type { Config, Context } from "@netlify/functions";
import Anthropic from "@anthropic-ai/sdk";
import { getStore } from "@netlify/blobs";
import agents from "./_generated/agents.server.json" with { type: "json" };
import { requireSuperAdmin, assertConsoleEnabled } from "./_lib/auth.ts";
import { checkConsoleSpend, recordConsoleSpend } from "./_lib/spend.ts";
import { validateProposal, hashProposal } from "./_lib/policy.ts";
import { resolveModel } from "./_lib/models.ts";

// D-41: the console has its own key and Anthropic workspace. D-42: explicit baseURL, and
// refuse to start if ANTHROPIC_BASE_URL is set (no AI Gateway billing, no key sent elsewhere).
// D-21: no SDK retries, so one attempt can't run past the function limit.
if (process.env.ANTHROPIC_BASE_URL) throw new Error("ANTHROPIC_BASE_URL must not be set");
const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY_CONSOLE,
  baseURL: "https://api.anthropic.com", maxRetries: 0, timeout: 45_000 });

export default async (req: Request, ctx: Context) => {
  assertConsoleEnabled();
  const session = await requireSuperAdmin(req);            // 401/403: token, role, Origin, idle (D-40)
  await checkConsoleSpend();                                // 429 when the $3/day or $10/month cap is reached (D-42)
  const { agentName, messages } = parseAndCap(await req.json()); // 400/413
  const agent = agents.find((a) => a.name === agentName);
  if (!agent) return new Response("unknown agent", { status: 404 });

  const enc = new TextEncoder();
  const body = new ReadableStream({
    async start(ctrl) {
      const send = (o: unknown) => ctrl.enqueue(enc.encode(`data: ${JSON.stringify(o)}\n\n`));
      try {
        const stream = client.messages.stream({
          model: resolveModel(agent.modelAlias),
          max_tokens: 8000,
          output_config: { effort: agent.effort ?? "medium" },
          system: [{ type: "text", text: CONSOLE_PREAMBLE + agent.systemPrompt,
                     cache_control: { type: "ephemeral" } }],
          tools: [proposeChangeTool],
          tool_choice: { type: "auto" },
          messages,
        });
        stream.on("text", (t) => send({ type: "text", t }));
        const final = await stream.finalMessage();
        ctx.waitUntil(recordConsoleSpend(final.usage, final.model));   // every call counts (D-27, D-42)
        if (final.stop_reason === "refusal") send({ type: "refusal" });
        for (const block of final.content) {
          if (block.type !== "tool_use" || block.name !== "propose_change") continue;
          const result = await validateProposal(block.input);  // same function used at approve
          if (!result.ok) { send({ type: "proposal_rejected", reasons: result.reasons }); continue; }
          const id = crypto.randomUUID();
          const record = { id, agentName, createdBy: session.userId, createdAt: Date.now(),
                           status: "pending", baseCommitSha: result.baseCommitSha,
                           baseBlobShas: result.baseBlobShas, proposal: result.normalized,
                           contentHash: hashProposal(result.normalized) };
          await getStore({ name: "console-proposals", consistency: "strong" })
            .setJSON(id, record, { onlyIfNew: true });
          send({ type: "proposal", id, contentHash: record.contentHash,
                 files: result.normalized.files.map((f) => ({ path: f.path, action: f.action })) });
        }
      } catch (e) { send({ type: "error" }); }  // never echo upstream error bodies
      finally { ctrl.close(); }
    },
  });
  return new Response(body, { headers: { "content-type": "text/event-stream",
                                         "cache-control": "no-store" } });
};

export const config: Config = {
  path: "/api/console/chat", method: "POST",
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] }, // Free plan rule 2 (D-40)
};
```

`CONSOLE_PREAMBLE` tells the agent:

- it is running inside a review console;
- it can only *propose* changes;
- it must send complete files;
- it must not touch configuration, functions or CI.

The preamble is guidance only. The real enforcement is server-side (§4).

**Optional read access.** Agents often need to see current file contents. A second tool, `read_file(path)`, can be served by the function through `GET /repos/{o}/{r}/contents/{path}`, restricted to the same allow-list and a byte cap. That turns a single call into a short tool loop, so keep the loop bounded (e.g. ≤ 6 iterations) within the 60 s budget, or move it to the job pattern in §6.

### 3.5 Proposal storage (Netlify Blobs)

- Use a **site-wide** store (`getStore`). It persists across deploys ([Netlify Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs.md)).
- Blobs are eventually consistent by default (updates propagate within 60 s). Open the store with `consistency: "strong"` for proposals and audit records ([ibid.](https://docs.netlify.com/build/data-and-storage/netlify-blobs.md)).
- `setJSON(..., { onlyIfMatch: etag })` and `onlyIfNew` provide atomic conditional writes ([ibid.](https://docs.netlify.com/build/data-and-storage/netlify-blobs.md)). Use them for the `pending → committing → committed|failed` state machine so that a double-click or replay cannot commit twice.
- Record shape: `{id, agentName, createdBy, createdAt, status, baseCommitSha, baseBlobShas{path→sha|null}, proposal, contentHash (sha256 of canonical JSON), commitSha?, error?}`.
- Expire pending proposals after 24 h.

---

## 4. Approve function

### 4.1 Validation (run at proposal time **and again** at approval time)

| Check | Rule |
|---|---|
| Path normalization | POSIX, relative, no `..`, no leading `/`, no `\`, no NUL/control chars, NFC-normalized, case-insensitive comparison against the deny-list |
| Allow-list | `site/**`, `src/**`, `docs/**`, `.claude/agents/**`, `.claude/skills/**`, `crew/**` (default-deny everything else). `.claude/agents/**` and `.claude/skills/**` are **body-only** (D-32): the proposal must keep the current frontmatter block byte-for-byte, checked against `main` at proposal time and again at Approve; new files there are refused. |
| Deny-list (wins over allow) | **Folders and build files:** `netlify.toml`, `netlify/**` (all functions, including the console's own code), `scripts/**` (build scripts run in CI with secrets), `package.json`, any lockfile (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`), `.github/**`, `.claude/settings*.json`, `.claude/hooks/**`, and **any file imported by `netlify/functions`** (D-31; the old wording "any file that imports from `netlify/functions`" pointed the wrong way). The import rule is enforced at build time by `scripts/check-function-imports.mjs`, which fails if a function bundle includes a code file under `site/`, `src/`, `docs/`, `.claude/` or `crew/`. **Round three (D-31, D-32):** `src/lib/economics.ts`, `src/lib/schemas/**`, `site/console/**`, `site/sw.js`, `site/manifest.webmanifest`, and auto-discovered tool config files anywhere (`*.config.{js,cjs,mjs,ts,mts,cts}`, `.babelrc*`, `.postcssrc*`, `tsconfig*.json`, `jsconfig.json`, `.browserslistrc`). Enforcing code itself lives in `netlify/functions/_lib/` (already denied). **Secret files anywhere in the tree (D-22), matched by path and file name, never by words inside a name:** a file name of `.env` or starting `.env.`; extensions `.pem`, `.key`, `.p12`, `.pfx`, `.jks`, `.keystore`; names starting `id_rsa`, `id_ecdsa` or `id_ed25519`; `.npmrc`, `.netrc`, `.pypirc`, `.git-credentials`, `credentials.json`, `token.json`, `tokens.json`, `secrets.json`, `secrets.yml`, `secrets.yaml`, `secrets.toml`, `.secrets`, any file ending `.token`; `netlify.toml`, `_headers` and `_redirects` in any folder; anything under `.netlify/`. Resolved by D-22: the old word rule (`/secret\|credential\|token/i`) is gone because it blocked `.claude/skills/design-tokens/SKILL.md` and `.claude/skills/secrets-least-privilege/SKILL.md`. Tests assert both stay editable and every rule above still denies |
| Count / size | ≤ 20 files. ≤ 200 KB per file. ≤ 1 MB total |
| Text only | Valid UTF-8, no NUL bytes, extension allow-list (`.ts .tsx .js .css .html .md .json .svg .webmanifest`) |
| Mode | Always `100644`. Never executable, symlink (`120000`) or submodule (`160000`). The Git trees API accepts all of these modes ([Git trees](https://docs.github.com/en/rest/git/trees#create-a-tree)), so the server must pin it |
| Integrity | `contentHash` in the request must equal the stored hash, so the human approves exactly what they reviewed |
| Freshness | Re-read `main`. If any touched file's blob SHA differs from `baseBlobShas`, reject as **stale** and ask the agent to re-propose. Unrelated new commits on `main` are fine because the new commit is parented on the current head |

**Should agents be able to modify function code, or anything functions import?** No. If an agent can edit `netlify/functions/**`, `netlify.toml`, build scripts or `package.json`, one approved-but-misread proposal could weaken the sign-in and role checks, widen the path policy, exfiltrate env vars at build time, or add a malicious dependency. Prompt injection makes this a realistic path, not a theoretical one ([LLM01](https://genai.owasp.org/llmrisk/llm01-prompt-injection/), [LLM06 Excessive Agency](https://genai.owasp.org/llmrisk/llm062025-excessive-agency/)).

Recommendation: keep security-critical paths in a hard-coded deny-list inside the approve function. Those paths, including the deny-list itself, change only through normal human git workflow. Do not grant the token GitHub's separate **Workflows** permission, which is needed in addition to Contents to write workflow files ([contents API permissions](https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents)). Then even a policy bug cannot touch `.github/workflows`.

### 4.2 GitHub API: recommended approach

**Contents API** (`PUT /repos/{owner}/{repo}/contents/{path}`) takes:

- `message`;
- `content` (Base64);
- `sha` (**required when updating** an existing file);
- `branch`;
- `committer`/`author`, each needing both name and email or you get a 422.

It commits **one file per call**, and parallel calls to it and the delete endpoint conflict, so they must run serially ([contents API](https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents)). A 3-file proposal therefore becomes 3 commits and 3 Netlify builds, with a broken intermediate state if call 2 fails.

**Git Data API (recommended; atomic, one commit, one build):**

1. `GET /repos/{o}/{r}/git/ref/heads/main` → head commit SHA. Compare it to the freshness check above.
2. `GET /repos/{o}/{r}/git/commits/{head}` → `tree.sha`.
3. `POST /repos/{o}/{r}/git/blobs` per file (`encoding: "base64"`), or pass `content` inline in tree entries. `sha: null` deletes a path ([Git trees](https://docs.github.com/en/rest/git/trees#create-a-tree)).
4. `POST /repos/{o}/{r}/git/trees` with `base_tree = tree.sha`. **Always** set `base_tree`. Without it, every file not listed is deleted in the new commit ([ibid.](https://docs.github.com/en/rest/git/trees#create-a-tree)).
5. `POST /repos/{o}/{r}/git/commits` with `{message, tree, parents:[head]}` ([commits](https://docs.github.com/en/rest/git/commits#create-a-commit)).
6. `PATCH /repos/{o}/{r}/git/refs/heads/main` with `{sha, force:false}`. `force:false` guarantees a fast-forward and will not overwrite concurrent work ([refs](https://docs.github.com/en/rest/git/refs#update-a-reference)). On a non-fast-forward error, mark the proposal stale.

All of these need fine-grained permission **Contents: write** ([Git trees](https://docs.github.com/en/rest/git/trees#create-a-tree)). Send:

- `Accept: application/vnd.github+json`
- `X-GitHub-Api-Version: 2026-03-10` (the version current in GitHub's docs today; pin it in config)

([Git trees example](https://docs.github.com/en/rest/git/trees#create-a-tree)).

```ts
// netlify/functions/_lib/github.ts (sketch)
const GH = "https://api.github.com";
const h = () => ({
  Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": process.env.GITHUB_API_VERSION ?? "2026-03-10",
});
async function gh<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(`${GH}${path}`, { method, headers: h(), body: body && JSON.stringify(body) });
  if (!r.ok) throw new GitHubError(r.status, await r.text()); // log server-side only
  return r.json() as Promise<T>;
}

export async function commitAtomically(repo: string, branch: string,
    files: { path: string; action: "create" | "update" | "delete"; content: string }[],
    message: string): Promise<string> {
  const ref = await gh<{ object: { sha: string } }>("GET", `/repos/${repo}/git/ref/heads/${branch}`);
  const head = ref.object.sha;
  const commit = await gh<{ tree: { sha: string } }>("GET", `/repos/${repo}/git/commits/${head}`);
  const tree = await gh<{ sha: string }>("POST", `/repos/${repo}/git/trees`, {
    base_tree: commit.tree.sha,
    tree: files.map((f) => f.action === "delete"
      ? { path: f.path, mode: "100644", type: "blob", sha: null }
      : { path: f.path, mode: "100644", type: "blob", content: f.content }),
  });
  const newCommit = await gh<{ sha: string }>("POST", `/repos/${repo}/git/commits`,
    { message, tree: tree.sha, parents: [head] });
  await gh("PATCH", `/repos/${repo}/git/refs/heads/${branch}`, { sha: newCommit.sha, force: false });
  return newCommit.sha;
}
```

Commit message template:

```
console: <title> (proposal <id>)

<rationale, truncated to 2,000 chars>

Proposed-by-agent: <agentName>
Approved-at: <ISO time>
Console-Proposal: <id>
Content-Hash: sha256:<hash>
```

### 4.3 Direct-to-main vs branch + PR

| | Direct commit to `main` | Branch `console/<id>` + PR |
|---|---|---|
| Token permissions | Contents: write | Contents: write + **Pull requests: write** |
| Deploy | Production build on push | Netlify **Deploy Preview** on the PR ([deploy previews](https://docs.netlify.com/deploy/deploy-types/deploy-previews/)). Merge triggers production |
| Branch protection / rulesets | Fails if `main` requires PRs, reviews or status checks (the token's user would need bypass) ([rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets)) | Works with protection. CI and checks run |
| Human gates | One (Approve) | Two (Approve, then Merge), plus a visual check on the preview URL |

Resolved by D-12: Approve commits **directly to `main`** for allow-listed content paths only; there is no PR step. Branch protection on `main` must not require PRs. The PR ("Preview first") mode below stays a research option only; adopting it would need a new owner decision, since D-14 grants the token no Pull requests permission. Deploy credits (D-17): each production deploy costs 15 of the Free plan's 300 monthly credits, so about 20 deploying Approves a month fit. `scripts/netlify-ignore.sh` skips the deploy when a commit only touches `docs/`, `knowledge/`, `.claude/` or `crew/`; such changes go live with the next deploy that touches other files.

Option not taken: **Phase 2** "Preview first" mode: create the ref with `POST /git/refs`, open a PR, show the Deploy Preview link in the console, and merge from the console or GitHub.

### 4.4 Token choice

**Fine-grained PAT (simplest):**

- Resource owner: the repo's owner. **Only select repositories → this repo.**
- Permissions: **Contents: Read and write** (Metadata: read is included automatically). Never Workflows, Pull requests or Administration (D-14). Stored as the secret env var `GITHUB_TOKEN`.
- Expiration: set one (≤ 90 days recommended, with a calendar reminder to rotate). The `expires_in` range is 1–366 days or none. Org owners can impose a max lifetime and can require approval, in which case the token stays `pending` (public-read only) until approved. GitHub deletes PATs unused for a year. There is a cap of 50 fine-grained PATs per user. GitHub states that long-lived integrations should prefer a GitHub App ([managing PATs](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)).
- Rate limit: 5,000 req/h, shared with the user's other PAT and app usage ([REST rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)). One approval costs about 6 calls, so it is not a concern. Secondary limits matter more: ≤ 80 content-creating requests/min and ≤ 500/h, and POST/PATCH costs 5 points ([ibid.](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)). Back off on 403/429 using `retry-after` / `x-ratelimit-reset`.

**GitHub App (stronger, recommended for orgs):**

- Install it on this one repo with Contents: write.
- The function mints a short-lived installation token, valid for one hour ([installation tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app)), by signing a JWT with the app private key (Netlify secret).
- Commits are attributed to the bot, not a human. The token is not tied to a person leaving.
- Installation rate limit is at least 5,000/h ([REST rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)).

### 4.5 Deploy trigger

Netlify builds automatically on a push to the production branch, so the commit itself triggers the build and no extra call is needed. **Build hooks** (a secret URL that starts a build when it receives a POST, with optional `trigger_branch`, `trigger_title`, `clear_cache`) are an alternative. They are useful for "redeploy without code change" (for example, to publish a `crew/`-only commit the D-17 ignore rule skipped; ignore rules don't cancel builds started by a build hook), but they are a bearer credential, so keep the URL in a secret env var if you use one ([build hooks](https://docs.netlify.com/build/configure-builds/build-hooks.md)). To report status, poll the Netlify API for the deploy whose `commit_ref` equals the new SHA (needs a Netlify PAT, also stored as a secret), or just link to the deploys page.

---

## 5. Security model

### 5.1 Authentication (D-40, 2026-12-12)

The console has **no password of its own**. It uses the app's Supabase sign-in (email + password or Google, D-43) and two extra server-side checks. Full design and tested examples: [08-auth-and-roles.md](08-auth-and-roles.md).

| Check | Where | Rule |
|---|---|---|
| Valid token | every console function | `Authorization: Bearer <access token>`; `supabase.auth.getClaims(token)` verifies it against the project JWKS; `role` claim must be `authenticated` and `is_anonymous` must not be `true`; user ID = `sub` only |
| Role | every console function | the caller's own `profiles` row (read with their token; row level security returns only their row) must have `role = 'super_admin'`; otherwise 403. Read per request, so revoking the role works at once |
| Recent sign-in | `approve` only | newest `amr` entry with method `password`, `oauth`, `otp`, `magiclink` or `recovery` (never `token_refresh`) must be ≤ 900 s old; else `401 {"error":{"code":"reauth_required"}}` and the UI asks the owner to sign in again |
| Idle and absolute limits | every console function | last-seen time per `session_id` in Blobs `console-sessions`; more than 15 min idle → `401 reauth_required`. A sign-in older than 8 h (`amr`) → `401 reauth_required` |
| Origin and content type | every state-changing console function | `Origin` must equal the site origin; `Content-Type: application/json` |
| Kill switch | every console function | `CONSOLE_ENABLED` anything but `"true"` → 404 |
| Rate limit | `/api/console/chat` | Free-plan code rule 2 (D-13), per IP |

CSRF: console calls send the access token in a header, never an ambient cookie, so a cross-site form can't carry it. The `Origin` and JSON content-type checks remain as defence in depth (the old `X-Console-CSRF` token and `__Host-console_session` cookie are gone with the password).

**Option not taken (kept for history):** a single admin password stored as an Argon2id/scrypt hash in `CONSOLE_PASSWORD_HASH`, an optional pepper, a global lockout after 10 failures, an HMAC session cookie signed with `SESSION_SECRET`, and password re-entry on Approve ([OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)). Dropped by D-40 because the build guide protects the Agents page with Supabase sign-in and the `super_admin` role. Netlify site password protection is still Pro+ only and not used.

### 5.2 Secrets

| Env var | Purpose | Notes |
|---|---|---|
| `ANTHROPIC_API_KEY_CONSOLE` | Console chat (D-41) | Secret, production context. Its own Anthropic workspace with a monthly limit just above $10 (D-42) |
| `GITHUB_TOKEN` | Commit (D-14, D-41) | Secret. Fine-grained PAT, this repo only, Contents R/W, expiry ≤ 90 days. A GitHub App (`GH_APP_ID` + `GH_APP_PRIVATE_KEY`) is the option not taken |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Token verification and the caller's own `profiles` read | Public by design |
| `CONSOLE_DAILY_SPEND_CAP_USD` (3), `CONSOLE_MONTHLY_SPEND_CAP_USD` (10) | Console spend ledger (D-42) | Not secret |
| `CONSOLE_ENABLED` | Kill switch | Not secret. Anything but `"true"` makes every console function return 404 |
| `CONSOLE_REPO`, `CONSOLE_BRANCH`, `CONSOLE_DEFAULT_MODEL` | Config | Not secret |

The console never uses `ANTHROPIC_API_KEY` (diagnostics) or `SUPABASE_SECRET_KEY` (diagnostic run records only, D-43). `CONSOLE_PASSWORD_HASH`, `CONSOLE_PEPPER` and `SESSION_SECRET` no longer exist (D-40).

**Residual risk (security review, 2026-12-12):** `SUPABASE_SECRET_KEY` has no grant on `profiles`, so it can't promote an account through the database, but the same key can call the Supabase Auth admin API, set the owner's password and sign in, which passes the 15-minute check on Approve. A leaked secret key is therefore a console (and commit-to-`main`) compromise. Controls: the key lives only in function env vars, nothing in the Netlify build reads it (D-34), rotate it in Supabase on any suspicion. Open question for the owner: require Supabase MFA (`aal2`) for `/api/console/*` (doc 08 open item 7).

Netlify secret env vars are write-only after they are set and are scoped to explicit deploy contexts (set them for **production only**, so deploy previews never hold them). Scoping a variable to Functions only is a paid feature, so on the Free plan (D-13) every variable is visible to builds and functions; front-end code must never read them. They cannot use the post-processing scope. Only code running on Netlify sees unmasked values. Secret scanning fails the build if a secret value (plain, base64 or URI-encoded) appears in repo or build output ([Secrets Controller](https://docs.netlify.com/build/environment-variables/secrets-controller.md)). Never prefix these vars with framework public prefixes (`VITE_`, `NEXT_PUBLIC_`), because that inlines them into the client bundle.

### 5.3 Output handling and prompt injection

- Agent text is untrusted. Render chat as **Markdown converted to sanitized HTML** (e.g. DOMPurify) or as plain text. Never use `innerHTML` with raw model output. Diffs are rendered as escaped text ([LLM05 Improper Output Handling](https://genai.owasp.org/llmrisk/llm052025-improper-output-handling/)).
- Injection sources include user-pasted content, repo files read via `read_file`, and the agent prompts themselves (anyone with repo write access can edit them). Mitigations:
  - the model has **no credentials and no side-effecting tools**, only `propose_change` (data) and optionally read-only `read_file`;
  - the server-side allow/deny-list is authoritative;
  - the human sees a server-computed full diff with deny-listed or unusual changes highlighted, such as new `<script>` tags, external URLs, or `fetch(` to new hosts;
  - Approve binds to `contentHash`.

  ([LLM01](https://genai.owasp.org/llmrisk/llm01-prompt-injection/), [LLM06](https://genai.owasp.org/llmrisk/llm062025-excessive-agency/))
- **CSP** for `/console/*` via `_headers` (a deny-listed file, so it is human-owned): `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https://YOUR-PROJECT-REF.supabase.co; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`, plus `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`. Since D-40 the console page uses supabase-js to hold the session and refresh the token, so its `connect-src` must allow the Supabase origin over `https:` (no `wss:` needed). Where both the site-wide and console headers apply, the browser enforces both, so the site-wide D-18 policy must keep that origin too.
- **PWA caveat:** the service worker must **not** cache `/api/console/**` or console HTML. Use network-only for those routes.

### 5.4 Audit and operations

- Append-only audit records in Blobs store `console-audit` (key `YYYY/MM/DD/<ts>-<uuid>`) for role denials (403), `reauth_required`, proposal created/rejected, approve, commit SHA, spend-cap refusals and errors. Each record holds the Supabase user ID, `session_id` and an IP hash, never tokens.
- `CONSOLE_ENABLED=false` plus a redeploy disables the feature instantly. Removing `super_admin` from a `profiles` row locks that person out on their next request. Revoking the PAT or uninstalling the App disables commits even if the code is compromised.
- Log GitHub and Anthropic errors server-side only. Return generic errors to the client.

---

## 6. Long agent jobs within Netlify limits

| Limit (default, not configurable) | Value |
|---|---|
| Synchronous function | 60 s |
| Background function | 15 min |
| Buffered payload | 6 MB |
| Streamed response | 20 MB |
| Background request payload | 256 KB |

Source: [Functions configuration](https://docs.netlify.com/build/functions/configuration.md).

Patterns:

1. **Normal chat turn:** a streaming function with `max_tokens` ≈ 8k and effort `medium`. The SDK client has `maxRetries: 0` and `timeout: 45_000` (D-21). If the elapsed time nears 45 s, abort the Claude stream and send `{type:"truncated"}` so the user can say "continue".
2. **Long jobs** (multi-file refactor, read-file loop):
   - The client calls `POST /api/console/jobs` (sync). It validates the session, stores `{jobId, agentName, messages, status:"queued"}` in Blobs, invokes the background function with only `{jobId}` (the background payload is ≤ 256 KB), and returns `jobId`.
   - The background function runs the loop for up to 15 minutes. Background functions answer `202` immediately ([background functions](https://docs.netlify.com/build/functions/background-functions.md)).
   - It writes progress and partial text to the job record after every Claude call. The client polls `GET /api/console/jobs/:id` every 2–3 s.
   - Background functions use `config.background = true` or the legacy `-background` filename suffix. They are retried after 1 and 2 minutes on error, so make each step **idempotent**: key steps by `jobId:step`. They cannot stream. They are available on credit-based plans (including Free) and Enterprise, but not on legacy non-Enterprise plans ([ibid.](https://docs.netlify.com/build/functions/background-functions.md)).
   - The background function must verify the job record was created by an authenticated `super_admin` call. It has no token of its own, so it trusts only the `jobId` lookup plus a server-generated nonce stored in the record.
   - **Netlify retries a failed background function after 1 and 2 minutes.** Before each Claude call the job claims the step with a conditional write (`jobs/{jobId}/step-{n}/attempt`, `onlyIfNew`), checks the console spend caps, and catches every error instead of throwing, so an automatic retry never repeats a paid call (same pattern as D-35).
3. **Chunked loop (no background functions):** the client drives N short sync calls (`/jobs/:id/step`). Each step does one bounded Claude call and persists state, the same way as the diagnostic pipeline. This is resumable after tab close because state lives in Blobs.
4. **Bounds per job:** max steps (e.g. 8), max total output tokens, max wall time, and a per-day spend cap checked before each call.

---

## 7. Threat model

| # | Threat | Impact | Mitigation |
|---|---|---|---|
| T1 | Account takeover of the `super_admin` user (password guessing, phished Google account) | Full console access | Supabase Auth's own rate limits and leaked-password protection, a strong unique password or Google with 2-step verification, Approve needs a sign-in ≤ 15 min old (D-40), audit log of role denials and approvals, role removable at once |
| T2 | Token theft via XSS | Approve malicious commits | Sanitized rendering, strict CSP (`script-src 'self'`), short-lived access tokens, Approve needs a fresh sign-in, `site/console/**` and `site/sw.js` not console-editable (D-32) |
| T3 | CSRF on `/approve` | Unwanted commit | Bearer token in a header (not an ambient cookie), Origin check, JSON content type, `contentHash` binding |
| T4 | Prompt injection makes the agent propose a backdoor (e.g. edit to the auth code, the economics, a schema, a tool config that runs at build) | Gate bypass, secret exfiltration | Enforcing code only in `netlify/functions/_lib/` (D-31), build-time import check, hard deny-list incl. tool configs and `site/sw.js` (D-32), frontmatter locked, crew settings pinned (D-33), no tests or editable code in the Netlify build (D-34), no Workflows permission, human diff review |
| T5 | Malicious change inside allowed paths (e.g. a `<script src=evil>` in `site/`) | Client-side compromise of PWA users | Diff highlighting, CSP on the whole site (`script-src 'self'`), audit log. (PR + Deploy Preview mode is not used, D-12) |
| T6 | Path traversal or tricks (`../`, case, unicode, symlink mode) | Writes outside the allow-list | Normalization, case-folded comparison, fixed mode `100644`, reject non-UTF-8 |
| T7 | TOCTOU: proposal changed between review and approve | Commit differs from what was reviewed | Immutable proposal record, `contentHash` check, Blobs conditional writes |
| T8 | Stale base / race with a human commit | Clobbered work | `baseBlobShas` check, `PATCH ref force:false` |
| T9 | Double-approve or replay | Duplicate commits | Status compare-and-set with `onlyIfMatch` |
| T10 | Secret leakage (API key/PAT in bundle, logs, `agents.json`, model context) | Account abuse | Secrets only in Netlify secret env vars (no Functions-only scope on Free, so never read them in front-end code), secret scanning, secret-file deny rules (D-22), never send env or errors to the model or client |
| T11 | System prompt disclosure | Low–medium (IP leakage) | Agents endpoint behind session. No secrets in prompts |
| T12 | Cost blow-up (loops, huge inputs) | Bill shock | Input caps (20 turns, 60K chars), `max_tokens`, step caps, console ledger $3/day and $10/month (D-42), separate Anthropic workspace with its own limit, rate limit on chat |
| T17 | Base-URL redirection (`ANTHROPIC_BASE_URL` set by a platform or attacker) | Key sent to another host, or Gateway billing in credits | Explicit `baseURL: "https://api.anthropic.com"`; refuse to start if `ANTHROPIC_BASE_URL` is set (D-42) |
| T18 | Crew or agent frontmatter edited to a costlier model or larger `max_tokens` | Cost blow-up | Body-only edits for agents/skills (D-32); crew settings pinned in `_lib/crew-steps.ts` with a build check; models outside `pricing.json` refused (D-33) |
| T13 | PAT compromise | Repo write | Single-repo, Contents-only, expiring token, or a GitHub App with 1 h tokens. Rotation runbook |
| T14 | Agent frontmatter claims capabilities (`mcpServers`, `tools: Bash`) | Excessive agency | Console ignores these fields. Only the server-defined tools are offered |
| T15 | Supply chain via dependency edits | Build-time RCE with secrets | `package.json`/lockfiles deny-listed. Human-only dependency changes |
| T16 | Service worker caches console responses | Data exposure on a shared device | Network-only for console routes, `Cache-Control: no-store` |
| T19 | Build-time file read: a console-editable `src/web/*.ts` imports `/proc/self/environ` (or `.env`, `data/**`) `with { type: 'bytes' }`, so esbuild inlines the build environment (every secret, D-13) into a public JS file; base64 slips past text secret scanning (Rook W3-01, 2026-12-12) | All four secrets public | `scripts/web-input-guard.mjs`: an esbuild `onLoad` plugin in `scripts/build-web.mjs` refuses to read any file outside `src/web/`, `node_modules/` and the shared `_lib/contracts.ts` and `_lib/schemas/*.ts`, before the read; the metafile is re-checked; tests in `scripts/web-input-guard.test.mjs` |
| T20 | Console UI source edited from the console (`src/web/console.ts`, `src/web/lib/console/**` build `site/assets/js/console.js`) so the page auto-approves or shows a different diff (Rook W3-03) | Human review bypassed | Both denied in `_lib/policy.ts` like `site/console/**` (D-32); tests in `tests/console-policy.test.ts`. **Residual (owner decision):** any approved change to other `src/**` or `site/**` script runs on the same origin as the owner's session and can call Approve after the owner's next sign-in; the diff review of those paths is the only control |

---

## 8. MCP and business tools (future path, out of scope now)

The Model Context Protocol uses a client-server architecture:

- an **MCP host** (an AI app such as Claude Code) runs one **MCP client** per connection;
- each client connects to an **MCP server** that provides tools, resources and prompts;
- transports are **stdio** (local processes) and **Streamable HTTP** (HTTP POST with optional SSE for remote servers; OAuth recommended for tokens).

([MCP architecture](https://modelcontextprotocol.io/docs/learn/architecture)). MCP authorization is built on OAuth 2.1, with PKCE required for clients ([MCP authorization spec](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)).

The Claude API also has an MCP connector (`mcp_servers` + `mcp_toolset`, beta header `mcp-client-2025-11-20`) that lets the API call remote MCP servers directly ([MCP connector](https://platform.claude.com/docs/en/agents-and-tools/mcp-connector), supplied as verified). This could later let org-design agents read HR or org-chart systems.

**Decision for this console:** agents get **no live access to business tools**. A frontmatter `mcpServers` entry is displayed but never connected. Adding any MCP server later requires its own design review: read-only scopes, per-tool allow-lists, and human approval for any write. Otherwise prompt injection in tool results could reach real business systems ([LLM06](https://genai.owasp.org/llmrisk/llm062025-excessive-agency/)).

---

## 9. Implementation checklist

- [x] `scripts/build-agents-manifest.mjs`: YAML-only frontmatter parsing (no `gray-matter` defaults), duplicate/invalid-name build failure, output to `netlify/functions/_generated/`
- [ ] `scripts/check-function-imports.mjs` and `scripts/check-crew-pins.mjs` in the Netlify build and CI (D-31, D-33)
- [ ] `_lib/auth.ts`: `getClaims`, reject anonymous, `super_admin` from `profiles`, `amr` ≤ 15 min for Approve, idle 15 min / absolute 8 h, Origin, kill switch (D-40)
- [x] `_lib/policy.ts`: one `validateProposal()` used by both chat and approve, with unit tests for traversal, case, unicode, the D-22 and D-32 deny rules and the frontmatter-unchanged rule; `.claude/skills/design-tokens/SKILL.md` and `.claude/skills/secrets-least-privilege/SKILL.md` stay editable (reference: `knowledge/security-engineer/examples/01-path-guard.mjs`)
- [x] `_lib/console-spend.ts` (as built; doc said `spend.ts`): console ledger, $3/day and $10/month (D-42)
- [x] `console-chat` (streaming, rate-limit rule 2), `console-approve`, `console-proposals`, `console-agents`, `console-reject`
- [ ] `console-jobs` (+ background with attempt claims): not built
- [x] Blobs stores, all `consistency: "strong"`: as built, one store `console` (`proposals/`, `audit/`, `sessions/`) plus `spend` (`console/...` keys), matching the retention sweep
- [ ] Fine-grained PAT (one repo, Contents RW, expiry ≤ 90 days) as `GITHUB_TOKEN`; `ANTHROPIC_API_KEY_CONSOLE` in its own workspace (D-41)
- [ ] `site/_headers` console block with `no-store` and the Supabase origin in `connect-src`. Service worker treats `/api/*` and `/console*` as network-only (D-26)
- [ ] Runbook: rotate PAT/App key and `ANTHROPIC_API_KEY_CONSOLE`, remove a `super_admin` role, set `CONSOLE_ENABLED=false`

---

## Sources

- Claude Code subagents: https://code.claude.com/docs/en/sub-agents
- GitHub contents API: https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents
- GitHub Git trees: https://docs.github.com/en/rest/git/trees#create-a-tree
- GitHub Git commits: https://docs.github.com/en/rest/git/commits#create-a-commit
- GitHub Git refs: https://docs.github.com/en/rest/git/refs#update-a-reference
- GitHub fine-grained PATs: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
- GitHub REST rate limits: https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api
- GitHub App installation tokens: https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app
- GitHub rulesets: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets
- Netlify Functions overview: https://docs.netlify.com/build/functions/overview/
- Netlify Functions configuration and limits: https://docs.netlify.com/build/functions/configuration.md
- Netlify Functions API (streaming): https://docs.netlify.com/build/functions/api/
- Netlify Background Functions: https://docs.netlify.com/build/functions/background-functions.md
- Netlify Functions billing: https://docs.netlify.com/build/functions/usage-and-billing.md
- Netlify Blobs: https://docs.netlify.com/build/data-and-storage/netlify-blobs.md
- Netlify build hooks: https://docs.netlify.com/build/configure-builds/build-hooks.md
- Netlify Deploy Previews: https://docs.netlify.com/deploy/deploy-types/deploy-previews/
- Netlify Secrets Controller: https://docs.netlify.com/build/environment-variables/secrets-controller.md
- Netlify rate limiting: https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting.md
- Netlify password protection: https://docs.netlify.com/manage/security/secure-access-to-sites/password-protection.md
- Anthropic models / tool use / prompt caching / MCP connector (facts supplied as verified): https://platform.claude.com/docs/en/about-claude/models/overview, https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview, https://platform.claude.com/docs/en/build-with-claude/prompt-caching, https://platform.claude.com/docs/en/agents-and-tools/mcp-connector
- MCP architecture: https://modelcontextprotocol.io/docs/learn/architecture
- MCP authorization: https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization
- OWASP Top 10 for LLM Applications 2025: https://genai.owasp.org/llm-top-10/
- OWASP Password Storage Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- OWASP Session Management Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- OWASP CSRF Prevention Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
