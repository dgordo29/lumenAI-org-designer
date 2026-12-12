# GitHub fine-grained personal access tokens
Source: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens , https://docs.github.com/en/organizations/managing-programmatic-access-to-your-organization/setting-a-personal-access-token-policy-for-your-organization , https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens
Retrieved: 2026-12-11

## Facts from GitHub Docs
- GitHub recommends fine-grained PATs over classic tokens. Each fine-grained token has **one resource owner** (a user or an organization) and can only reach that owner's resources.
- **Repository access**: "Public repositories" (read-only), "All repositories", or **"Only select repositories"** with a picker. Tokens can always read public repositories.
- **Permissions** are chosen individually (repository, organization, account). `write` includes `read`. Metadata is a separate repository permission with only a `read` level (D-14 grants it; in my experience GitHub adds it automatically when another repository permission is picked - not confirmed on the fetched page).
- **Expiration**: chosen at creation. The pre-filled-URL parameter `expires_in` accepts 1-366 days or `none`; default 30 days. Infinite lifetimes are allowed but may be blocked by an org/enterprise maximum-lifetime policy.
- GitHub automatically removes tokens unused for a year. A user can have at most **50** fine-grained PATs.
- Tokens are tied to the user who created them and become inactive if that user loses access to the resource.
- For acting on behalf of an organization or for long-lived integrations, GitHub recommends a **GitHub App** instead of a PAT.
- **Org policies**: owners can restrict fine-grained PAT access, require administrator approval (requests stay `pending`; pending tokens can only read public resources), and set a maximum lifetime (for fine-grained tokens the default org maximum is 366 days). Tokens that break a lifetime policy are blocked from the org's resources, not revoked.

## Which permission each console call needs (permissions page)
| Endpoint | Permission |
|---|---|
| `GET /repos/{o}/{r}/contents/{path}` | Contents: read |
| `GET /repos/{o}/{r}/git/ref/{ref}`, `GET .../git/commits/{sha}`, `GET .../git/trees/{sha}` | Contents: read |
| `POST /repos/{o}/{r}/git/blobs` | Contents: write |
| `POST /repos/{o}/{r}/git/trees` | Contents: write |
| `POST /repos/{o}/{r}/git/commits` | Contents: write |
| `PATCH /repos/{o}/{r}/git/refs/{ref}` | Contents: write |
| `PUT/DELETE /repos/{o}/{r}/contents/{path}` | Contents: write |

The same page lists `PUT/DELETE contents/{path}` and `POST/PATCH git/refs` under **Workflows (write)** as well, with the note "Multiple permissions are required, or a different permission may be used". My reading (inference, not a quoted rule): a commit that touches `.github/workflows/*` additionally needs Workflows permission, so a token *without* Workflows is a server-side backstop against the console editing CI.

## Creating the console token (steps from the docs, applied)
1. Settings -> Developer settings -> Personal access tokens -> Fine-grained tokens -> Generate new token.
2. Name it for its purpose (e.g. "lumenai-console-commit"), set **Expiration** to a custom date <= 90 days.
3. **Resource owner**: the account/org that owns this repo. If the org requires approval, add a justification and wait.
4. **Repository access**: Only select repositories -> this repo only.
5. **Permissions**: Repository -> Contents: Read and write; Metadata: Read. Nothing else.
6. Copy once into Netlify env var `GITHUB_TOKEN` (marked secret, production context; D-41), redeploy. The name matches GitHub Actions' built-in `GITHUB_TOKEN` but is unrelated: it lives only in Netlify, never as a GitHub Actions secret (GitHub reserves secret names starting `GITHUB_`).

## What this means for LumenAI
- D-14 (this repo only, Contents R/W, Metadata R, <= 90 days, never Workflows/PRs/Admin) is consistent with GitHub's model and needs no change.
- Contents write still allows changing **any** file in the repo, including `netlify.toml`, `netlify/functions/**`, `package.json` - GitHub cannot scope a token to paths. The path deny-list in code (D-12, `examples/01-path-guard.mjs`) is therefore the only thing stopping the console from rewriting its own guard. Treat the guard and its tests as security-critical.
- Contents write can also create/move refs; the function should only ever `PATCH refs/heads/main` with `force: false`.
- Not granting Workflows gives a second, GitHub-side block on `.github/workflows/**` even if our deny-list had a bug.
- If the repo moves to an organization, check the org's PAT policy (approval, max lifetime) before rotating; a pending or policy-blocked token makes console commits fail, which fails closed.
- Long term, a GitHub App installed on only this repo would remove the dependence on one person's account; not needed for v1.
