# Claude models: IDs, limits, prices, feature support
Source: https://platform.claude.com/docs/en/about-claude/models/overview (redirects to https://platform.claude.com/docs/en/models/overview), https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools, https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons
Retrieved: 2026-12-11

## The three models the app may use
| | Claude Opus 5.5 | Claude Sonnet 5.5 | Claude Haiku 5.5 |
|---|---|---|---|
| Claude API ID (also the alias) | `claude-opus-5-5` | `claude-sonnet-5-5` | `claude-haiku-5-5` |
| Price per MTok (input / output) | $4 / $20 | $2 / $10 | **from** $0.10 / **from** $0.50 |
| Thinking | Adaptive, **always on** | Adaptive | Adaptive |
| Default effort | `medium` | `high` | `medium` |
| Context window | 1M tokens | 1M tokens | 1M tokens |
| Max output | 128K tokens | 128K tokens | 128K tokens |
| Latency (docs label) | Moderate | Fast | Fastest |
| Knowledge / training cutoff | Jun 2026 | Jun 2026 | Jun 2026 |
| Retirement | not before 2027-09-22 | not before 2027-09-28 | not before 2027-10-07 |

- For these models the API ID and the alias are the same string; there is no dated snapshot suffix shown.
- Haiku's price is shown as "From"; treat the exact rate as variable and confirm on the pricing page before quoting a number.
- The docs recommend Opus 5.5 as the default starting point for most workloads.

## Feature differences that matter for the console
| Feature | Opus 5.5 | Sonnet 5.5 | Haiku 5.5 | Source |
|---|---|---|---|---|
| Forced `tool_choice` (`any` / `tool`) | **400 error** | **400 error** | Accepted (forced call skips thinking) | define-tools |
| `tool_choice` `auto` / `none` | yes | yes | yes | define-tools |
| Strict tool use / structured outputs | recommended replacement for forcing | same | — | define-tools |
| Prefill (last message `assistant`) | 400 | 400 | 400 | working-with-messages |
| Mid-conversation `system` messages | yes | yes | yes | working-with-messages |
| Retry a refusal on another model | yes | yes | yes, but **no server-side fallback** | handling-stop-reasons |
| Tool-use system prompt overhead | 286 tokens (`auto`/`none`) | 286 | 286 (`auto`/`none`), 406 (`any`/`tool`) | tool-use overview |

## Models API
- `GET /v1/models` lists models with `id`, `display_name`, `lifecycle` (`active`/`deprecated`/`retired`), `line` (`haiku`, `sonnet`, `opus`, `fable`, `mythos`), `max_input_tokens`, `max_tokens`, `capabilities`, `retires_at`. Docs: don't infer `line` from the `id`.
- Useful for a build-time check that every mapped model ID is `active`.

## Other models in the list (do not use)
The overview also lists Claude Fable 5.2 (`claude-fable-5-2`, $8/$40) and Mythos models plus older Opus/Sonnet/Haiku 4.x and 5. Some older models are marked for end-of-life (the Messages API reference says certain older IDs reach end-of-life on 2027-01-22 and points to `claude-opus-5-5`).

## What this means for LumenAI
- Manifest mapping (doc 05 §3.2) is confirmed by the docs: `opus` → `claude-opus-5-5`, `sonnet` → `claude-sonnet-5-5`, `haiku` → `claude-haiku-5-5`. `fable` and any `claude-fable-*` / `claude-mythos-*` ID must fail the manifest build (D-10), even though the API offers them.
- Prices in doc 05 §3.2 match the docs ($4/$20, $2/$10, $0.10/$0.50), but Haiku is "from" pricing. Any console cost display is an **estimate** with assumptions (D-16).
- Forced `tool_choice` fails on **both** Opus 5.5 and Sonnet 5.5. Doc 05 mentions Opus, decisions.md D-08 mentions Sonnet; both are right, and the console must use `tool_choice: {type:"auto"}` with `strict: true` for every agent regardless of model.
- Opus thinking is always on, so a console turn on Opus spends output tokens on thinking even for short answers; keep `max_tokens` and effort bounded (doc 05 §3.1) to stay inside Netlify's 60 s limit.
