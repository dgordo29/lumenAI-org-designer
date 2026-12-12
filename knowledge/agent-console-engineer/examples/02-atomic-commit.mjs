// 02-atomic-commit.mjs
//
// What it shows: the Agent Console "Approve" path. One validateProposal() (path
// allow/deny list, counts, sizes, text-only) is used at proposal time AND again at
// approval time, then one atomic commit straight to main via the Git Data API:
//   GET ref -> GET commit -> freshness check -> POST blobs -> POST tree (base_tree)
//   -> POST commit (parents:[head]) -> PATCH ref {force:false}
//
// Why it's good:
// - Default-deny: only site/, src/, docs/, .claude/agents/, .claude/skills/, crew/ are
//   writable (decisions.md D-12), and the hard deny-list wins over the allow-list, so
//   the console can never edit the gate itself (netlify/**, netlify.toml, scripts/**,
//   .github/**, package.json, lockfiles, .claude/settings*, plus the extra items from
//   docs/05-agent-console.md section 4.1) and the D-22 secret-file rules (env files,
//   key/cert files, token/credential files, netlify.toml/_headers/_redirects/.netlify/)
//   apply anywhere. They match paths and names, never words: design-tokens and
//   secrets-least-privilege skills stay editable.
// - Deny checks are case-insensitive and run on the NFC-normalized path, after
//   rejecting traversal, backslashes, absolute paths and control characters.
// - mode is pinned to 100644 and type to "blob"; model input never chooses them.
// - Nothing is written until every touched file's current blob sha matches the sha
//   the human reviewed (baseBlobShas). A stale proposal fails before any POST.
// - base_tree is always set (without it every unlisted file would be deleted).
// - PATCH uses force:false, so a concurrent commit on main makes the update fail
//   (stale) instead of being overwritten. No retries, no force.
// - The token comes from GITHUB_TOKEN (D-14) and is only ever put in a header.
//
// Run the tests: node --test 02-atomic-commit.test.mjs  (fetch is mocked; no network)
// Docs: https://docs.github.com/en/rest/git/refs, /git/commits, /git/blobs, /git/trees,
//       https://docs.github.com/en/rest/repos/contents (API version 2026-03-10)

export const API = "https://api.github.com";
export const API_VERSION = "2026-03-10";

export const ALLOW_PREFIXES = ["site/", "src/", "docs/", ".claude/agents/", ".claude/skills/", "crew/"];
export const ALLOWED_EXTENSIONS = [".ts", ".tsx", ".js", ".css", ".html", ".md", ".json", ".svg", ".webmanifest"];
export const LIMITS = { maxFiles: 20, maxFileBytes: 200 * 1024, maxTotalBytes: 1024 * 1024 };

const TOKEN_FILES = [".npmrc", ".netrc", ".pypirc", ".git-credentials", "credentials.json", "token.json",
  "tokens.json", "secrets.json", "secrets.yml", "secrets.yaml", "secrets.toml", ".secrets"];

// Deny rules are tested against the lower-cased path. Deny always wins.
const DENY_RULES = [
  { name: "netlify/**", test: (p) => p.startsWith("netlify/") },
  { name: "scripts/**", test: (p) => p.startsWith("scripts/") },
  { name: ".github/**", test: (p) => p.startsWith(".github/") },
  { name: "package.json", test: (p) => base(p) === "package.json" },
  { name: "lockfile", test: (p) => ["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "npm-shrinkwrap.json"].includes(base(p)) },
  { name: ".claude/settings*", test: (p) => p.startsWith(".claude/settings") },
  { name: ".claude/hooks/**", test: (p) => p.startsWith(".claude/hooks/") },
  // D-31/D-32 (2026-12-12): enforcing code, console UI, PWA control files, tool configs.
  { name: "enforcing code", test: (p) => p.startsWith("src/lib/economics.ts") || p.startsWith("src/lib/schemas/") },
  { name: "site/console/**", test: (p) => p.startsWith("site/console/") },
  { name: "pwa control file", test: (p) => p === "site/sw.js" || p === "site/manifest.webmanifest" },
  { name: "tool config", test: (p) => /\.config\.(js|cjs|mjs|ts|mts|cts)$/.test(base(p)) || /^(\.babelrc|\.postcssrc)/.test(base(p)) || /^tsconfig.*\.json$/.test(base(p)) || ["jsconfig.json", ".browserslistrc"].includes(base(p)) },
  // D-22 secret-file rules (decisions.md D-12/D-14). They apply anywhere in the tree,
  // including the allow-listed publish dir (site/_headers), and match names, not words.
  { name: "env file", test: (p) => base(p) === ".env" || base(p).startsWith(".env.") },
  { name: "key/cert file", test: (p) => [".pem", ".key", ".p12", ".pfx", ".jks", ".keystore"].some((e) => p.endsWith(e)) || /^id_(rsa|ecdsa|ed25519)/.test(base(p)) },
  { name: "token/credential file", test: (p) => TOKEN_FILES.includes(base(p)) || p.endsWith(".token") },
  { name: "netlify config", test: (p) => ["netlify.toml", "_headers", "_redirects"].includes(base(p)) || p.split("/").slice(0, -1).includes(".netlify") },
];
const base = (p) => p.slice(p.lastIndexOf("/") + 1);

export class PolicyError extends Error {
  constructor(reasons) { super(`proposal rejected: ${reasons.join("; ")}`); this.reasons = reasons; }
}
export class StaleError extends Error {}
export class GitHubError extends Error {
  constructor(status, where) { super(`GitHub ${status} at ${where}`); this.status = status; }
}

/** Returns { ok, path?, reason? } for one repo-relative path. */
export function checkPath(rawPath) {
  if (typeof rawPath !== "string" || rawPath.length === 0) return { ok: false, reason: "empty path" };
  if (/[\u0000-\u001f\u007f]/.test(rawPath)) return { ok: false, reason: "control character in path" };
  if (rawPath.includes("\\")) return { ok: false, reason: "backslash in path" };
  if (rawPath.startsWith("/")) return { ok: false, reason: "absolute path" };
  const path = rawPath.normalize("NFC");
  const segments = path.split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) return { ok: false, reason: "empty, '.' or '..' segment" };
  const lower = path.toLowerCase();
  const denied = DENY_RULES.find((r) => r.test(lower));
  if (denied) return { ok: false, reason: `deny-list: ${denied.name}` };
  if (!ALLOW_PREFIXES.some((pre) => path.startsWith(pre))) return { ok: false, reason: "not in allow-list" };
  if (!ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext))) return { ok: false, reason: "extension not allowed" };
  return { ok: true, path };
}

/** The ONE validator used both when the proposal is stored and when it is approved. */
export function validateProposal(proposal) {
  const reasons = [];
  const files = Array.isArray(proposal?.files) ? proposal.files : [];
  if (files.length === 0) reasons.push("no files");
  if (files.length > LIMITS.maxFiles) reasons.push(`too many files (${files.length} > ${LIMITS.maxFiles})`);
  const seen = new Set();
  let total = 0;
  const normalized = [];
  for (const f of files) {
    const c = checkPath(f?.path);
    if (!c.ok) { reasons.push(`${JSON.stringify(f?.path)}: ${c.reason}`); continue; }
    const key = c.path.toLowerCase();
    if (seen.has(key)) { reasons.push(`${c.path}: duplicate path`); continue; }
    seen.add(key);
    if (!["create", "update", "delete"].includes(f.action)) { reasons.push(`${c.path}: bad action`); continue; }
    const content = f.action === "delete" ? "" : f.content;
    if (typeof content !== "string" || !content.isWellFormed()) { reasons.push(`${c.path}: content is not valid UTF-8 text`); continue; }
    if (content.includes("\u0000")) { reasons.push(`${c.path}: NUL byte`); continue; }
    if (/(?:from\s+|require\(\s*|import\(\s*)["'][^"']*netlify\/functions/.test(content)) {
      reasons.push(`${c.path}: imports from netlify/functions`); continue;
    }
    const bytes = Buffer.byteLength(content, "utf8");
    if (bytes > LIMITS.maxFileBytes) { reasons.push(`${c.path}: file too large (${bytes} bytes)`); continue; }
    total += bytes;
    normalized.push({ path: c.path, action: f.action, content });
  }
  if (total > LIMITS.maxTotalBytes) reasons.push(`total too large (${total} bytes)`);
  return reasons.length ? { ok: false, reasons } : { ok: true, files: normalized };
}

function makeClient(fetchImpl, token) {
  return async function gh(method, path, body, { allow404 = false } = {}) {
    const res = await fetchImpl(`${API}${path}`, {
      method,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": API_VERSION,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (allow404 && res.status === 404) return null;
    if (!res.ok) throw new GitHubError(res.status, `${method} ${path.split("?")[0]}`); // body logged server-side only
    return res.json();
  };
}

const encPath = (p) => p.split("/").map(encodeURIComponent).join("/");

/**
 * Commit an approved proposal atomically to `branch`.
 * baseBlobShas: { [path]: blobSha | null } captured when the proposal was created.
 */
export async function commitAtomically({ fetchImpl = fetch, token, repo, branch = "main", proposal, baseBlobShas, message }) {
  if (!token) throw new Error("GITHUB_TOKEN is not set");
  const v = validateProposal(proposal); // re-validate with the same function as at proposal time
  if (!v.ok) throw new PolicyError(v.reasons);
  const gh = makeClient(fetchImpl, token);

  const ref = await gh("GET", `/repos/${repo}/git/ref/heads/${branch}`);
  const head = ref.object.sha;
  const headCommit = await gh("GET", `/repos/${repo}/git/commits/${head}`);

  // Freshness: every touched file must still be exactly what the human reviewed.
  for (const f of v.files) {
    const cur = await gh("GET", `/repos/${repo}/contents/${encPath(f.path)}?ref=${head}`, undefined, { allow404: true });
    const curSha = cur ? cur.sha : null;
    const expected = baseBlobShas?.[f.path] ?? null;
    if (curSha !== expected) throw new StaleError(`${f.path} changed on ${branch} since review`);
    if (f.action === "create" && curSha !== null) throw new StaleError(`${f.path} already exists`);
    if (f.action !== "create" && curSha === null) throw new StaleError(`${f.path} does not exist`);
  }

  const tree = [];
  for (const f of v.files) {
    if (f.action === "delete") {
      tree.push({ path: f.path, mode: "100644", type: "blob", sha: null });
      continue;
    }
    const blob = await gh("POST", `/repos/${repo}/git/blobs`, {
      content: Buffer.from(f.content, "utf8").toString("base64"),
      encoding: "base64",
    });
    tree.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
  }

  const newTree = await gh("POST", `/repos/${repo}/git/trees`, { base_tree: headCommit.tree.sha, tree });
  const commit = await gh("POST", `/repos/${repo}/git/commits`, { message, tree: newTree.sha, parents: [head] });
  try {
    await gh("PATCH", `/repos/${repo}/git/refs/heads/${branch}`, { sha: commit.sha, force: false });
  } catch (e) {
    if (e instanceof GitHubError && (e.status === 409 || e.status === 422)) {
      throw new StaleError(`${branch} moved during commit (not a fast-forward)`);
    }
    throw e;
  }
  return commit.sha;
}

// Verified: node --test 02-atomic-commit.test.mjs -> 13 passed, 0 failed, 2026-12-12 (mocked fetch), re-run after the D-31/D-32 round-three deny rules.
// Frontmatter-unchanged checks for agent/skill files (D-32) are in knowledge/security-engineer/examples/01-path-guard.mjs.
// Not run against GitHub: a real run would commit to main and needs a write token.
