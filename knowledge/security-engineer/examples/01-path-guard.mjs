// 01-path-guard.mjs - path allow/deny checker for Agent Console commits.
//
// What: checkPath(path, mode) and checkChangeSet(files) decide whether a file
// proposed by a console agent may be committed to main (D-12). Approve commits
// straight to main, so this function - not the prompt - is the security boundary
// (OWASP LLM06 "complete mediation", OWASP Input Validation "allow-list first").
//
// Rules (from docs/decisions.md D-12 plus the stricter table in docs/05-agent-console.md):
//   1. Syntax allow-list: ASCII letters, digits, '.', '_', '-', '/' only. That alone
//      rejects '\', '%' (no decoding is ever done), spaces, NUL/control chars, ':'
//      (drive letters), and Unicode look-alikes. NFC is applied first so a
//      decomposed sequence cannot sneak past, then it must still be pure ASCII.
//   2. Shape: no leading '/', no trailing '/', no empty, '.' or '..' segments,
//      no '.git' segment, length <= 200.
//   3. Comparison is case-insensitive (macOS/Windows checkouts and GitHub UI users
//      can collide 'Netlify.toml' with 'netlify.toml').
//   4. Deny-list ALWAYS wins over the allow-list. Basename and secret-file denies
//      apply anywhere (site/_headers sits inside allowed site/** but must still be denied).
//   5. Only regular files: git mode must be '100644' (no 120000 symlink, no
//      160000 submodule, no 100755 executable).
//   6. Extension allow-list and change-set caps (<= 20 files, <= 200 KB each,
//      <= 1 MB total) from docs/05.
//
// Secret-file deny rules (D-22, decisions.md D-12/D-14): they match secret file
// PATHS and NAMES anywhere in the tree, never words inside a name. The old word rule
// (/secret|credential|token/) is gone: it also blocked .claude/skills/design-tokens/
// and .claude/skills/secrets-least-privilege/, which must stay editable (tests below).
//
// Run: node --test 01-path-guard.test.mjs   (Node 22 built-ins only)
// Verified: node --test 01-path-guard.test.mjs -> 69 passed, 0 failed (Node v22.23.5), 2026-12-11 (re-run after the D-22 deny rules)

export const ALLOW_PREFIXES = ["site/", "src/", "docs/", ".claude/agents/", ".claude/skills/", "crew/"];

// Deny by prefix (directory trees and specific top-level files).
export const DENY_PREFIXES = ["netlify/", "scripts/", ".github/", ".claude/hooks/", ".claude/settings"];

// Deny by basename, anywhere in the tree (repo-integrity files; not secrets).
export const DENY_BASENAMES = new Set([
  "package.json",
  "package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lockb", "bun.lock",
  ".gitmodules", ".gitattributes", ".gitignore", ".nvmrc",
]);

// D-22 secret-file rules. Each takes the lower-cased basename and segments.
export const KEY_EXTENSIONS = [".pem", ".key", ".p12", ".pfx", ".jks", ".keystore"];
export const TOKEN_FILE_NAMES = new Set([
  ".npmrc", ".netrc", ".pypirc", ".git-credentials", "credentials.json", "token.json", "tokens.json",
  "secrets.json", "secrets.yml", "secrets.yaml", "secrets.toml", ".secrets",
]);
export const NETLIFY_FILE_NAMES = new Set(["netlify.toml", "_headers", "_redirects"]);
export const SECRET_FILE_RULES = [
  { rule: "env_file", test: (b) => b === ".env" || b.startsWith(".env.") },
  { rule: "key_file", test: (b) => KEY_EXTENSIONS.some((e) => b.endsWith(e)) || /^id_(rsa|ecdsa|ed25519)/.test(b) },
  { rule: "token_file", test: (b) => TOKEN_FILE_NAMES.has(b) || b.endsWith(".token") },
  { rule: "netlify_config", test: (b, segs) => NETLIFY_FILE_NAMES.has(b) || segs.slice(0, -1).includes(".netlify") },
];

/** Returns the D-22 rule name that denies this path, or null. */
export function secretFileRule(path) {
  const segs = String(path).toLowerCase().split("/");
  const b = segs[segs.length - 1];
  return SECRET_FILE_RULES.find((r) => r.test(b, segs))?.rule ?? null;
}

export const ALLOWED_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".css", ".html", ".md", ".json", ".svg", ".webmanifest"]);

export const LIMITS = { maxFiles: 20, maxFileBytes: 200 * 1024, maxTotalBytes: 1024 * 1024, maxPathLength: 200 };

const SAFE_CHARS = /^[A-Za-z0-9._\-\/]+$/;

/** Returns { ok: true, path } with the canonical (lower-case) path, or { ok: false, reason }. */
export function checkPath(rawPath, mode = "100644") {
  if (typeof rawPath !== "string" || rawPath.length === 0) return deny("empty");
  if (rawPath.length > LIMITS.maxPathLength) return deny("too_long");
  const nfc = rawPath.normalize("NFC");
  if (!SAFE_CHARS.test(nfc)) return deny("bad_characters");
  if (nfc.startsWith("/")) return deny("absolute");
  if (nfc.endsWith("/")) return deny("trailing_slash");
  const segments = nfc.split("/");
  for (const s of segments) {
    if (s === "" ) return deny("empty_segment");
    if (s === "." || s === "..") return deny("dot_segment");
    if (s.toLowerCase() === ".git") return deny("git_dir");
  }
  if (mode !== "100644") return deny("mode_not_regular_file");

  const p = nfc.toLowerCase();
  const base = segments[segments.length - 1].toLowerCase();

  // Deny-list first: deny always wins.
  if (DENY_PREFIXES.some((d) => p.startsWith(d))) return deny("denied_prefix");
  const secretRule = secretFileRule(p);
  if (secretRule) return { ok: false, reason: "denied_secret_file", rule: secretRule };
  if (DENY_BASENAMES.has(base)) return deny("denied_basename");

  if (!ALLOW_PREFIXES.some((a) => p.startsWith(a))) return deny("not_in_allow_list");
  const dot = base.lastIndexOf(".");
  const ext = dot > 0 ? base.slice(dot) : "";
  if (!ALLOWED_EXTENSIONS.has(ext)) return deny("extension_not_allowed");
  return { ok: true, path: nfc };
}

/** files: [{ path, mode, content (string) }]. Checks every file plus the caps. */
export function checkChangeSet(files) {
  if (!Array.isArray(files) || files.length === 0) return deny("no_files");
  if (files.length > LIMITS.maxFiles) return deny("too_many_files");
  const seen = new Set();
  let total = 0;
  for (const f of files) {
    const r = checkPath(f?.path, f?.mode);
    if (!r.ok) return { ...r, path: String(f?.path) };
    const key = r.path.toLowerCase();
    if (seen.has(key)) return deny("duplicate_path_case_insensitive", f.path);
    seen.add(key);
    const bytes = Buffer.byteLength(String(f.content ?? ""), "utf8");
    if (bytes > LIMITS.maxFileBytes) return deny("file_too_large", f.path);
    total += bytes;
  }
  if (total > LIMITS.maxTotalBytes) return deny("change_set_too_large");
  return { ok: true };
}

function deny(reason, path) {
  return path === undefined ? { ok: false, reason } : { ok: false, reason, path };
}
