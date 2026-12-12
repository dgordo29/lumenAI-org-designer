# Free plan credits and usage limits
Source: https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-17

## Monthly allotment
| Plan | Credits / month | When used up |
|---|---|---|
| Free | **300** | **Hard limit** - no purchase, no auto recharge |
| Personal | 1,000 | buy more / auto recharge 500 credits for $5 |
| Pro | from 3,000 | buy more / auto recharge 1,500 credits for $10 |

**When the balance hits zero, all web projects on the team are paused** and visitors see a "Site not available" page until the next billing cycle (Free cannot buy more).

## What consumes credits (credit-based plans)
| Item | Rate |
|---|---|
| Production deploy | **15 credits each** (failed deploys and rollbacks to a previous production deploy are free) |
| Deploy Previews / branch deploys | 0 credits |
| Compute (functions incl. scheduled and background) | 10 credits per GB-hour |
| Bandwidth | 20 credits per GB |
| Web requests | 2 credits per 10,000 requests (page views, API calls, redirects...) |
| AI inference (Netlify AI Gateway) | 180 credits per USD of model usage |
| Forms submissions | free |

Edge functions do not add compute; they count as web requests. The credits table has no separate line for Blobs storage at retrieval.

## Rough LumenAI budget (estimates, derived from the rates above)
| Item | Assumption | Credits/month |
|---|---|---|
| Production deploys | 10 deploys (merges + console Approves that touch deployable files; D-17 skips docs/knowledge/.claude/crew-only commits) | 150 |
| Function compute | D-42: at most ~180 runs ($20 at the $0.11 low end) x 5 steps x 30 s at 1 GB = 7.5 GB-h; 600 runs was the old cap | 75 |
| Bandwidth | 2 GB of static assets | 40 |
| Web requests | 50,000 | 10 |
| **Total** | | **~275 - just under the 300 cap** (was ~350 under the old 600-run cap) |

The arithmetic is exact; the inputs are guesses. The point is that deploy count and Claude-call duration dominate.

## What this means for LumenAI
- Resolved by D-17 (2026-12-11): the D-13 table now lists production deploys (15 credits each) and the hard pause at zero. Approve still triggers a deploy (D-12), but `netlify.toml` has `ignore = "bash ./scripts/netlify-ignore.sh"`: a commit that only touches `docs/`, `knowledge/`, `.claude/` or `crew/` skips the production build (exit 0), so it costs no deploy credits. About **20 deploying Approves a month** fit (20 × 15 = 300), less any wage-refresh merges and other deploys, before any traffic. Batch console changes and avoid "deploy to fix a typo".
- D-17 ignore-rule details: the script **builds** (exit 1) when `CACHED_COMMIT_REF` is empty or unknown, so the first deploy always runs; otherwise it skips only if every changed path (`git diff --name-only $CACHED_COMMIT_REF $COMMIT_REF`) is under the four folders. Ignore rules don't cancel builds started by a build hook. Trade-off: a commit that only changes `crew/*.md` or `.claude/agents/*.md` goes live with the next deploy that touches other files, or a manual "Trigger deploy" in the Netlify UI, because crew specs and the console's agent manifest are bundled at build time.
- Function compute is billed by duration x memory. A sync function waiting 30 s on Claude costs the same as one computing for 30 s. Under D-42 the $20/month diagnostics cap limits runs to roughly 64-180 a month, so compute is about a quarter of the allotment (estimate above); the dollar cap is now also the Netlify-credit guard (the 600-run cap is gone).
- **AI Gateway trap**: on credit-based plans Netlify can inject Gateway env vars. If our own `ANTHROPIC_API_KEY` is missing, usage may bill at 180 credits/$1: about **$1.67 of model usage exhausts the Free allotment** and pauses the site. Always set our own key and refuse to run if it is missing.
- The monthly wage-refresh PR merge is one production deploy (15 credits) per month.
- A paused site also takes down the static sample report (D-15). Track usage in the Netlify UI weekly; alert the owner well before the cap (D-13 assigns this to the netlify-engineer).
- All figures here are estimates; label them that way in any owner-facing doc (D-16 spirit).
