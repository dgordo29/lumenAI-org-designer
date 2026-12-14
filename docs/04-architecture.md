# 04 — Architecture

> **Owner decisions in [decisions.md](decisions.md) override this doc** wherever they differ. This doc keeps the research and the options considered.

> **Rewritten 2026-12-12 to match D-31 to D-48.** Enforcing code lives in `netlify/functions/_lib/` (D-31); the wage snapshot is server-only (D-36); run counts live in Supabase `diagnostic_runs` (D-43); step attempts are claimed before each Claude call (D-35); the human wage side uses the median hourly only (no benefits load, no percentiles, D-48); connector prices live in `data/connectors.json` (D-48).

> Status: design, verified 2026-12-11, revised 2026-12-12. Every Netlify fact below links to the page it came from (see [Sources](#7-sources)). The Claude API facts were checked against Anthropic's docs in Nov–Dec 2026. Numbers marked **(derived)** are my own arithmetic from cited inputs.

LumenAI Org Designer is a static PWA on Netlify with a few Netlify Functions (Node/TypeScript). A small-business owner describes their company. Five agents then run in order: **Process Archaeologist → Org Designer → Connector Architect → Approval Officer → Unit Economist**. Each agent is one short Claude call that returns schema-validated JSON. **The model never does cost arithmetic.** It only picks roles, task hours, SOC codes and token/volume assumptions; code does all the multiplying. The tool scopes and qualifies an AI deployment. It never performs one.

---

## 1. Overview

```mermaid
flowchart LR
  subgraph Browser["Browser (PWA, mobile-first)"]
    UI[HTML/CSS + vanilla TS<br/>service worker, manifest]
  end
  subgraph Netlify["Netlify"]
    CDN[(CDN: static assets<br/>+ sample/report.json<br/>no wage snapshot, D-36)]
    FN[Functions (Node, sync, 60 s)<br/>/api/diagnostic/start<br/>/api/diagnostic/step<br/>/api/diagnostic/report]
    SCHED[Scheduled function<br/>daily retention sweep, 30 s]
    BLOBS[(Netlify Blobs<br/>runs / attempts / spend)]
  end
  CLAUDE[Claude API<br/>POST /v1/messages]
  SUPA[(Supabase<br/>Auth + profiles + diagnostic_runs)]

  UI -- GET static --> CDN
  UI -- POST JSON, auth token --> FN
  FN -- read/write runId state --> BLOBS
  UI -- sign in, publishable key --> SUPA
  FN -- getClaims, role, claim_diagnostic_run --> SUPA
  FN -- 1 call per step, json_schema --> CLAUDE
  FN -. bundled import .-> WAGES[data/wages-snapshot.json<br/>data/pricing.json<br/>data/connectors.json]
  SCHED -- delete old runs --> BLOBS
```

Key platform limits that shape the design (from [Functions configuration → Default values](https://docs.netlify.com/build/functions/configuration/)):

| Limit | Value | Configurable? |
|---|---|---|
| Synchronous execution | **60 s** | No |
| Streaming response | **60 s** execution, **20 MB** response ([API ref](https://docs.netlify.com/build/functions/api/)) | No |
| Background execution | **15 min**, client gets an immediate `202` | No |
| Scheduled execution | **30 s** | No |
| Buffered request/response payload | 6 MB (≈4.5 MB for base64 binary) | No |
| Background request/response payload | 256 KB | No |
| Memory | 1024 MB default, 1024–4096 MB via `memory`/`vcpu` | Paid plans only; not on Free (D-13), so we use the default |
| Default region | `cmh` (US East, Ohio) for sites created after 2023-10-04 | Paid plans only; not on Free (D-13), so we use the default |

The old figures (10 s by default, raisable to 26 s) are out of date. The sync limit is now a flat 60 s and cannot be changed.

> **D-49 (2026-12-14):** on the live site the `diagnostic-step` function was ended at **30 s** (log durations 30,000 and 30,356 ms), whatever the docs say. Plan every synchronous function for 30 s: each Claude call has a 24 s timeout, and each step invocation ends by about 27 s.

---

## 2. Repo layout and `netlify.toml`

```
lumenAI-org-designer/
├── site/                          # publish dir (static PWA); console-editable except as noted
│   ├── index.html, sample/, diagnostic/, signin/, crew/  # pages: / /sample /diagnostic /signin /crew
│   ├── sample/report.json         # pre-run sample report (D-15), the only wage figures the browser gets
│   ├── console/                   # Agents page UI — deny-listed (D-32)
│   ├── manifest.webmanifest, sw.js # deny-listed (D-32)
│   └── _headers                   # deny-listed (D-22)
├── src/                           # browser-only TS (render, intake form); no security role
├── netlify/functions/             # thin handlers — all deny-listed (D-12)
│   ├── diagnostic-start.mts       # POST /api/diagnostic/start
│   ├── diagnostic-step.mts        # POST /api/diagnostic/step
│   ├── diagnostic-report.mts      # GET  /api/diagnostic/report?runId=
│   ├── console-*.mts              # /api/console/{agents,chat,proposals,approve,reject} (doc 05)
│   ├── retention-sweep.mts        # scheduled @daily
│   ├── _generated/                # agents and crew manifests, written by the build (text only)
│   └── _lib/                      # ALL enforcing code (D-31)
│       ├── auth.ts                # getClaims, no anonymous users, super_admin, amr ≤ 15 min, Origin
│       ├── runs-ledger.ts         # Supabase claim/finish/refund_diagnostic_run (secret key)
│       ├── spend.ts               # Blobs spend ledgers: diag and console (D-42)
│       ├── attempts.ts            # step attempt claims (D-35)
│       ├── claude.ts              # SDK client, baseURL pinned, model allow-list
│       ├── crew-steps.ts          # model / max_tokens / effort pins per step (D-33)
│       ├── schemas/               # zod schemas, one per step + report + requests
│       ├── economics.ts           # ALL cost math (pure functions, D-39)
│       ├── wages.ts               # SOC × area lookup: metro → Florida statewide → national
│       ├── policy.ts              # console path guard (D-22, D-32)
│       └── github.ts              # atomic commit (doc 05)
├── crew/                          # crew specs (Markdown), read as text at build time
├── data/                          # server-only, not console-editable
│   ├── wages-snapshot.json        # BLS OEWS snapshot (D-19, D-36)
│   ├── pricing.json               # model prices + assumption defaults
│   └── connectors.json            # connector catalog: MCP status + price ranges with sources (D-48)
├── scripts/                       # build and data scripts (deny-listed)
│   ├── fetch-oews.mjs             # wage refresh (D-38)
│   ├── check-function-imports.mjs # D-31
│   ├── check-crew-pins.mjs        # D-33
│   └── build-agents-manifest.mjs  # doc 05
├── tests/                         # unit + script + evals (tests/evals/businesses/*.json); run in GitHub Actions
├── supabase/migrations/           # profiles, diagnostic_runs, RLS (doc 08); applied by a human
├── .claude/agents/, .claude/skills/  # build team (console: body-only edits, D-32)
└── docs/
```

```toml
# netlify.toml
[build]
  command   = "npm run build"      # D-34: tsc --noEmit, manifest generators, import + crew-pin checks, esbuild. No tests.
  publish   = "site"
  ignore    = "bash ./scripts/netlify-ignore.sh"  # D-17: skip deploys for docs/, knowledge/, .claude/, crew/ only commits
[functions]
  directory    = "netlify/functions" # must sit outside publish dir
  node_bundler = "esbuild"
  # no included_files: no function reads from disk; JSON imports and _generated/ manifests are bundled (W3-05)
[functions."retention-sweep"]
  schedule = "@daily"
# Security headers (CSP etc.) live in site/_headers, not here (D-18; doc 03 §5.1).
# CSP connect-src: 'self' https://YOUR-PROJECT-REF.supabase.co wss://YOUR-PROJECT-REF.supabase.co
```

Notes:
- The functions directory must be outside the publish directory so its source is not deployed as a static file ([config → Directory](https://docs.netlify.com/build/functions/configuration/)).
- **Per-function rate limits cannot go in `netlify.toml`.** They must be set in the function's exported `config.rateLimit` ([Rate limiting](https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/)). The Free plan allows 2 code-based rules per project; they go on `/api/diagnostic/start` and `/api/console/chat` (D-13, D-40). Other limits use Blobs counters.
- **D-17 ignore rule.** `scripts/netlify-ignore.sh` builds (exit 1) when `CACHED_COMMIT_REF` is empty or unknown, and otherwise skips (exit 0) only if every changed path is under `docs/`, `knowledge/`, `.claude/` or `crew/`. Trade-off: a change to `crew/*.md` or `.claude/agents/*.md` alone goes live with the next real deploy, because crew specs and the agent manifest are bundled at build time.
- **Environment variables set in `netlify.toml` are not available to functions.** Put `ANTHROPIC_API_KEY`, `ANTHROPIC_API_KEY_CONSOLE`, `GITHUB_TOKEN` and `SUPABASE_SECRET_KEY` (D-41) in the UI, CLI or API, mark them "Contains secret values", production context only. Scoping a variable to *Functions* only is a paid feature, so on the Free plan (D-13) every variable is visible to builds and functions (which is why D-34 keeps tests and console-editable code out of the build); never read secrets in front-end code ([Functions env vars](https://docs.netlify.com/build/functions/environment-variables/), [Env overview](https://docs.netlify.com/build/environment-variables/overview/)).
- The 4 KB total env-var limit applies only to functions in Lambda compatibility mode. Modern `(req, context) => Response` functions do not have it (same page). Values can be up to 5,000 characters ([overview → Limitations](https://docs.netlify.com/build/environment-variables/overview/)).
- Functions use the v2 API: `export default async (req: Request, context: Context) => Response`, plus `export const config: Config = { path, method, rateLimit, memory, region, background, schedule }` ([Functions API](https://docs.netlify.com/build/functions/api/)). `memory` and `region` are not available on the Free plan (D-13).

---

## 3. Diagnostic pipeline: client-orchestrated short calls

### 3.1 Sequence

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as /api/diagnostic/start
  participant P as /api/diagnostic/step
  participant K as Blobs (strong)
  participant SB as Supabase
  participant C as Claude API
  B->>S: POST {description, area, consent} + Bearer token
  S->>S: getClaims, spend breaker ($5/day, $20/month)
  S->>SB: claim_diagnostic_run (3/user, 15/all, one transaction, D-43)
  S->>K: write runs/{runId}/input + meta {ownerId}
  S-->>B: 201 {runId}
  loop step = 1..5
    B->>P: POST {runId, step} + Bearer token
    P->>K: check ownerId, load input + outputs of steps < step (never from client)
    alt step output already stored
      P-->>B: 200 cached output (idempotent)
    else
      P->>K: claim attempt runs/{runId}/step-{n}/attempts (max 3, D-35)
      P->>C: messages.create(json_schema) — steps 1–5
      Note over P: step 5 returns workload ranges only;<br/>economics.ts computes every dollar
      P->>K: write runs/{runId}/step-{n}, add usage to spend/diag ledger
      P-->>B: 200 {step, output}
    end
  end
  B->>B: render org chart, role cards, approvals, cost table
```

How it works:
- `runId` is `${YYYY-MM-DD}_${ulid}`. The date prefix lets the retention sweep delete runs by prefix ([Blobs `list({prefix})`](https://docs.netlify.com/build/data-and-storage/netlify-blobs/)).
- Blob keys: `runs/{date}/{ulid}/input`, `.../step-1` … `.../step-5`, `.../meta` (owner userId, status, token usage).
- Every step checks that `meta.ownerId === claims.sub`, then checks that step `n−1` exists. If not, it returns `409`. The client sends only `{runId, step}` and is never trusted to supply earlier outputs.
- **Attempts (D-35):** before calling Claude the handler claims an attempt on `runs/{runId}/step-{n}/attempts` (`onlyIfNew` for the first, `onlyIfMatch` after). A fourth claim is refused with `409 attempts_exhausted` and no Claude call. Every handler catches all errors and returns a response (a background variant writes `status: failed` instead of throwing), so Netlify's automatic background retries after 1 and 2 minutes never add paid calls.
- Use `getStore({ name: "runs", consistency: "strong" })`. By default Blobs is **eventually consistent**: updates and deletes reach every edge within 60 s. A step that reads what the step before it just wrote needs `strong` reads ([Blobs → Consistency](https://docs.netlify.com/build/data-and-storage/netlify-blobs/)).

### 3.2 Why short calls beat one long call

One function running all five Claude calls would need roughly 5 × (call latency). With `high` effort and adaptive thinking on the Sonnet steps (D-08, D-20), that is well past the **non-configurable 60 s** limit. One call per step gives each step its own 60 s budget. It also lets the UI show progress ("Designing org chart… 2/5"), and a failed step can be retried on its own without redoing the earlier ones.

| Option | Time budget | Pros | Cons | Verdict |
|---|---|---|---|---|
| **Client-orchestrated sync steps** (chosen) | 60 s per step | Simple, idempotent per step, progress UI, retry one step | 5 round trips; each step must finish in under 60 s | **Default** |
| Single streaming function | 60 s total, 20 MB ([API ref](https://docs.netlify.com/build/functions/api/)) | Live tokens | Streaming does **not** extend the 60 s; all 5 steps can't fit | No |
| Background function + polling Blobs | 15 min, `202` immediately, retried after 1 min then 2 min on error ([Background](https://docs.netlify.com/build/functions/background-functions/)) | Plenty of time for slow, high-effort steps | Needs polling (`GET /report`); automatic retries must not repeat Claude calls (attempt claims, D-35); no response body; 256 KB payload | **Fallback (D-09).** Use for any step with measured p95 over 30 s, or any run over 45 s |
| Edge Functions | 50 ms CPU per request, 40 s response-header timeout, 512 MB ([Edge limits](https://docs.netlify.com/build/edge-functions/limits/)) | Close to users | Deno runtime, header timeout lower than the 60 s functions get | No |
| Async Workloads (multi-step) | see [docs](https://docs.netlify.com/build/async-workloads/overview/) | Durable steps | More platform surface than v1 needs | Revisit later |

**Latency is the main risk. Measure it in week 1.** The crew runs on `claude-sonnet-5-5` (steps 1, 2, 4) and `claude-haiku-5-5` (steps 3, 5) (D-08). Every step uses effort `high` through `output_config.effort` (D-20); Sonnet steps also use adaptive thinking and end their system prompt with "Think the problem through before you answer." Before launch, run an effort sweep per step on the sample businesses, one variable at a time, and record p50/p95 and cost per step. Target p95 ≤ 30 s (≤ 15 s for Haiku) under the 45 s SDK timeout (D-09). **Superseded by D-49:** thinking is off on every step, the per-call timeout is 24 s, targets are 10–20 s per call, and step 1 is two calls in two invocations (task list, then assessment). If a step can't hold that, keep the same `runStep()` core and flip `diagnostic-step` to `config.background = true`. The client then polls `GET /api/diagnostic/report?runId=` every 2–3 s until `step-n` appears.

### 3.3 Step handler sketch

```ts
// netlify/functions/diagnostic-step.mts — thin handler; everything it imports is in _lib (D-31)
import type { Config, Context } from "@netlify/functions";
import { requireUser, json } from "./_lib/auth.ts";
import { runs } from "./_lib/store.ts";
import { claimAttempt } from "./_lib/attempts.ts";
import { assertDiagSpendOk, recordDiagSpend } from "./_lib/spend.ts";
import { runStep } from "./_lib/crew-runner.ts";
import { StepRequest } from "./_lib/schemas/requests.ts";

export default async (req: Request, ctx: Context) => {
  try {
    const user = await requireUser(req);                         // 401: no token, anonymous, invalid
    const { runId, step } = StepRequest.parse(await req.json());  // zod
    const meta = await runs.getMeta(runId);
    if (!meta || meta.ownerId !== user.userId) return json(404, "not_found");
    const cached = await runs.getStep(runId, step);
    if (cached) return Response.json({ step, output: cached, cached: true });  // idempotent
    for (let s = 1; s < step; s++) if (!(await runs.getStep(runId, s)))
      return json(409, "prior_step_missing");
    if (!(await claimAttempt(runId, step, 3))) return json(409, "attempts_exhausted"); // D-35, before any Claude call
    await assertDiagSpendOk();                                    // $5/day, $20/month (D-42)
    const result = await runStep(step, await runs.loadContext(runId)); // ≤ 24 s (SDK timeout, D-49)
    ctx.waitUntil(recordDiagSpend(result.usage, result.model));  // every attempt counts (D-27)
    await runs.putStep(runId, step, result.output, result.usage);  // set(..., {onlyIfNew:true})
    return Response.json({ step, output: result.output });
  } catch (e) {
    return errorResponse(e);                                      // never throw; never echo upstream bodies
  }
};
export const config: Config = {
  path: "/api/diagnostic/step", method: "POST",
  // No rateLimit here: the Free plan's 2 rules go on /api/diagnostic/start and /api/console/chat (D-13, D-40).
};
```

`putStep` uses `onlyIfNew: true`. If a client double-click or a background retry produces two writes, the first one wins, and the second handler re-reads and returns the stored value ([Blobs `set` options](https://docs.netlify.com/build/data-and-storage/netlify-blobs/)).

### 3.4 Claude call (shared by steps 1–5)

```ts
// netlify/functions/_lib/claude.ts (D-31)
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import pricing from "../../../data/pricing.json" with { type: "json" };
// D-42: never follow ANTHROPIC_BASE_URL (AI Gateway billing, or a key sent to another host).
if (process.env.ANTHROPIC_BASE_URL) throw new Error("ANTHROPIC_BASE_URL must not be set");
// D-21: no SDK retries, so one attempt can never run past its timeout (24 s, D-49). Our step runner retries.
export const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, baseURL: "https://api.anthropic.com",
                                      timeout: 24_000, maxRetries: 0 }); // TS timeout is ms (D-49)

// D-23: zod 4's native z.toJSONSchema, minus every bound keyword the API rejects.
// Bounds stay in the zod schema and are checked after parsing.
const BOUNDS = ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf",
                "minLength", "maxLength", "maxItems"];
export function toWireSchema(s: unknown): unknown {
  if (Array.isArray(s)) return s.map(toWireSchema);
  if (!s || typeof s !== "object") return s;
  return Object.fromEntries(Object.entries(s)
    .filter(([k, v]) => !BOUNDS.includes(k) && k !== "$schema" && !(k === "minItems" && (v as number) > 1))
    .map(([k, v]) => [k, toWireSchema(v)]));
}

export async function callAgent<T>(schema: z.ZodType<T>, system: string, user: string,
                                   model: string, maxTokens: number) {
  if (!(model in pricing.models)) throw new Error(`model not in pricing.json: ${model}`); // D-33
  const sonnet = model.startsWith("claude-sonnet");
  const res = await client.messages.create({
    model, max_tokens: maxTokens,                                     // D-08 table: 8,000 / 4,000
    ...(sonnet && { thinking: { type: "adaptive" } }),                // Sonnet steps only (D-20)
    output_config: { effort: "high",                                  // D-20, every step
      format: { type: "json_schema", schema: toWireSchema(z.toJSONSchema(schema, { io: "output" })) } },
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: user }],
  });
  if (res.stop_reason === "refusal") throw new RefusalError(res.stop_details?.category ?? null); // never retried
  if (res.stop_reason === "max_tokens") throw new IncompleteOutputError();                       // retryable
  const text = res.content.find((b) => b.type === "text")?.text ?? "";
  const parsed = schema.safeParse(JSON.parse(text));                 // bounds enforced here (D-23)
  if (!parsed.success) throw new ValidationError(parsed.error);      // retryable
  return { output: parsed.data, usage: res.usage, model: res.model };
}
```

- Forced `tool_choice` (`any`/`tool`) returns a **400** on `claude-opus-5-5` and `claude-sonnet-5-5` (Haiku 5.5 accepts it, but we never use it). Use structured outputs through `output_config.format` instead. Do not use prefill (also a 400). Do not send `thinking: {type: "disabled"}` (also a 400).
- `maxRetries: 0` (D-21). SDK retries multiply wall time (timeout × (retries+1)) and could blow the 60 s budget. Our step runner retries instead: each attempt is its own `/api/diagnostic/step` call, recorded in the run's Blobs state, **up to 2 retries per step** (3 attempts), on timeout, network error, HTTP 429/500/529, `stop_reason: "max_tokens"` and output that fails validation. Never on a `refusal`. Safe because steps are idempotent.
- Re-run zod validation even though structured outputs guarantee the shape. The wire schema carries no min/max keywords (D-23), so zod is where bounds such as `hoursPerMonth ≤ 744`, string lengths and array sizes are enforced, along with patterns like the SOC code format `^\d{2}-\d{4}$`. Don't use the `zod-to-json-schema` package; zod 4 has `z.toJSONSchema`.

### 3.5 Agent I/O schemas (zod, concise)

The wire schemas and limits in `crew/*.md` are the source of truth (for example step 2 allows at most 12 roles, step 4 at most 20 gates). The sketch below shows the shape and style only; `netlify/functions/_lib/schemas/` mirrors the crew specs, and a test keeps them in lockstep. `model`, `max_tokens` and `effort` per step come from `_lib/crew-steps.ts`, never from the crew file (D-33).

```ts
// netlify/functions/_lib/schemas/ (D-31) — illustrative
const Soc = z.string().regex(/^\d{2}-\d{4}$/);
const Id  = z.string().regex(/^[a-z0-9-]{2,40}$/);

// Input to /start (validated, length-capped — see doc 06)
export const DiagnosticInput = z.object({
  description: z.string().min(80).max(6000),   // owner-written dollar amounts are allowed here (D-45)
  metroAreaCode: z.enum(["0033100", "0045300", "0036740", "0027260", "0035840",
                         "0015980", "0029460", "0019660", "0037340", "0038940"]).nullable(),
  headcount: z.number().int().min(1).max(500).optional(),
});

// 1. Process Archaeologist
export const Step1 = z.object({
  processes: z.array(z.object({
    id: Id, name: z.string().max(80), trigger: z.string().max(160),
    tasks: z.array(z.object({
      id: Id, name: z.string().max(100),
      frequencyPerMonth: z.number().min(0).max(10000),
      minutesPerOccurrence: z.number().min(1).max(480),
      inputs: z.array(z.string()).max(6), outputs: z.array(z.string()).max(6),
      judgmentLevel: z.enum(["rote", "rules", "judgment", "relationship"]),
    })).min(1).max(15),
  })).min(1).max(12),
  assumptions: z.array(z.string().max(200)).max(10),   // what the model inferred
});

// 2. Org Designer
export const Step2 = z.object({
  roles: z.array(z.object({
    id: Id, title: z.string().max(60), staffedBy: z.enum(["agent", "human", "hybrid"]),
    socCode: Soc,                       // closest OEWS occupation for the human comparison
    reportsTo: Id.nullable(), taskIds: z.array(Id).min(1),
    rationale: z.string().max(300),
  })).min(1).max(20),
});

// 3. Connector Architect
export const Step3 = z.object({
  roleTools: z.array(z.object({
    roleId: Id,
    connectors: z.array(z.object({
      system: z.string().max(60),       // e.g. "QuickBooks Online"
      access: z.enum(["read", "write", "read-write"]),
      mcpServer: z.object({ available: z.boolean(), name: z.string().nullable(), url: z.string().url().nullable() }),
      catalogId: z.string().nullable(), // key into data/connectors.json (MCP status + price range), else null
      notes: z.string().max(200),
    })).max(10),
  })),
});

// 4. Approval Officer
export const Step4 = z.object({
  checkpoints: z.array(z.object({
    id: Id, roleId: Id, taskId: Id.nullable(),
    trigger: z.string().max(160),       // e.g. "refund > $200"
    approverRoleId: Id, risk: z.enum(["low", "medium", "high"]),
    reviewMinutesPerEvent: z.number().min(0).max(120),
    eventsPerMonth: z.number().min(0).max(5000),
  })),
});

// 5. Unit Economist: the model supplies ASSUMPTIONS ONLY
export const Step5Assumptions = z.object({
  perRole: z.array(z.object({
    roleId: Id,
    agentTasksPerMonth: z.object({ low: z.number().min(0), high: z.number().min(0) }),
    inputTokensPerTask:  z.object({ low: z.number().int().min(0).max(200000), high: z.number().int().min(0).max(200000) }),
    outputTokensPerTask: z.object({ low: z.number().int().min(0).max(64000),  high: z.number().int().min(0).max(64000) }),
    modelTier: z.enum(["sonnet", "haiku"]),   // D-08: crew runs on Sonnet 5.5 / Haiku 5.5
    humanComparison: z.enum(["task-hours", "full-role"]),
  })),
  caveats: z.array(z.string().max(200)).max(8),
});
```

Final report (assembled by code, rendered by the front end):

```ts
export type Report = {
  runId: string; createdAt: string; area: string;
  pricingVersion: string; wageSnapshot: { source: "BLS OEWS"; reference: string /* e.g. "May 2025" */;
                                          fallbackLevel: "metro" | "florida-statewide" | "national" };
  orgChart: { nodes: { id: string; label: string; kind: "agent" | "human" | "hybrid" }[];
              edges: { from: string; to: string }[] };            // from Step2.reportsTo
  roleCards: { roleId: string; title: string; staffedBy: string; tasks: string[];
               connectors: Step3["roleTools"][number]["connectors"]; approvals: string[] }[];
  approvals: Step4["checkpoints"];
  costComparison: { roleId: string; soc: string;
    agentMonthly: { low: number; high: number }; humanMonthly: { low: number; high: number };
    assumptions: string[] }[];                                     // computed in code (§4)
  disclaimers: string[];
};
```

---

## 4. Unit economics, computed in code

### 4.1 Formulas (all in `netlify/functions/_lib/economics.ts`, pure functions, USD; D-31, D-39)

For each role *r*, compute every quantity at the **low**, **expected** and **high** end of the crew's workload ranges (step 5). The wage itself is a single figure: the OEWS **median hourly** (D-03). There is no benefits load and no percentile range (D-48).

```
modelCost_r  = tasks_r × ( inTok_r × P_in[m] + outTok_r × P_out[m] ) / 1e6
                 # outTok includes thinking tokens (billed as output)
platform_r   = Σ connector price ranges from data/connectors.json allocated to r
review_r     = (reviewMinutes_r / 60 + oversightHours_r) × medianHourly(approverSOC, area)
agentMonthly_r = modelCost_r + platform_r + review_r

humanTaskMonthly_r = Σ_tasks(r) occurrences × minutes/60 × medianHourly(soc_r, area)   # derived
humanFullTime_r    = medianHourly(soc_r, area) × 173.33                                # D-04, derived
annual             = medianHourly × 2,080                                              # D-04, derived
```

- `medianHourly()` reads `data/wages-snapshot.json` (server-only, D-36). If the metro cell is unpublished it falls back to Florida statewide, then national, and returns the fallback level so the UI can say so. A cell filled from the annual series (D-37) carries `derivedFields: ["medianHourly", ...]`.
- Golden values (D-39): 24.18 × 173.33 = 4,191.1194 → **$4,191.12**; 24.18 × 2,080 = **$50,294.40**; 50,300 ÷ 2,080 → **$24.18**. Keep cents internally; round only for display.
- Output is always `{low, expected, high}` plus an `assumptions[]` list. UI copy says "estimated range under these assumptions". It never says "savings" or "you will save" (D-16).

### 4.2 `data/pricing.json` and `data/connectors.json` (versioned, reviewed by PR; not console-editable)

```json
{
  "version": "2026-12-11",
  "models": {
    "claude-opus-5-5":   { "inPerM": 4.00, "outPerM": 20.00, "cacheReadPerM": 0.20 },
    "claude-sonnet-5-5": { "inPerM": 2.00, "outPerM": 10.00, "cacheReadPerM": 0.10 },
    "claude-haiku-5-5":  { "inPerM": 0.10, "outPerM": 0.50, "note": "≤100K-token prompts" }
  },
  "assumptions": { "defaultReviewMinutes": { "low": 1, "high": 5 } }
}
```

`pricing.json.models` is also the **model allow-list**: the Claude client refuses any other model ID (D-33). Connector subscription prices live with each connector in `data/connectors.json` (`{ id, name, category, typicalScopes, mcp: {status, source}, monthlyCostRange: {low, high, source, checked} }`), so the crew step-3 code attaches MCP status and price from one record (D-48). Any price without a cited source stays `null` and shows as "not included". The same files feed the spend ledger, so diagnostic-cost accounting and customer-facing estimates can't drift apart.

### 4.3 Worked example (derived)

Take a "Bookkeeping assistant" agent on Sonnet: 400–800 tasks/month, 3K–6K input and 1K–2.5K output tokens per task.
- Model cost low: 400 × (3,000×2 + 1,000×10)/1e6 = 400 × 0.016 = **$6.40**
- Model cost high: 800 × (6,000×2 + 2,500×10)/1e6 = 800 × 0.037 = **$29.60**
- Review: 40–80 events × 3 min at a $25.00/h approver wage (example value) = **$50–$100**

The human side uses the OEWS median for the SOC (e.g. 43-3031) in the chosen metro. Review time often outweighs token cost, which is why it is modelled explicitly.

### 4.4 Tests (`tests/economics.test.mjs`, `node --test` in GitHub Actions, D-34, D-39)

- Golden cases with hand-computed expected values, like the example above, to the cent.
- Properties: `low ≤ high` everywhere; zero tasks gives zero model cost; doubling price doubles model cost; full-role ignores task hours.
- Wage fallback: a missing metro SOC uses Florida statewide, then national, and emits the fallback level.
- The tests target `netlify/functions/_lib/economics.ts` and skip until it exists; the same golden values run today against `knowledge/bls-data-engineer/examples/04-economics-reference.mjs`.
- Schema guard: assumptions outside the zod bounds are rejected before any math runs.
- Snapshot test of `site/sample/report.json` regenerated from fixture step outputs. This proves the static demo matches the live code path.

---

## 5. Errors, retries, idempotency, timeouts, logging

| Concern | Rule |
|---|---|
| Time budget | Function limit 30 s as observed live (D-49; docs say 60 s). SDK `timeout: 24_000`, shortened so the invocation ends by 27 s, `maxRetries: 0` (D-21). Blob I/O plus validation fit in the remaining time. |
| Idempotency | Step output written with `onlyIfNew`. A repeated `POST step` returns the stored output. The run is charged once, in `/start`, through `claim_diagnostic_run`, and refunded for the user with `refund_diagnostic_run` if it fails from our error (D-27, D-43, doc 06). Attempts are claimed before each Claude call (D-35). |
| Step retry (D-21, D-27) | The step runner allows **up to 2 retries per step** (3 attempts), each a separate `/api/diagnostic/step` call, with backoff 2 s, 5 s. Retryable: timeout, network error, HTTP 429/500/529, `max_tokens`, validation failure. Not retryable: `refusal`, 400. Retries are free for the user but every call counts toward the daily and monthly spend caps. After the last attempt, show a "Resume" button. A `runId` can be resumed for 24 h. |
| Anthropic errors | 429/529/overloaded → return `503 {retryAfter}` so the runner retries. 400 → log and return `500 schema_bug` (no retry). Catch typed SDK errors (`Anthropic.RateLimitError`, `APIConnectionError`, …), never string-match. |
| Refusal | Check `stop_reason === "refusal"` before reading output. Store `{status:"refused", category}` and return `422` with neutral copy ("we couldn't analyse this description; try rephrasing"). |
| Model fallback | Sonnet steps may use the server-side fallbacks beta (`client.beta.messages…`, `betas:["server-side-fallback-2026-07-01"]`, `fallbacks:"default"`), which re-runs a refused request in the same call. Haiku 5.5 has no server-side refusal fallback: on a refusal the step returns a clear error and the run can be resumed. (The earlier "retry at `effort:"low"`" option is dropped: D-20 keeps every step at `high`.) Record `res.model` in `meta`. Netlify AI Gateway does **not** pass request headers through, so betas such as fallbacks are unavailable over it ([AI Gateway → Limitations](https://docs.netlify.com/build/ai-gateway/overview/)). |
| Truncation | `stop_reason === "max_tokens"` or output that fails validation counts as a retryable failure, within the 2-retry limit, at the same effort (D-21). |
| Logging | `console.log(JSON.stringify({runId, step, ms, model, usage, stop_reason, status}))` only. **Never log the description, model output, email or IP.** Use `context.requestId` for correlation. Netlify function logs are viewable per deploy ([Function logs](https://docs.netlify.com/build/functions/logs/)). |
| Post-response work | `context.waitUntil()` handles spend-ledger updates and analytics after the response is sent. It still counts toward the 60 s and toward billed duration ([API ref → waitUntil](https://docs.netlify.com/build/functions/api/)). |

**AI Gateway option (not used; D-42 pins `baseURL` and refuses `ANTHROPIC_BASE_URL`).** On credit-based plans Netlify auto-injects `ANTHROPIC_API_KEY`/`ANTHROPIC_BASE_URL`, so `new Anthropic()` works with no key, and it bills usage at **180 credits per $1** of model spend. Limits: 200K-token input cap, only the 5-minute cache TTL, no header pass-through, and per-team per-minute credit limits ([AI Gateway](https://docs.netlify.com/build/ai-gateway/overview/), [Functions env vars](https://docs.netlify.com/build/functions/environment-variables/)). At Pro add-on pricing ($10 per 1,500 credits, [pricing](https://www.netlify.com/pricing/)), 180 credits cost $1.20, about a 20% premium over direct API pricing **(derived)**. **Recommendation:** use a direct Anthropic key, set in the Netlify UI and marked secret (env-var scopes are not available on Free, D-13), so fallbacks and Console spend limits work and the Gateway never bills model use in credits. Keep the Gateway as a zero-config option for prototypes.

---

## 6. Front-end rendering

**Recommendation: no framework.** Use vanilla TypeScript bundled by Vite (or esbuild), small render functions, and `lit-html` only if templating starts to hurt. Five screens and one report do not justify React/Vue. Fewer bytes also helps mobile PWA performance.

- **Org chart.** Render semantic nested `<ul role="tree">` / `<li role="treeitem" aria-expanded>`, built from `orgChart.nodes/edges`, styled with CSS (connector lines via `::before/::after`). On narrow screens it shows as an indented, collapsible list. On ≥768 px, a CSS grid "top-down" layout. It is the same DOM either way, so screen readers get one consistent structure. Each node carries a text badge (Agent / Human / Hybrid), never color alone. Add `d3-hierarchy` for computed SVG layout only if the CSS tree fails for wide charts (> ~12 roles). It is a small layout-only module. `elkjs` is a full graph-layout engine and is overkill here.
- **Role cards.** Opaque surfaces, never Liquid Glass (D-24); glass is for navigation, toolbars, tab bars and sheets only. `<article>` per role: tasks, connectors (with an "MCP server available" chip), approval checkpoints. Use `<details>` for long lists.
- **Cost table.** A real `<table>` with `<caption>`, `scope="col"` headers and right-aligned numbers formatted with `Intl.NumberFormat("en-US",{style:"currency",currency:"USD"})`. Each cell shows "low – high". An "Assumptions" disclosure lists every input. If a bar visualization is added later, it is a supplement and the table remains the source of truth.
- **PWA.** `manifest.webmanifest` plus a service worker that precaches the shell, the offline page and `sample/report.json`. The wage snapshot and `pricing.json` are server-only and never precached (D-36). `/api/*` calls are network-only, never cached; offline they get `503 {"error":{"code":"offline",...}}` and the app offers the sample report (D-26, D-44).
- **States.** Progress stepper (1/5 … 5/5), resumable runs (store `runId` in `sessionStorage`), and explicit error/refusal copy.

---

## 7. Build-time checks (D-31, D-33, D-34)

| Script | Runs in | Fails when |
|---|---|---|
| `scripts/check-function-imports.mjs` | Netlify build (after esbuild) and CI | any function bundle's esbuild metafile lists an input that is code (`.js .mjs .cjs .ts .mts .cts`, or `.json` imported as a module) under `site/`, `src/`, `docs/`, `.claude/` or `crew/` |
| `scripts/check-crew-pins.mjs` | Netlify build and CI | a `crew/*.md` frontmatter `model`, `max_tokens` or `effort` differs from `_lib/crew-steps.ts`, or a pinned model is missing from `data/pricing.json` |
| `scripts/check-agent-frontmatter.py` | CI | broken agent/skill frontmatter or `model: fable` (D-25) |
| `tsc --noEmit` | Netlify build | type errors (no code is executed) |

**`check-function-imports.mjs` spec.** Input: the esbuild metafile for each function entry (`metafile: true`; with Netlify's bundler, build the functions once more with esbuild in the check script using the same entry points). For each output, walk `inputs` and normalize paths relative to the repo root. Allowed roots: `netlify/functions/`, `data/`, `node_modules/`. Any other root is reported with the importing chain (`metafile.inputs[path].imports`) and exits 1. Crew specs and agent bodies reach functions only through `netlify/functions/_generated/*.json`, written by the manifest scripts as **text** with settings taken from `_lib` (D-33). Tests (fixtures of small metafiles): an import of `src/lib/economics.ts` fails; `site/js/app.js` fails; `crew/01-process-archaeologist.md` imported as a module fails; `data/pricing.json` passes; `node_modules/zod` passes. Owner: software-architect; reviewer: security-engineer.

---

## 8. Sources

Netlify (fetched 2026-12-11):
- Functions configuration and default values (60 s sync, 30 s scheduled, 15 min background, 6 MB / 20 MB / 256 KB payloads, memory, region, directory): https://docs.netlify.com/build/functions/configuration/
- Functions API (v2 signature, `Config` incl. `rateLimit`, streaming 60 s / 20 MB, `context.waitUntil`, `context.ip`): https://docs.netlify.com/build/functions/api/
- Functions overview: https://docs.netlify.com/build/functions/overview/
- Background functions (15 min, 202, `config.background` or `-background` suffix, retries at 1 min and 2 min, plans): https://docs.netlify.com/build/functions/background-functions/
- Scheduled functions (cron in config or `netlify.toml`, UTC, 30 s, published deploys only): https://docs.netlify.com/build/functions/scheduled-functions/
- Netlify Blobs (consistency, `onlyIfNew`/`onlyIfMatch`, `setJSON`, `get(type:"json")`, limits, regions): https://docs.netlify.com/build/data-and-storage/netlify-blobs/
- Environment variables overview (scopes, secret values, limits): https://docs.netlify.com/build/environment-variables/overview/
- Environment variables and functions (`netlify.toml` vars not available to functions, 4 KB only in Lambda compat mode, AI Gateway vars): https://docs.netlify.com/build/functions/environment-variables/
- Edge Functions limits: https://docs.netlify.com/build/edge-functions/limits/
- Async Workloads: https://docs.netlify.com/build/async-workloads/overview/
- Rate limiting: https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/
- AI Gateway: https://docs.netlify.com/build/ai-gateway/overview/
- File-based configuration: https://docs.netlify.com/build/configure-builds/file-based-configuration/
- Function logs: https://docs.netlify.com/build/functions/logs/
- Pricing (credits: compute 10 credits/GB-hour, AI inference 180 credits per $1, Pro $20/mo): https://www.netlify.com/pricing/

Anthropic (checked Nov–Dec 2026):
- Pricing ($4/$20 Opus 5.5, $2/$10 Sonnet 5.5, $0.10/$0.50 Haiku 5.5): https://platform.claude.com/docs/en/about-claude/pricing
- Structured outputs (`output_config.format`, `messages.parse`, `zodOutputFormat`): https://platform.claude.com/docs/en/build-with-claude/structured-outputs
- Prompt caching (1.25× 5-min write; Opus 5.5 cache read $0.20/M): https://platform.claude.com/docs/en/build-with-claude/prompt-caching
- Refusals and fallback: https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback
- TypeScript SDK: https://github.com/anthropics/anthropic-sdk-typescript

---

## 9. Contracts and build skeleton (final, 2026-12-12)

> Owner: software-architect (Theo). This section is the integration contract for the wave-1 build. Where §3.5 sketches differ, this section and the code win. Decisions D-01 to D-48 still win over both.

### 9.1 Where each contract lives

| Contract | File | Notes |
|---|---|---|
| Shared blocks: `ApiError`, IDs (`RunId`, `P#/T#/R#/G#/A#`), `Soc`, `MetroAreaCode` (10 metros + `1200000`), `BlsSeriesId`, `StepNumber`, `CREW` (public names), `Range3` | `netlify/functions/_lib/schemas/common.ts` | `RunId` = `YYYY-MM-DD_<ULID>` (Eastern date first, for the retention sweep) |
| Run state: `RunMeta`, `StepProgress`, `DiagnosticInputRecord`, `StepAttempts`, `initialProgress()`, `runKeys()` | `_lib/schemas/run.ts` | Blobs keys `{date}/{runId}/meta|input|step-n|report`; attempts store same date prefix (D-35) |
| `Report` (live and sample, D-15) incl. `WageFigure`, `RoleEconomics`, `ReportEconomics`, `ninetyDayPlan`, `scopeSummary`, `sources` | `_lib/schemas/report.ts` | `superRefine` checks every cross-reference, one org-chart root, economics exactly for agent/hybrid roles, no agent approvers, sample = hypothetical with `runId: null` |
| API: `ConfigResponse`, `MeResponse`, `DiagnosticStart*`, `DiagnosticStep*`, `DiagnosticReport*` | `_lib/schemas/api.ts` | Requests are strict objects; `description` 80–6,000 chars after stripping control characters, dollar amounts allowed (D-45, D-48) |
| Barrel | `_lib/contracts.ts` | Server imports schemas; browser code may only `import type` from it |
| Crew step outputs (steps 1–5) | `_lib/crew/schemas.ts` (diagnostic-crew-engineer) | Wire schemas have no bounds (D-23) |
| Console wire formats (agents, chat SSE events, proposals, approve/reject) | `_lib/console-*.ts`, `_lib/proposals.ts` (agent-console-engineer) | Implemented first; a duplicate draft in `schemas/` was withdrawn to keep one source of truth |
| Economics output | `_lib/economics.ts` (bls-data-engineer) | `RoleEconomics` in `report.ts` mirrors it; `tests/unit/contracts.test.ts` fails at compile time if they drift |

Every error body is `{"error":{"code","message"}}`, optionally with `retryable`, `retryAfterSeconds`, `resetsAt` and `reason`. Money in the Report is USD with cents (`economics.ts` rounds); agent costs carry `label: "Estimate"` and `assumptions` (D-16); wages carry `derived: true`, series ID, data year and source, and a `pending`/`suppressed` wage has no figures at all ("wage pending").

### 9.2 Diagnostic API (implemented, wave 2)

Handlers: `netlify/functions/diagnostic-{start,step,report}.mts`, one line each over `_lib/diagnostic/service.ts` (`handleStart`, `handleStep`, `handleReport`, all deps injected). `_lib/diagnostic/deps.ts` is the only production wiring (Blobs, Supabase ledger, Anthropic client, bundled `data/*.json` and `_generated/crew-prompts.json`). No handler throws: every path returns a Response (D-35).

| Route | Request | Success | Errors (`error.code`) |
|---|---|---|---|
| `POST /api/diagnostic/start` (rate limit 5 per 180 s per IP, D-13) | `{industry 2–80, headcount 1–500, metroAreaCode (code, `""` or null), description 80–6,000 after NFC + control-strip, consent: true}` | `201 {runId, progress[5], quota{usedToday, dailyLimit, resetsAt}}` | 400 `invalid_body`, 401 `unauthenticated`, 403 `bad_origin`, 405, 413 `payload_too_large`, 415, 429 `quota_exceeded` / `spend_cap_reached` (both with `reason` and `resetsAt`), 503 `bad_config` (cap env unparseable), `ledger_unavailable` (ledger refused, unreachable or misconfigured), `upstream_unavailable` (Blobs write failed; the claim is refunded) |
| `POST /api/diagnostic/step` | `{runId, step}` | `200 {runId, step, status: done\|stopped, cached, progress[5], reportReady, counts}` | 401, 403 `bad_origin` / `forbidden` (not your run), 404 `not_found`, 409 `prior_step_missing` / `attempts_exhausted` / `run_ended`, 422 `refused` / `input_stopped`, 429 `spend_cap_reached` (+`reason`, `resetsAt`; the run ends and is refunded), 500 `internal`, 502 `step_failed` (third failure from our side; run refunded), 503 `upstream_unavailable` (`retryable: true`, `retryAfterSeconds`; call the same step again) / `bad_config` |
| `GET /api/diagnostic/report?id=` | query `id` = runId | `200 {runId, status, progress[5], report: Report\|null}` | 400, 401, 403 `forbidden`, 404 |

`error.reason` (`LimitReason` in `schemas/common.ts`) is the field clients match on, never the message: `user_daily` and `global_daily` (with `quota_exceeded`), `spend_daily` and `spend_monthly` (with `spend_cap_reached`). `resetsAt` is the next midnight America/New_York, or the first of next month for `spend_monthly`.

Order of checks. `/start`: method → Origin → body (≤ 16 KB, zod) → sign-in → spend caps (read only; fail closed on bad env) → `claim_diagnostic_run` (the only place a run is counted, D-27, D-43) → write `input` and `meta` with `onlyIfNew` (refund on failure). `/step`: method → Origin → body → sign-in → `meta` + ownership (`ownerId` = JWT `sub`) → stored step? return it `cached: true` with no Claude call → run still `running`? → earlier steps stored? → spend caps → **claim the attempt by CAS on `attempts/{date}/{runId}/step-n` (≤ 3, D-35)** → reserve the step's worst case in `spend` → one Claude call (`crew/runner.ts runStep`) → settle actual cost from `usage` (a timeout keeps the whole reservation) → store the step (`onlyIfNew`) → update `meta`. After step 5: `buildEconomicsInputs` → `_lib/diagnostic/report-economics.ts` (wraps `economics.ts`) → `assembleReport` → store `report` → `finish_diagnostic_run('succeeded')`.

Failure handling (D-27). Retryable error with attempts left: 503 `upstream_unavailable`, step stays `running`. Third failure from our side: run `failed`, `refund_diagnostic_run`, `refunded: true`, 502 `step_failed`. Spend cap reached mid-run, at the pre-check or at the reservation: our capacity limit, not the user's input, so it takes the same path. The run becomes `failed` and is refunded, the step's `errorCode` is `spend_cap_reached:spend_daily` or `spend_cap_reached:spend_monthly`, the response is 429 `spend_cap_reached` with `reason` and `resetsAt`, and later calls get 409 `run_ended` (D-27 clarification, orchestrator call 2026-12-12, owner to confirm). A cap hit at `/start` makes no claim, so there is nothing to refund. Refusal (never retried) or input-caused stop (`prompt_leak`, `input_invalid`, or the step's own `stopRun`): run `stopped`, `finish_diagnostic_run('failed')`, not refunded. Every Claude call is added to spend, retries and failures included.

Spend ledger (Blobs `spend`, D-42): `diag/YYYY-MM-DD` and `diag/month-YYYY-MM` (Eastern), `{schemaVersion:"diag-spend/1", spentUsd, reservedUsd, calls, updatedAt}`; the console keeps its own `console/…` keys. Caps: `DIAG_DAILY_SPEND_CAP_USD` (default 5), `DIAG_MONTHLY_SPEND_CAP_USD` (default 20); any value that isn't a positive number refuses every run. A reservation is the pin's `max_tokens` of output plus 40,000 input tokens at the cache-write price (`pricing.json` `cacheWrite5mPerM`, else 1.25× input), so a single call can never cross a cap. A failure with usage books the usage; a failure before any call books $0; a timeout, network error or unexpected exception keeps the whole reservation (Rook W3-10); a known API error status books $0.

`report` stays `null` until step 5 is done, so the same endpoint is the poll target if a step moves to a background function (D-09). The live view (`/run/?id=`) renders `progress[]` (crew display names Margo…Penny, a short `handoff` line and `counts` per finished step, never money).

Report contract changes in wave 2: `gates` max 40 (code adds hard gates on top of up to 20 model gates); `economics.wageSnapshot.generatedAt` accepts an ISO date-time or a plain `YYYY-MM-DD` (the snapshot's format); `ninetyDayPlan` is exactly Wren's windows in order (`docs/design/flows-and-copy.md` §9.3): `days-1-14`, `days-15-42`, `days-43-70`, `days-71-90`, plus optional `after-day-90` (the old 30-day keys are removed). `DiagnosticInputRecord.metroAreaCode` may be null (D-46; step 1 infers the place), and `industry` is required.

Scope-summary totals (orchestrator decision, 2026-12-12). Mixing priced and unpriced review time in one headline made the total jump whenever one approver's wage was published, so the headline now counts the same thing for every role:

| Field | Shape | Meaning |
|---|---|---|
| `scopeSummary.agentMonthlyEstimateTotal` | `{label: "Estimate", basis: "model_usage", low, expected, high}` (USD, ordered) or null | Σ over agent/hybrid roles of `economics.roles[].agentMonthlyEstimate.breakdown.model` + `.breakdown.platform` (0 when null). Never review time. The UI shows it as "Model usage only". Null exactly when there are no agent/hybrid roles. When `basis` is present, the schema checks the sum to within 1 cent per role. |
| `scopeSummary.reviewHoursPerMonth` | `{low, expected, high}` (hours ≥ 0, ordered) or null | Σ over agent/hybrid roles of step-5 `humanReviewMinutesPerMonth / 60 + oversightHoursPerMonth`, per scenario. No wage needed. Null exactly when the total is null. |

Per-role `economics.roles[].agentMonthlyEstimate` keeps its full breakdown (model, review where the approver's wage is published, platform); only the headline changed. Rollout: `basis` and `reviewHoursPerMonth` are optional in the schema until `crew/assemble.ts` fills them; the same commit as Iris's change makes both required (remove the two `.optional()` calls in `schemas/report.ts`).

### 9.3 `_lib/http.ts`

`json()`, `error()`, `HttpError`, `errorResponse()` (also renders `auth.ts` `AuthError`; unknown errors become a generic 500 with nothing from upstream), `allowMethods()`, `checkOrigin()` (POST/PUT/PATCH/DELETE need an `Origin` equal to the request's own origin, `URL`, `DEPLOY_PRIME_URL` or `ALLOWED_ORIGINS`), `readJson(req, Schema, {maxBytes})` (requires `application/json`, 16 KB default cap counted while streaming, UTF-8 checked, zod-validated), `readQuery()`, `logEvent()`. Every response sets `cache-control: no-store` and `nosniff` (function responses don't get `site/_headers`).

### 9.4 TypeScript, build and checks

- `tsconfig.json` (functions, `_lib`, `tests/**/*.ts`): `strict`, `noUncheckedIndexedAccess`, NodeNext, `allowImportingTsExtensions`, `noEmit`. Relative imports may end in `.js` or `.ts`; modules that `node --test` imports directly (for example `economics.ts`) must use `.ts` and erasable syntax only, because Node's type stripping maps neither `.js` to `.ts` nor parameter properties. `exactOptionalPropertyTypes` is off: it cost every parallel author churn while zod already checks optional fields at each boundary. `tsconfig.web.json`: `src/web/**` with DOM libs and Bundler resolution.
- `npm run build` (`scripts/build.mjs`, what Netlify runs after `npm run typecheck`, D-34): agent manifest → crew prompt manifest (`build-crew-manifest.mjs`) → crew pins (`check-crew-pins.mjs`: `crew/*.md` frontmatter `name`, `step`, `model`, `effort`, `thinking`, `max_tokens` must equal `_lib/crew/config.ts` `CREW_STEPS`, and every pinned model must be priced) → `check-function-imports.mjs` → `build-web.mjs` → `stamp-sw.mjs`. No tests. `npm run typecheck` also runs both manifest generators first, because `_lib` imports `_generated/*.json`.
- `scripts/build-web.mjs`: each top-level `src/web/*.ts` is a page entry → `site/assets/js/<name>.js` (ES module, not content-hashed; shared chunks in `site/assets/js/chunks/` are hashed). Shared browser modules go in `src/web/lib/`. Fails if a bundle pulls in `netlify/functions/**` code other than contract types, anything from `data/` (D-36), or a secret-shaped value. `site/assets/js/` is gitignored build output.
- `scripts/check-function-imports.mjs` (D-31): bundles every function entry with esbuild (metafile only) and fails on any input outside `netlify/functions/`, `data/`, `node_modules/`, printing the import chain; non-code files imported as modules (`.md`, `.yml`, …) are inputs too and fail the same way. It also fails if `netlify.toml` `included_files` would ship a code file from `site/`, `src/`, `docs/`, `.claude/` or `crew/` (Markdown read with `fs` is fine). It also scans `netlify/functions/**` for runtime disk reads (`fs`, `new URL(.., import.meta.url)`, `process.cwd()`, `__dirname`) and fails if a read path is not covered by `included_files`, a read has no literal path, or an `included_files` entry is read by nothing; today there are none, so `included_files` is absent (W3-05). Tests: `scripts/check-function-imports.test.mjs` (fixture metafiles from §7 plus one real esbuild run).
- Tests: `npm test` = Vitest (`tests/**/*.test.ts`) + `node --test` (`scripts/*.test.mjs`, `tests/*.test.mjs`, `tests/unit/*.test.mjs`). `npm run e2e` = Playwright (`tests/e2e/`, preinstalled Chromium, `@playwright/test` pinned to 1.63.0 to match it).

### 9.5 Local development (`npm run dev`)

`scripts/dev-server.mjs` serves `site/` like Netlify (directory index, `netlify.toml` redirects, `404.html`) and routes `/api/*` to the real function handlers by `config.path`. Blobs is the real `@netlify/blobs` `BlobsServer` in a temp directory (conditional writes behave as in production). Supabase is mocked on the same origin (`/auth/v1/*`, `/rest/v1/*`) with ES256 tokens signed by a start-up key and published at the mock JWKS URL, so `auth.ts` verifies them through `getClaims` unchanged; three dev users sign in with any password: `owner@lumenai.test` (`super_admin`), `user@lumenai.test` and `owner-stale@lumenai.test` (a `super_admin` whose sign-in is always too old to Approve). Claude calls are intercepted in-process: crew steps return `tests/fixtures/dev/claude/step-N.json` and console chat streams a canned reply. GitHub calls go to Ezra's in-memory mock, `scripts/dev-mock-github.mjs`; `api.github.com` stays refused. For the dev users, the console trigger words, the GitHub mock and its `/__dev/github` controls, see docs/05 §0 "Local dev"; they are not repeated here. The mocked `claim_diagnostic_run` enforces the same 3-per-user and 15-per-day limits, so quota screens can be tested locally; `finish_`/`refund_diagnostic_run` are mocked too. All credential env vars are overwritten with mock values at start, and `ANTHROPIC_BASE_URL` is removed, so no real key or service is ever used. `/__dev` lists the routes.
