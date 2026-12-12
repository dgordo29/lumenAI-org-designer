# Build plan

> **Owner decisions in [decisions.md](decisions.md) override this plan.** Owner: `orchestrator` (Marlow). Created 2026-12-12 after round three (D-31 to D-48). No app code exists yet; this is the order the team builds it in.

Each task names its owner, what it needs, how we know it's done, and who reviews it. Tasks in the same wave with no arrow between them run in parallel. Every release needs the qa-engineer's sign-off.

## Wave 0: done (design and reference work)
Decisions D-01 to D-48; docs 01 to 08; crew specs (steps 1 and 4 at schema v2); wage script with retries, cursor and fallbacks; economics golden cases; eval case `pm-delray-14`; tested reference examples in every knowledge folder, including the Supabase migration (35 SQL checks) and the auth checks.

## Wave 1: foundations (parallel)
| # | Task | Owner | Needs | Done when | Review |
|---|---|---|---|---|---|
| 1.1 | Repo skeleton: `site/`, `netlify/functions/_lib/`, `tests/`, `package.json`, `tsconfig.json`, `netlify.toml` (typecheck-only build, D-34) | software-architect | doc 04 §1, §7 | `npm run typecheck` passes; CI green | netlify-engineer, security-engineer |
| 1.2 | **Supabase project setup (owner action, guided):** create the project; ES256 signing key; email confirmation on; anonymous, phone and magic link off; Site URL and exact redirect URLs; Google provider | supabase-auth-engineer writes the checklist; the owner clicks | doc 08 §2, §3 | checklist ticked; `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` set in Netlify (production) | security-engineer |
| 1.3 | **Migration:** files written in `supabase/migrations/` (4 files, run order in doc 08 section 4; passes `supabase/tests/run-tests.sh` on local Postgres); re-run against `supabase start` or staging, then `supabase/manual/promote-super-admin.sql` | supabase-auth-engineer | 1.2 | `supabase/tests/run-tests.sh` passes on real Supabase (`supabase start` or staging); owner applies to production; owner made `super_admin` | security-engineer, qa-engineer |
| 1.4 | `_lib/economics.ts` from the reference module | bls-data-engineer | 1.1, `tests/economics-golden.mjs` | `tests/economics.test.mjs` stops skipping and passes | software-architect |
| 1.5 | First real wage snapshot: run *Refresh wage snapshot* from Actions | bls-data-engineer (owner clicks Run) | network to api.bls.gov | PR with 528 cells and the diff report, merged | software-architect |
| 1.6 | Anthropic workspaces and keys: diagnostics ($21 limit), console ($11 limit) | owner, guided by netlify-engineer | D-42 | `ANTHROPIC_API_KEY`, `ANTHROPIC_API_KEY_CONSOLE` set | security-engineer |

## Wave 2: auth in functions and the sign-in page (after 1.1 to 1.3)
| # | Task | Owner | Needs | Done when | Review |
|---|---|---|---|---|---|
| 2.1 | `_lib/auth.ts`: `requireUser`, `requireSuperAdmin`, `requireRecentSignIn`, console session limits | supabase-auth-engineer | example 02, doc 08 §5 | unit tests ported from example 02 pass; integration test against staging rejects anon, anonymous user, expired and wrong-role tokens | security-engineer, qa-engineer |
| 2.2 | `_lib/runs-ledger.ts`: claim, finish, refund with the secret key | supabase-auth-engineer | 1.3 | integration test: 4th run refused, refund frees the user slot | security-engineer |
| 2.3 | `/signin` page: sign up, sign in, sign out, forgot password, new password, Google | frontend-engineer | example 03, Wren's flow and copy, Sable's styles | E2E on Chromium and WebKit; axe clean | Wren, Sable, security-engineer, qa-engineer |
| 2.4 | **Verify open items** on the real project: `amr` after refresh, Google end to end, `weak_password` code | supabase-auth-engineer | 1.2, 2.3 | doc 08 §7 items 1 to 3 closed or D-40 note proposed to the owner | security-engineer |

## Wave 3: diagnostics (after wave 2)
| # | Task | Owner | Needs | Done when | Review |
|---|---|---|---|---|---|
| 3.1 | `/api/diagnostic/start`, `/step`, `/report` with attempt claims (D-35) and spend ledger | software-architect + diagnostic-crew-engineer | 2.1, 2.2, crew specs | integration tests in doc 07 §2.5 pass | security-engineer, qa-engineer |
| 3.2 | Crew step runner and the place-hints file | diagnostic-crew-engineer | crew/01 to 05 | schema validator and runner tests pass | smb-operations-analyst |
| 3.3 | Per-step effort sweep and eval run including `pm-delray-14` | diagnostic-crew-engineer | 3.1, 3.2, live key | all must-pass checks pass; results recorded | smb-operations-analyst, qa-engineer |
| 3.4 | Report UI, sample report page, offline behavior | frontend-engineer + pwa-mobile-engineer | 3.1, doc 03 | E2E incl. offline; iPhone check by the owner | Wren, Sable, qa-engineer |

## Wave 4: Agent Console (after wave 2; parallel with wave 3)
| # | Task | Owner | Needs | Done when | Review |
|---|---|---|---|---|---|
| 4.1 | `/api/console/*` with `requireSuperAdmin`, Approve with `requireRecentSignIn`, path guard and frontmatter check | agent-console-engineer | 2.1, doc 05 | path-guard and atomic-commit tests ported and passing | security-engineer (blocking), qa-engineer |
| 4.2 | `/console` page | frontend-engineer | 4.1 | E2E: non-admin gets 403; Approve after 15 min asks to sign in again | Wren, Sable, security-engineer |

## Release gate
qa-engineer sign-off, security-engineer sign-off on everything touching auth, the console or secrets, and the owner's iPhone check.
