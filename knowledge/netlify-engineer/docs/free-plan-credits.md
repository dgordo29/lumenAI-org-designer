# Free plan credits and usage limits
Source: https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/
Retrieved: 2026-12-11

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
| Production deploys | 10 deploys (merges + console Approves) | 150 |
| Function compute | 600 runs x 3 calls x 30 s at 1 GB = 15 GB-h | 150 |
| Bandwidth | 2 GB of static assets | 40 |
| Web requests | 50,000 | 10 |
| **Total** | | **~350 - over the 300 cap** |

The arithmetic is exact; the inputs are guesses. The point is that deploy count and Claude-call duration dominate.

## What this means for LumenAI
- **Contradiction / gap in docs/decisions.md D-13**: the D-13 table says "Functions, Blobs and bandwidth count against the Free plan's monthly credits" but omits **production deploys (15 credits each)** and the **hard pause of every project** at zero. With D-12 (each console Approve commits to `main` and triggers a production deploy), 20 Approves in a month = 300 credits = the whole allotment, before any traffic. Batch console changes, avoid "deploy to fix a typo", and consider turning off auto-publish or using deploy previews for review.
- Function compute is billed by duration x memory. A sync function waiting 30 s on Claude costs the same as one computing for 30 s. With `MONTHLY_RUN_CAP=600` and multi-step crews, compute alone can approach half the allotment (estimate above). The monthly run cap in D-11 is therefore also a Netlify-credit guard.
- **AI Gateway trap**: on credit-based plans Netlify can inject Gateway env vars. If our own `ANTHROPIC_API_KEY` is missing, usage may bill at 180 credits/$1: about **$1.67 of model usage exhausts the Free allotment** and pauses the site. Always set our own key and refuse to run if it is missing.
- The monthly wage-refresh PR merge is one production deploy (15 credits) per month.
- A paused site also takes down the static sample report (D-15). Track usage in the Netlify UI weekly; alert the owner well before the cap (D-13 assigns this to the netlify-engineer).
- All figures here are estimates; label them that way in any owner-facing doc (D-16 spirit).
