// Path allow/deny guard for Agent Console commits (D-12, D-22, D-31, D-32, D-33).
//
// Approve commits straight to `main` (D-12), so THIS module - not the prompt, not the UI -
// is the security boundary. The same functions run when a proposal is stored (console-chat)
// and again when it is approved (console-approve), against a fresh read of `main`.
//
// Ported from knowledge/security-engineer/examples/01-path-guard.mjs (Rook) and
// knowledge/agent-console-engineer/examples/02-atomic-commit.mjs, then extended:
//   - explicit denies for data/**, supabase/**, tests/**, knowledge/** (outside the allow-list
//     already; listed so a future allow-list change can't open them by accident)
//   - dot-segments (dotfiles, dot-folders) refused except `.claude/` at the root and
//     `site/.well-known/` (catches .eslintrc, .prettierrc and other auto-loaded configs)
//   - text checks: well-formed UTF-16 (so valid UTF-8 on the wire), no NUL, no imports
//     that reach into netlify/functions
//   - no-op files (content identical to main) are refused
//   - body-only rule for .claude/agents/** and .claude/skills/** (frontmatter byte-identical, D-32)
//
// Rules are evaluated on the NFC-normalized, lower-cased path. Deny always wins.
// "Any file imported by netlify/functions" (D-32) is enforced at build time by
// scripts/check-function-imports.mjs, not here.

export const ALLOW_PREFIXES = ['site/', 'src/', 'docs/', '.claude/agents/', '.claude/skills/', 'crew/'] as const;

/** Directory trees and specific files the console may never write (D-12, D-31, D-32). */
export const DENY_PREFIXES = [
  'netlify/', 'scripts/', '.github/', '.claude/hooks/', '.claude/settings',
  'data/', 'supabase/', 'tests/', 'knowledge/', 'node_modules/',
  'src/lib/economics.ts', 'src/lib/schemas/', 'site/console/',
  // D-32 "the console's own pages": the Agents page's code is built from these sources into
  // site/assets/js/console.js. Editing them could change what Approve sends or what the owner sees
  // in the diff, so they are denied like site/console/** (Rook W3-03).
  'src/web/console', 'src/web/lib/console/',
] as const;

export const DENY_PATHS: ReadonlySet<string> = new Set(['site/sw.js', 'site/manifest.webmanifest']);

/** Repo-integrity files, denied by basename anywhere. */
export const DENY_BASENAMES: ReadonlySet<string> = new Set([
  'package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock',
  '.gitmodules', '.gitattributes', '.gitignore', '.nvmrc', '.node-version', '.npmignore',
]);

/** D-32: tool config files that build tools discover automatically, anywhere in the tree. */
const CONFIG_FILE_RULES: ReadonlyArray<(b: string) => boolean> = [
  (b) => /\.config\.(js|cjs|mjs|ts|mts|cts)$/.test(b),
  (b) => b.startsWith('.babelrc') || b.startsWith('.postcssrc'),
  (b) => /^tsconfig.*\.json$/.test(b) || b === 'jsconfig.json' || b === '.browserslistrc',
];

/** D-32: these trees may change their Markdown body only, never the frontmatter block. */
export const BODY_ONLY_PREFIXES = ['.claude/agents/', '.claude/skills/'] as const;

// D-22 secret-file rules: paths and names, never words inside a name.
const KEY_EXTENSIONS = ['.pem', '.key', '.p12', '.pfx', '.jks', '.keystore'];
const TOKEN_FILE_NAMES: ReadonlySet<string> = new Set([
  '.npmrc', '.netrc', '.pypirc', '.git-credentials', 'credentials.json', 'token.json', 'tokens.json',
  'secrets.json', 'secrets.yml', 'secrets.yaml', 'secrets.toml', '.secrets',
]);
const NETLIFY_FILE_NAMES: ReadonlySet<string> = new Set(['netlify.toml', '_headers', '_redirects']);

export type SecretRule = 'env_file' | 'key_file' | 'token_file' | 'netlify_config';
const SECRET_FILE_RULES: ReadonlyArray<{ rule: SecretRule; test: (b: string, segs: string[]) => boolean }> = [
  { rule: 'env_file', test: (b) => b === '.env' || b.startsWith('.env.') },
  { rule: 'key_file', test: (b) => KEY_EXTENSIONS.some((e) => b.endsWith(e)) || /^id_(rsa|ecdsa|ed25519)/.test(b) },
  { rule: 'token_file', test: (b) => TOKEN_FILE_NAMES.has(b) || b.endsWith('.token') },
  { rule: 'netlify_config', test: (b, segs) => NETLIFY_FILE_NAMES.has(b) || segs.slice(0, -1).includes('.netlify') },
];

export const ALLOWED_EXTENSIONS: ReadonlySet<string> = new Set([
  '.ts', '.tsx', '.js', '.css', '.html', '.md', '.json', '.svg', '.webmanifest',
]);

export const LIMITS = {
  maxFiles: 20,
  maxFileBytes: 200 * 1024,
  maxTotalBytes: 1024 * 1024,
  maxPathLength: 200,
  maxSummaryChars: 2000,
} as const;

const SAFE_CHARS = /^[A-Za-z0-9._\-/]+$/;

export type DenyReason =
  | 'empty' | 'too_long' | 'bad_characters' | 'absolute' | 'trailing_slash' | 'empty_segment'
  | 'dot_segment' | 'git_dir' | 'mode_not_regular_file' | 'denied_prefix' | 'denied_path'
  | 'denied_tool_config' | 'denied_secret_file' | 'denied_basename' | 'dotfile_not_allowed'
  | 'not_in_allow_list' | 'extension_not_allowed'
  | 'no_files' | 'too_many_files' | 'duplicate_path_case_insensitive' | 'file_too_large'
  | 'change_set_too_large' | 'not_text' | 'nul_byte' | 'imports_netlify_functions'
  | 'body_only_tree_no_new_files' | 'frontmatter_changed' | 'no_change';

export type PathCheck =
  | { ok: true; path: string }
  | { ok: false; reason: DenyReason; rule?: SecretRule };

export interface Problem { path?: string; reason: DenyReason; rule?: SecretRule }

/** Returns the D-22 rule that denies this path, or null. */
export function secretFileRule(path: string): SecretRule | null {
  const segs = String(path).toLowerCase().split('/');
  const b = segs[segs.length - 1] ?? '';
  return SECRET_FILE_RULES.find((r) => r.test(b, segs))?.rule ?? null;
}

/** One repo-relative path. Returns the canonical (NFC, original case) path on success. */
export function checkPath(rawPath: unknown, mode: string = '100644'): PathCheck {
  if (typeof rawPath !== 'string' || rawPath.length === 0) return { ok: false, reason: 'empty' };
  if (rawPath.length > LIMITS.maxPathLength) return { ok: false, reason: 'too_long' };
  const nfc = rawPath.normalize('NFC');
  if (!SAFE_CHARS.test(nfc)) return { ok: false, reason: 'bad_characters' };
  if (nfc.startsWith('/')) return { ok: false, reason: 'absolute' };
  if (nfc.endsWith('/')) return { ok: false, reason: 'trailing_slash' };
  const segments = nfc.split('/');
  for (const s of segments) {
    if (s === '') return { ok: false, reason: 'empty_segment' };
    if (s === '.' || s === '..') return { ok: false, reason: 'dot_segment' };
    if (s.toLowerCase() === '.git') return { ok: false, reason: 'git_dir' };
  }
  if (mode !== '100644') return { ok: false, reason: 'mode_not_regular_file' };

  const p = nfc.toLowerCase();
  const lowerSegs = p.split('/');
  const base = lowerSegs[lowerSegs.length - 1]!;

  // Deny-list first: deny always wins.
  if (DENY_PREFIXES.some((d) => p.startsWith(d))) return { ok: false, reason: 'denied_prefix' };
  if (DENY_PATHS.has(p)) return { ok: false, reason: 'denied_path' };
  if (CONFIG_FILE_RULES.some((t) => t(base))) return { ok: false, reason: 'denied_tool_config' };
  const secretRule = secretFileRule(p);
  if (secretRule) return { ok: false, reason: 'denied_secret_file', rule: secretRule };
  if (DENY_BASENAMES.has(base)) return { ok: false, reason: 'denied_basename' };
  // Dotfiles and dot-folders: only `.claude/` at the root and `site/.well-known/`.
  for (let i = 0; i < lowerSegs.length; i++) {
    const s = lowerSegs[i]!;
    if (!s.startsWith('.')) continue;
    if (i === 0 && s === '.claude') continue;
    if (i === 1 && s === '.well-known' && lowerSegs[0] === 'site') continue;
    return { ok: false, reason: 'dotfile_not_allowed' };
  }

  // Allow-list is case-SENSITIVE (deny rules above are case-insensitive): 'SITE/x.html' is not site/.
  if (!ALLOW_PREFIXES.some((a) => nfc.startsWith(a))) return { ok: false, reason: 'not_in_allow_list' };
  const dot = base.lastIndexOf('.');
  const ext = dot > 0 ? base.slice(dot) : '';
  if (!ALLOWED_EXTENSIONS.has(ext)) return { ok: false, reason: 'extension_not_allowed' };
  return { ok: true, path: nfc };
}

export function isBodyOnlyPath(path: string): boolean {
  const p = path.toLowerCase();
  return BODY_ONLY_PREFIXES.some((x) => p.startsWith(x));
}

/** Returns the leading frontmatter block ("---\n...\n---\n"), "" if none, or null if unterminated. */
export function frontmatterBlock(text: string | null | undefined): string | null {
  const t = String(text ?? '');
  if (!t.startsWith('---\n') && !t.startsWith('---\r\n')) return '';
  const end = t.search(/\r?\n---\r?\n/);
  if (end === -1) {
    // A file that ends right after the closing fence (no trailing newline).
    const m = /\r?\n---\r?$/.exec(t);
    return m ? t : null;
  }
  return t.slice(0, t.indexOf('\n', end + 1) + 1);
}

/**
 * D-32: for .claude/agents/** and .claude/skills/**, the proposal must keep the current
 * frontmatter byte-for-byte, and new files there are refused. currentText comes from main.
 */
export function checkFrontmatterUnchanged(path: string, currentText: string | null, proposedText: string): { ok: true } | { ok: false; reason: DenyReason } {
  if (!isBodyOnlyPath(path)) return { ok: true };
  if (currentText == null) return { ok: false, reason: 'body_only_tree_no_new_files' };
  const before = frontmatterBlock(currentText);
  const after = frontmatterBlock(proposedText);
  if (before === null || after === null || before !== after) return { ok: false, reason: 'frontmatter_changed' };
  return { ok: true };
}

// Static or dynamic imports / requires whose specifier reaches into netlify/functions (Rook W3-11, 2026-12-12).
// Only CODE files are checked: Markdown prose that mentions netlify/functions/... (docs 04, 05) is not an import.
// The browser may import the shared contracts (`_lib/contracts.ts`, `_lib/schemas/<name>.ts`): they are types
// and zod schemas only, and scripts/web-input-guard.mjs allows exactly these at build time while refusing every
// other server file. Anything else under netlify/functions is refused here as a reviewer cue (the build guard
// and scripts/check-function-imports.mjs are the hard controls).
const NETLIFY_IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)["'`]([^"'`]*netlify\/functions[^"'`]*)["'`]/g;
const SHARED_CONTRACT_RE = /(?:^|\/)netlify\/functions\/_lib\/(?:contracts|schemas\/[a-z0-9-]+)(?:\.ts|\.js)?$/;
const CODE_EXTENSIONS: ReadonlySet<string> = new Set(['.ts', '.tsx', '.js', '.html']);

function isCodePath(path: string | undefined): boolean {
  if (path === undefined) return true; // unknown file type: check it
  const b = path.toLowerCase().split('/').pop() ?? '';
  const dot = b.lastIndexOf('.');
  return dot > 0 && CODE_EXTENSIONS.has(b.slice(dot));
}

/** True when a code file imports anything under netlify/functions other than the shared contracts. */
export function importsServerCode(content: string): boolean {
  for (const m of content.matchAll(NETLIFY_IMPORT_RE)) {
    const spec = m[1]!;
    if (!SHARED_CONTRACT_RE.test(spec)) return true;
  }
  return false;
}

/** Text checks for one file's content. `path` (already validated) decides whether the import check applies. */
export function checkContent(content: unknown, path?: string): { ok: true; bytes: number } | { ok: false; reason: DenyReason; bytes?: number } {
  if (typeof content !== 'string') return { ok: false, reason: 'not_text' };
  if (!content.isWellFormed()) return { ok: false, reason: 'not_text' };
  if (content.includes('\u0000')) return { ok: false, reason: 'nul_byte' };
  const bytes = Buffer.byteLength(content, 'utf8');
  if (bytes > LIMITS.maxFileBytes) return { ok: false, reason: 'file_too_large', bytes };
  if (isCodePath(path) && importsServerCode(content)) return { ok: false, reason: 'imports_netlify_functions', bytes };
  return { ok: true, bytes };
}

export interface ProposedFile { path: string; newContent: string }
export interface NormalizedFile { path: string; newContent: string }

/**
 * Stateless checks on a whole change set: paths, duplicates, text, sizes, counts.
 * Collects every problem so the agent and the owner see all of them at once.
 */
export function checkChangeSet(files: unknown): { ok: true; files: NormalizedFile[] } | { ok: false; problems: Problem[] } {
  if (!Array.isArray(files) || files.length === 0) return { ok: false, problems: [{ reason: 'no_files' }] };
  if (files.length > LIMITS.maxFiles) return { ok: false, problems: [{ reason: 'too_many_files' }] };
  const problems: Problem[] = [];
  const seen = new Set<string>();
  const out: NormalizedFile[] = [];
  let total = 0;
  for (const f of files as Array<Record<string, unknown> | null>) {
    const rawPath = f?.path;
    const shown = typeof rawPath === 'string' ? rawPath.slice(0, LIMITS.maxPathLength) : String(rawPath);
    const r = checkPath(rawPath, '100644');
    if (!r.ok) { problems.push({ path: shown, reason: r.reason, ...(r.rule ? { rule: r.rule } : {}) }); continue; }
    const key = r.path.toLowerCase();
    if (seen.has(key)) { problems.push({ path: r.path, reason: 'duplicate_path_case_insensitive' }); continue; }
    seen.add(key);
    const c = checkContent(f?.newContent, r.path);
    if (!c.ok) { problems.push({ path: r.path, reason: c.reason }); continue; }
    total += c.bytes;
    out.push({ path: r.path, newContent: f!.newContent as string });
  }
  if (total > LIMITS.maxTotalBytes) problems.push({ reason: 'change_set_too_large' });
  return problems.length ? { ok: false, problems } : { ok: true, files: out };
}

/** Current state of one file on main: its text and blob sha, or null if it doesn't exist. */
export interface CurrentFile { sha: string; text: string }

/**
 * THE validator. Used when a proposal is stored and again at Approve, each time with a
 * fresh read of `main` (`current`). Adds the body-only rule and refuses no-op files.
 */
export function validateProposalFiles(
  files: unknown,
  current: ReadonlyMap<string, CurrentFile | null>,
): { ok: true; files: NormalizedFile[] } | { ok: false; problems: Problem[] } {
  const base = checkChangeSet(files);
  if (!base.ok) return base;
  const problems: Problem[] = [];
  for (const f of base.files) {
    if (!current.has(f.path)) throw new Error(`validateProposalFiles: current state of ${f.path} was not read`);
    const cur = current.get(f.path) ?? null;
    const fm = checkFrontmatterUnchanged(f.path, cur?.text ?? null, f.newContent);
    if (!fm.ok) { problems.push({ path: f.path, reason: fm.reason }); continue; }
    if (cur && cur.text === f.newContent) problems.push({ path: f.path, reason: 'no_change' });
  }
  return problems.length ? { ok: false, problems } : base;
}

const REASON_TEXT: Record<DenyReason, string> = {
  empty: 'empty path', too_long: 'path is too long', bad_characters: 'path has characters outside A-Z a-z 0-9 . _ - /',
  absolute: 'absolute path', trailing_slash: 'path ends with /', empty_segment: 'empty path segment',
  dot_segment: "'.' or '..' segment", git_dir: '.git folder', mode_not_regular_file: 'not a regular file',
  denied_prefix: 'this folder is never editable from the console', denied_path: 'this file is never editable from the console',
  denied_tool_config: 'tool config files are never editable from the console', denied_secret_file: 'secret or platform config file',
  denied_basename: 'repository control file', dotfile_not_allowed: 'dotfiles and dot-folders are not editable',
  not_in_allow_list: 'outside site/, src/, docs/, crew/, .claude/agents/, .claude/skills/', extension_not_allowed: 'file type not allowed',
  no_files: 'no files', too_many_files: `more than ${LIMITS.maxFiles} files`, duplicate_path_case_insensitive: 'duplicate path',
  file_too_large: 'file larger than 200 KB', change_set_too_large: 'change larger than 1 MB in total', not_text: 'not valid UTF-8 text',
  nul_byte: 'contains a NUL byte', imports_netlify_functions: 'imports from netlify/functions',
  body_only_tree_no_new_files: 'new agent or skill files cannot be created from the console',
  frontmatter_changed: 'agent and skill frontmatter must stay byte-identical (body-only edits)', no_change: 'file is unchanged',
};

export function describeProblem(p: Problem): string {
  return `${p.path ? `${p.path}: ` : ''}${REASON_TEXT[p.reason] ?? p.reason}${p.rule ? ` (${p.rule})` : ''}`;
}
