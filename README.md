# LumenAI Org Designer

A mobile PWA on Netlify. A small business owner describes their company. A crew of five AI agents returns a synthetic org chart showing which roles AI agents could staff, the tools each would need, where a human must approve, and an estimated monthly agent cost next to the local BLS median wage. It scopes and recommends; it never connects to a customer's real systems.

The app isn't built yet. This repository holds the decisions, research docs, build-team agents and the crew specs.

- [`docs/decisions.md`](docs/decisions.md): owner decisions (they override everything else)
- [`docs/README.md`](docs/README.md): research docs index
- [`docs/build-plan.md`](docs/build-plan.md): the order the app gets built in
- [`docs/08-auth-and-roles.md`](docs/08-auth-and-roles.md): Supabase sign-in, roles and run limits
- [`CLAUDE.md`](CLAUDE.md): how the build team and the diagnostic crew work

## Netlify Free plan: deploy budget

Every Agent Console **Approve** commits to `main` and triggers a production deploy (D-12). On the Free plan each production deploy costs **15 credits** of the **300 credits a month**, so **about 20 deploying Approves a month** fit, with nothing left for other usage. When credits reach 0, Netlify pauses every project on the account.

To stretch the budget, `netlify.toml` has an `ignore` rule (`scripts/netlify-ignore.sh`, D-17): commits that only touch `docs/`, `knowledge/`, `.claude/` or `crew/` don't trigger a deploy. Changes to `crew/` or `.claude/agents/` then go live with the next deploy that touches other files, or a manual "Trigger deploy" in the Netlify UI.

## Wage data

The wage snapshot comes from the BLS Public Data API v1 (no key) for 44 occupations in 10 Florida metros, Florida statewide and the nation: 23 of the 25 daily v1 queries. Run it from GitHub: **Actions → Refresh wage snapshot → Run workflow**. It opens a pull request with `data/wages-snapshot.json` and a report. If BLS stops it early (daily limit, blocked runner), it saves a resume cursor in the Actions cache and fills the gaps from the OEWS download files, then PayCrunch (D-38); run it again the next day if the report says cells are still missing. The snapshot is read only by Netlify Functions, never by the browser (D-36). Turn on *Settings → Actions → General → Allow GitHub Actions to create and approve pull requests* first.

## Before deploying

- Replace `YOUR-PROJECT-REF` in `site/_headers` with your Supabase project ref (D-18).
- Set these in the Netlify UI (production context, "Contains secret values"), never in files (D-41): `ANTHROPIC_API_KEY`, `ANTHROPIC_API_KEY_CONSOLE`, `GITHUB_TOKEN` (the fine-grained PAT, D-14), `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, plus the caps in D-42.
- Set up Supabase as in [doc 08](docs/08-auth-and-roles.md) §2 and §3, apply the migration, and make your own account `super_admin`.
- In the Anthropic Console, give the diagnostics and console workspaces monthly limits just above $20 and $10 (D-42).
