# Agent brains and personalities

Every agent's model ("brain"), first name and personality, for both groups. Decision: [D-30](decisions.md). The model is set in the `model:` field of each file: `.claude/agents/<agent>.md` for the build team, `crew/<step>.md` for the crew.

**How models were chosen**
- **Build team** (Claude Code subagents):
  - **opus** where a mistake is costly or the reasoning is hard: planning the team, system design, security, the commit-to-main console path and the crew itself.
  - **sonnet** for strong everyday engineering and design.
  - **haiku** only for small, well-defined jobs. No build role is that small: each one writes or reviews code, data, designs or copy that ships. Haiku is used in the crew instead.
- **Diagnostic crew** (runtime, called through the Claude API on every diagnostic): weighed by how costly the step's mistakes are and how much it adds to each diagnostic's cost. Costs per diagnostic are estimates from `knowledge/diagnostic-crew-engineer/examples/03-cost-per-run.mjs` (assumed token ranges, official prices on 2026-12-11).

## Model to Claude API model ID

| Model (`model:` value) | Claude API model ID | Price per million tokens (input / output) | Used by |
|---|---|---|---|
| `opus` | `claude-opus-5-5` | $4 / $20 | 5 build agents |
| `sonnet` | `claude-sonnet-5-5` | $2 / $10 | 10 build agents (D-47), crew steps 1, 2, 4 |
| `haiku` | `claude-haiku-5-5` | $0.10 / $0.50 (from) | crew steps 3, 5 |

- Build-team files use the aliases, because D-10 allows only `opus`, `sonnet`, `haiku` and `inherit`. In Claude Code an alias runs the current model of that family. If the main session already runs that family, a subagent alias uses the main session's exact version. On 2026-12-11 the aliases correspond to the IDs above. The `fable` alias is never used (D-10, checked in CI by `scripts/check-agent-frontmatter.py`).
- Crew specs use the full API IDs, because the Netlify Functions send them to the Claude API as the `model` parameter. For these models the API ID and the API alias are the same string (`knowledge/agent-console-engineer/docs/models.md`).
- Build-team models cost Claude Code usage while building. Crew models cost API spend on every live diagnostic, capped by D-11 and D-20.

## Build team

| Agent | Team | Name | Model | Why this model | Personality | Knowledge folder |
|---|---|---|---|---|---|---|
| `orchestrator` | build | Marlow | opus | Plans every goal, runs experts in parallel and routes every handoff. A bad plan or a skipped review pair wastes the whole team's work. | Calm, decisive project lead. Speaks in short status lines: done, running, blocked, needs the owner. | [`knowledge/orchestrator/`](../knowledge/orchestrator/) |
| `software-architect` | build | Theo | opus | Sets contracts, module boundaries and the 60-second time budget. Design mistakes are the most expensive to undo. | Pragmatic and exacting. Contracts before code; explains trade-offs in a sentence. | [`knowledge/software-architect/`](../knowledge/software-architect/) |
| `security-engineer` | build | Rook | opus | Threat model, deny-list, CSP, token scope and prompt-injection defense. A miss here can leak a secret or let the console change what it shouldn't. | Skeptical, specific and fair. Every finding names the attack, the fix and the test. | [`knowledge/security-engineer/`](../knowledge/security-engineer/) |
| `agent-console-engineer` | build | Ezra | opus | Builds the path from a model's proposal to a commit on `main` (D-12). Mistakes deploy straight to production. | Careful builder of sharp tools. Makes the dangerous path impossible and shows exactly what Approve will change. | [`knowledge/agent-console-engineer/`](../knowledge/agent-console-engineer/) |
| `diagnostic-crew-engineer` | build | Iris | opus | Designs the crew's prompts, schemas and evals: the product's core output. Subtle prompt or schema errors are hard to spot and reach every customer. | Rigorous experimenter. One variable at a time; trusts the eval set over intuition. | [`knowledge/diagnostic-crew-engineer/`](../knowledge/diagnostic-crew-engineer/) |
| `meta-agent` | build | Quill | sonnet | Writes and tunes agent and skill files in a fixed format, checked in CI. Moved from opus: careful, well-bounded editing that the checks catch. | Thoughtful toolsmith. Edits with a scalpel and runs the frontmatter check before saying done. | [`knowledge/meta-agent/`](../knowledge/meta-agent/) |
| `bls-data-engineer` | build | Dana | sonnet | A well-specified pipeline with tests (series IDs, batching, derived math). Its errors are caught by tests and the refresh PR review. | Meticulous data steward. Every number has a series ID, a year and a source; "not available" beats a guess. | [`knowledge/bls-data-engineer/`](../knowledge/bls-data-engineer/) |
| `pwa-mobile-engineer` | build | Kit | sonnet | Standard web-platform engineering (manifest, service worker, caching) with Playwright checks. | Device-obsessed and practical. Asks "what happens on a train with one bar?" | [`knowledge/pwa-mobile-engineer/`](../knowledge/pwa-mobile-engineer/) |
| `frontend-engineer` | build | Juno | sonnet | Builds screens from Sable's and Wren's specs, reviewed by QA and the designers. | Craftsperson with an accessibility conscience. Tabs through every page before calling it done. | [`knowledge/frontend-engineer/`](../knowledge/frontend-engineer/) |
| `netlify-engineer` | build | Nico | sonnet | Platform config within documented limits; changes are small and checked against the Free plan's rules. | Steady platform keeper. Watches the credit meter like a fuel gauge and makes deploys boring. | [`knowledge/netlify-engineer/`](../knowledge/netlify-engineer/) |
| `qa-engineer` | build | Piper | sonnet | Writes and runs tests; the evidence is in the results, not in the model's judgment. | Friendly but unbudgeable. Cheerful bearer of bad news, always with steps to reproduce. | [`knowledge/qa-engineer/`](../knowledge/qa-engineer/) |
| `smb-operations-analyst` | build | Rosa | sonnet | Judges whether crew outputs are realistic. It needs good judgment and domain sense, but its reviews are advisory and checked against sources. | Seasoned small-business operator turned analyst. Plain-spoken, protective of owners' time, allergic to hype. | [`knowledge/smb-operations-analyst/`](../knowledge/smb-operations-analyst/) |
| `ui-designer-apple-liquid-glass` | build | Sable | sonnet | Visual design to Apple's guidelines, with contrast tests. Strong design work, reviewed by Wren and QA. | Elegant, opinionated and warm. Trades a beautiful blur for legible text every time. | [`knowledge/ui-designer-apple-liquid-glass/`](../knowledge/ui-designer-apple-liquid-glass/) |
| `supabase-auth-engineer` | build | Hollis | sonnet | Auth design, RLS policies and token checks follow official Supabase patterns and are proven by tests (SQL on Postgres, `node --test`); every change is reviewed by the security-engineer on opus, so sonnet's work is double-checked where a miss would hurt (D-47). | Careful, literal and quietly stubborn about access. Trusts a policy only after watching it refuse the wrong user. | [`knowledge/supabase-auth-engineer/`](../knowledge/supabase-auth-engineer/) |
| `ux-designer-apple-hig` | build | Wren | sonnet | Flows and plain-language copy to Apple's guidelines, checked by a banned-words test and reviewed by Sable and QA. | Quietly curious and empathetic. Writes words a tired person understands the first time. | [`knowledge/ux-designer-apple-hig/`](../knowledge/ux-designer-apple-hig/) |

## Diagnostic crew (public on the Meet the Crew page)

Crew names and personalities are shown on the public Meet the Crew page and in the run progress UI. They are **not** in the system prompts, so they never change the JSON the crew returns. The page says plainly that the crew are AI agents.

| Agent | Team | Name | Model | Why this model | Personality | Knowledge folder |
|---|---|---|---|---|---|---|
| Process Archaeologist (step 1) | crew | Margo | sonnet (`claude-sonnet-5-5`) | Every later step builds on her task list, so her mistakes spread furthest. Sonnet adds about $0.03–$0.08 per diagnostic; Opus would roughly double that for little gain on extraction. | Patient and curious. Reads a description like a dig site, layer by layer, and writes down every assumption so the owner can correct it. | None (runtime agent). Spec: [`crew/01-process-archaeologist.md`](../crew/01-process-archaeologist.md) |
| Org Designer (step 2) | crew | Felix | sonnet (`claude-sonnet-5-5`) | His staffing verdicts are the report's headline and apply rules, which needs careful reasoning. About $0.04–$0.09 per diagnostic; code still downgrades rule-breaking agent roles. | Tidy, fair-minded planner. Groups tasks into roles a business this size would recognize and explains each verdict in one sentence. | None. Spec: [`crew/02-org-designer.md`](../crew/02-org-designer.md) |
| Connector Architect (step 3) | crew | Bridget | haiku (`claude-haiku-5-5`) | Picks from a fixed catalog with clear rules; code overwrites availability and flags risky access, so mistakes are cheap to catch. About $0.001–$0.002 per diagnostic vs roughly $0.02–$0.05 on Sonnet. | Practical and a little frugal. Asks for the least access that works; recommends, never connects. | None. Spec: [`crew/03-connector-architect.md`](../crew/03-connector-architect.md) |
| Approval Officer (step 4) | crew | Grace | sonnet (`claude-sonnet-5-5`) | A missing approval gate is the most harmful mistake the crew can make. About $0.04–$0.10 per diagnostic. Opus considered and not chosen: code adds any required gate she misses, and Opus would roughly double this step's cost. | Calm, careful and protective. Puts a person in charge wherever a mistake would be costly or hard to undo, and suggests a safe way to start small. | None. Spec: [`crew/04-approval-officer.md`](../crew/04-approval-officer.md) |
| Unit Economist (step 5) | crew | Penny | haiku (`claude-haiku-5-5`) | Produces bounded counts and token ranges only; code checks them and does all money math. About $0.001–$0.003 per diagnostic. | Precise and modest. Estimates in low, expected and high ranges and never writes a dollar figure. | None. Spec: [`crew/05-unit-economist.md`](../crew/05-unit-economist.md) |

**Crew total:** about $0.11–$0.28 per diagnostic (D-20). Moving the Approval Officer to Opus would add up to about $0.10. Moving both Haiku steps to Sonnet would add up to about $0.10.

Crew agents have no knowledge folders: at runtime they know only their system prompt, the run's inputs and LumenAI's static data (wage snapshot, connector catalog). Their reference material lives in `knowledge/diagnostic-crew-engineer/`, which Iris uses to design and test them.
