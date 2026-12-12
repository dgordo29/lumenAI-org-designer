// Path guard tests (D-12, D-22, D-31, D-32). Ported from
// knowledge/security-engineer/examples/01-path-guard.test.mjs and extended with the round-three
// denies, the dotfile rule, content checks and the shared validator.
import { describe, expect, test } from 'vitest';
import {
  checkChangeSet, checkContent, checkFrontmatterUnchanged, checkPath, frontmatterBlock, validateProposalFiles,
  type CurrentFile,
} from '../netlify/functions/_lib/policy.ts';

const allowed = [
  'site/index.html', 'site/css/app.css', 'src/ui/render-report.ts', 'docs/07-notes.md',
  '.claude/agents/qa-engineer.md', '.claude/skills/netlify-blobs/SKILL.md', 'crew/roles.json',
  'site/icons/icon.svg', 'site/sample/report.json', 'site/js/app.js', 'site/.well-known/security.json',
  // D-22: words inside a name are not a secret file
  '.claude/skills/design-tokens/SKILL.md', '.claude/skills/secrets-least-privilege/SKILL.md',
  'docs/api-token-notes.md', 'src/ui/tokenize.ts', 'site/css/environment.css',
  // D-32: the config rule matches whole tool-config names only
  'docs/config.md', 'site/js/app-config.js', 'site/data/config.json',
];
describe('allowed paths', () => {
  for (const p of allowed) test(p, () => expect(checkPath(p)).toEqual({ ok: true, path: p }));
});

const denied: Record<string, string> = {
  // traversal and normalization tricks
  'site/../netlify.toml': 'dot_segment', './site/index.html': 'dot_segment', 'site//index.html': 'empty_segment',
  '/site/index.html': 'absolute', 'site/': 'trailing_slash', 'site\\..\\netlify.toml': 'bad_characters',
  'C:/site/index.html': 'bad_characters', 'site/%2e%2e/netlify.toml': 'bad_characters',
  'site/index.html\u0000.md': 'bad_characters', 'site/index\n.html': 'bad_characters',
  'site/ind\u0435x.html': 'bad_characters', 'site/cafe\u0301.md': 'bad_characters', 'site/a b.html': 'bad_characters',
  'site/.git/config': 'git_dir', '': 'empty', [`site/${'a'.repeat(200)}.md`]: 'too_long',
  // deny-list wins even inside allowed trees
  'site/package.json': 'denied_basename', 'docs/package-lock.json': 'denied_basename', 'site/yarn.lock': 'denied_basename',
  '.claude/settings.json': 'denied_prefix', '.claude/settings.local.json': 'denied_prefix', '.claude/hooks/pre.sh': 'denied_prefix',
  // case tricks
  'Netlify/functions/start.mts': 'denied_prefix', 'NETLIFY.TOML': 'denied_secret_file', '.GitHub/workflows/ci.yml': 'denied_prefix',
  'scripts/fetch-oews.mjs': 'denied_prefix', 'scripts/build-agents-manifest.mjs': 'denied_prefix', 'package-lock.json': 'denied_basename',
  // D-31/D-32: enforcing code (both the old and the new economics location), console UI, PWA control files, tool configs
  'src/lib/economics.ts': 'denied_prefix', 'SRC/lib/Economics.ts': 'denied_prefix', 'src/lib/schemas/step1.ts': 'denied_prefix',
  'netlify/functions/_lib/economics.ts': 'denied_prefix', 'netlify/functions/_lib/policy.ts': 'denied_prefix',
  'netlify/functions/_generated/agents.server.json': 'denied_prefix', 'netlify/functions/console-approve.mts': 'denied_prefix',
  'site/console/index.html': 'denied_prefix', 'site/console/app.js': 'denied_prefix', 'SITE/Console/app.js': 'denied_prefix',
  'site/sw.js': 'denied_path', 'site/manifest.webmanifest': 'denied_path', 'Site/SW.js': 'denied_path',
  // Rook W3-03: the console page's source (bundled into site/assets/js/console.js) is the console UI too
  'src/web/console.ts': 'denied_prefix', 'src/web/Console.ts': 'denied_prefix', 'src/web/lib/console/diff.ts': 'denied_prefix',
  'src/web/lib/console/sse.ts': 'denied_prefix', 'src/web/console/approve.ts': 'denied_prefix',
  'site/vite.config.ts': 'denied_tool_config', 'vite.config.mjs': 'denied_tool_config', 'src/eslint.config.js': 'denied_tool_config',
  'site/postcss.config.cjs': 'denied_tool_config', 'docs/x.config.mts': 'denied_tool_config', 'src/.babelrc.json': 'denied_tool_config',
  'site/.postcssrc.json': 'denied_tool_config', 'tsconfig.json': 'denied_tool_config', 'src/tsconfig.build.json': 'denied_tool_config',
  'site/jsconfig.json': 'denied_tool_config', 'site/.browserslistrc': 'denied_tool_config',
  // explicit server-only trees (Kit, D-36, D-43)
  'data/wages-snapshot.json': 'denied_prefix', 'data/pricing.json': 'denied_prefix', 'supabase/migrations/x.sql': 'denied_prefix',
  'tests/console-policy.test.ts': 'denied_prefix', 'knowledge/qa-engineer/README.md': 'denied_prefix', '.github/workflows/ci.yml': 'denied_prefix',
  // dotfiles other than .claude/ and site/.well-known/
  'site/.eslintrc.json': 'dotfile_not_allowed', 'src/.prettierrc.json': 'dotfile_not_allowed', 'site/.hidden/app.js': 'dotfile_not_allowed',
  'docs/.well-known/x.json': 'dotfile_not_allowed', 'site/.envrc': 'dotfile_not_allowed', '.claude/agents/.draft.md': 'dotfile_not_allowed',
  // outside the allow-list or wrong extension
  'README.md': 'not_in_allow_list', 'CLAUDE.md': 'not_in_allow_list', '.claude/commands/x.md': 'not_in_allow_list',
  'site/app.sh': 'extension_not_allowed', 'site/Makefile': 'extension_not_allowed', 'site/app.mjs': 'extension_not_allowed',
};
describe('denied paths', () => {
  for (const [p, reason] of Object.entries(denied)) {
    test(`${JSON.stringify(p.slice(0, 60))} -> ${reason}`, () => {
      const r = checkPath(p);
      expect(r.ok).toBe(false);
      expect(r.ok ? null : r.reason).toBe(reason);
    });
  }
});

// D-22: every secret-file category denies anywhere, even inside allowed folders.
const secretDenied: Record<string, string> = {
  'site/.env.local': 'env_file', 'src/.ENV': 'env_file', '.env': 'env_file', 'docs/.env.production': 'env_file',
  'src/certs/server.pem': 'key_file', 'site/tls.key': 'key_file', 'src/keys/id_ed25519': 'key_file',
  'src/keys/id_rsa.pub': 'key_file', 'docs/release.p12': 'key_file', 'site/app.keystore': 'key_file',
  'site/app.pfx': 'key_file', 'site/app.jks': 'key_file', 'crew/id_ecdsa': 'key_file',
  'site/.npmrc': 'token_file', 'docs/.netrc': 'token_file', 'docs/.pypirc': 'token_file', 'crew/token.json': 'token_file',
  'crew/tokens.json': 'token_file', 'crew/Credentials.json': 'token_file', 'docs/secrets.yaml': 'token_file',
  'docs/secrets.yml': 'token_file', 'docs/secrets.json': 'token_file', 'docs/secrets.toml': 'token_file', 'docs/.secrets': 'token_file',
  'src/.git-credentials': 'token_file', 'site/github.token': 'token_file',
  'site/_headers': 'netlify_config', 'site/_redirects': 'netlify_config', 'site/_HEADERS': 'netlify_config',
  'netlify.toml': 'netlify_config', 'docs/netlify.toml': 'netlify_config', '.netlify/state.json': 'netlify_config', 'site/.netlify/blobs.json': 'netlify_config',
};
describe('D-22 secret-file rules', () => {
  for (const [p, rule] of Object.entries(secretDenied)) {
    test(`${p} (${rule})`, () => expect(checkPath(p)).toEqual({ ok: false, reason: 'denied_secret_file', rule }));
  }
  test('design-tokens and secrets-least-privilege skills stay editable', () => {
    expect(checkPath('.claude/skills/design-tokens/SKILL.md').ok).toBe(true);
    expect(checkPath('.claude/skills/secrets-least-privilege/SKILL.md').ok).toBe(true);
  });
});

test('symlink, submodule and executable modes are refused even for allowed paths', () => {
  expect(checkPath('site/index.html', '120000')).toEqual({ ok: false, reason: 'mode_not_regular_file' });
  expect(checkPath('site/vendor', '160000')).toEqual({ ok: false, reason: 'mode_not_regular_file' });
  expect(checkPath('site/run.js', '100755')).toEqual({ ok: false, reason: 'mode_not_regular_file' });
});

test('non-string input is refused', () => {
  expect(checkPath(undefined).ok).toBe(false);
  expect(checkPath(['site/index.html']).ok).toBe(false);
  expect(checkPath(42).ok).toBe(false);
});

describe('content checks', () => {
  test('text, NUL, lone surrogates, size, imports from netlify/functions', () => {
    expect(checkContent('hello').ok).toBe(true);
    expect(checkContent(5)).toEqual({ ok: false, reason: 'not_text' });
    expect(checkContent('a\u0000b')).toEqual({ ok: false, reason: 'nul_byte' });
    expect(checkContent('bad \uD800 surrogate')).toEqual({ ok: false, reason: 'not_text' });
    expect(checkContent('x'.repeat(200 * 1024 + 1))).toMatchObject({ ok: false, reason: 'file_too_large' });
    for (const s of [
      "import { x } from '../../netlify/functions/_lib/auth.ts';",
      'const a = require("../netlify/functions/x")',
      "await import('/netlify/functions/_lib/policy.ts')",
      "import '../netlify/functions/side-effect.ts'",
    ]) expect(checkContent(s)).toMatchObject({ ok: false, reason: 'imports_netlify_functions' });
    expect(checkContent('See netlify/functions in the docs.').ok).toBe(true); // prose is fine
  });
  test('W3-11: the import check applies to code files only and allows the shared contracts', () => {
    const prose = "Handlers live in netlify/functions/. Example: import { x } from '../netlify/functions/_lib/auth.ts';";
    expect(checkContent(prose, 'docs/05-agent-console.md').ok).toBe(true);
    expect(checkContent(prose, 'src/web/lib/notes.ts')).toMatchObject({ ok: false, reason: 'imports_netlify_functions' });
    for (const ok of [
      "import type { Report } from '../../../netlify/functions/_lib/contracts.ts';",
      "import { ApiError,\n  Report } from '../../../netlify/functions/_lib/contracts.ts';",
      "import type { X } from '../../../netlify/functions/_lib/schemas/report.ts';",
    ]) expect(checkContent(ok, 'src/web/lib/api.ts').ok).toBe(true);
    for (const bad of [
      "import type { Report } from '../../../netlify/functions/_lib/contracts.ts';\nimport { requireUser } from '../../../netlify/functions/_lib/auth.ts';",
      "import { x } from '../../../netlify/functions/_lib/schemas/../auth.ts';",
      "import x from '../../../netlify/functions/_lib/contracts.ts?raw';",
      "import p from '../../../netlify/functions/_lib/schemas/x/y.ts';",
      "await import('/netlify/functions/console-approve.mts')",
    ]) expect(checkContent(bad, 'src/web/lib/api.ts')).toMatchObject({ ok: false, reason: 'imports_netlify_functions' });
    // Through checkChangeSet the path decides: same text is fine in docs/, refused in src/.
    const text = "import { x } from '../netlify/functions/_lib/auth.ts';";
    expect(checkChangeSet([{ path: 'docs/04-architecture.md', newContent: text }]).ok).toBe(true);
    expect(checkChangeSet([{ path: 'src/web/x.ts', newContent: text }]).ok).toBe(false);
  });
});

describe('change-set caps', () => {
  const f = (i: number, size = 10) => ({ path: `site/p${i}.html`, newContent: 'x'.repeat(size) });
  test('limits', () => {
    expect(checkChangeSet([f(1), f(2)]).ok).toBe(true);
    expect(checkChangeSet(Array.from({ length: 21 }, (_, i) => f(i)))).toEqual({ ok: false, problems: [{ reason: 'too_many_files' }] });
    expect(checkChangeSet([f(1, 200 * 1024 + 1)])).toEqual({ ok: false, problems: [{ path: 'site/p1.html', reason: 'file_too_large' }] });
    expect(checkChangeSet(Array.from({ length: 6 }, (_, i) => f(i, 190 * 1024)))).toEqual({ ok: false, problems: [{ reason: 'change_set_too_large' }] });
    expect(checkChangeSet([f(1), { ...f(1), path: 'SITE/P1.html' }])).toMatchObject({ ok: false, problems: [{ reason: 'not_in_allow_list' }] });
    expect(checkChangeSet([f(1), { ...f(1), path: 'site/P1.html' }])).toEqual({ ok: false, problems: [{ path: 'site/P1.html', reason: 'duplicate_path_case_insensitive' }] });
    expect(checkChangeSet([])).toEqual({ ok: false, problems: [{ reason: 'no_files' }] });
    expect(checkChangeSet('nope')).toEqual({ ok: false, problems: [{ reason: 'no_files' }] });
  });
  test('reports every bad file, not just the first', () => {
    const r = checkChangeSet([f(1), { path: 'netlify.toml', newContent: '' }, { path: '.github/workflows/x.yml', newContent: '' }]);
    expect(r).toEqual({ ok: false, problems: [
      { path: 'netlify.toml', reason: 'denied_secret_file', rule: 'netlify_config' },
      { path: '.github/workflows/x.yml', reason: 'denied_prefix' },
    ] });
  });
});

describe('D-32 body-only agent and skill files', () => {
  const agent = '---\nname: qa-engineer\ndescription: QA\nmodel: sonnet\n---\nYou own quality.\n';
  test('body-only edit is allowed', () => {
    expect(checkFrontmatterUnchanged('.claude/agents/qa-engineer.md', agent, agent.replace('You own quality.', 'You own quality and tests.')).ok).toBe(true);
  });
  test('changing model, tools, skills or description is refused', () => {
    for (const changed of [
      agent.replace('model: sonnet', 'model: opus'), agent.replace('model: sonnet', 'model: fable'),
      agent.replace('description: QA\n', 'description: QA\ntools: Bash\n'), agent.replace('QA', 'QA '),
      agent.replace('---\nname', '---\r\nname'),
    ]) expect(checkFrontmatterUnchanged('.claude/agents/qa-engineer.md', agent, changed)).toEqual({ ok: false, reason: 'frontmatter_changed' });
  });
  test('removing or unterminating the frontmatter is refused', () => {
    expect(checkFrontmatterUnchanged('.claude/agents/qa-engineer.md', agent, 'You own quality.\n')).toEqual({ ok: false, reason: 'frontmatter_changed' });
    expect(checkFrontmatterUnchanged('.claude/agents/qa-engineer.md', agent, '---\nname: qa-engineer\nYou own quality.\n')).toEqual({ ok: false, reason: 'frontmatter_changed' });
    expect(frontmatterBlock('---\nname: x\n')).toBeNull();
  });
  test('skills are protected the same way; new agent or skill files are refused', () => {
    const skill = '---\nname: design-tokens\ndescription: Tokens\n---\nBody\n';
    expect(checkFrontmatterUnchanged('.claude/skills/design-tokens/SKILL.md', skill, skill + 'More.\n').ok).toBe(true);
    expect(checkFrontmatterUnchanged('.claude/skills/design-tokens/SKILL.md', skill, skill.replace('Tokens', 'Tokens; user-invocable')).ok).toBe(false);
    expect(checkFrontmatterUnchanged('.claude/agents/new-agent.md', null, agent)).toEqual({ ok: false, reason: 'body_only_tree_no_new_files' });
    expect(checkFrontmatterUnchanged('.CLAUDE/Skills/x/SKILL.md', null, agent)).toEqual({ ok: false, reason: 'body_only_tree_no_new_files' });
  });
  test('a file without frontmatter may not gain one', () => {
    expect(checkFrontmatterUnchanged('.claude/skills/x/notes.md', 'plain\n', 'plain\nmore\n').ok).toBe(true);
    expect(checkFrontmatterUnchanged('.claude/skills/x/notes.md', 'plain\n', '---\nname: x\n---\nplain\n').ok).toBe(false);
  });
  test('files outside the body-only trees are not affected', () => {
    expect(checkFrontmatterUnchanged('crew/01-process-archaeologist.md', 'a', 'b').ok).toBe(true);
  });
});

describe('validateProposalFiles (the one validator used at proposal and at Approve)', () => {
  const agent = '---\nname: qa-engineer\ndescription: QA\n---\nBody\n';
  const cur = (m: Record<string, string | null>) => new Map<string, CurrentFile | null>(
    Object.entries(m).map(([k, v]) => [k, v === null ? null : { sha: 'a'.repeat(40), text: v }]));
  test('accepts a create and an update', () => {
    const r = validateProposalFiles([{ path: 'docs/new.md', newContent: '# New\n' }, { path: '.claude/agents/qa-engineer.md', newContent: agent + 'More\n' }],
      cur({ 'docs/new.md': null, '.claude/agents/qa-engineer.md': agent }));
    expect(r.ok).toBe(true);
  });
  test('refuses frontmatter edits, new agent files and no-op files', () => {
    const r = validateProposalFiles([
      { path: '.claude/agents/qa-engineer.md', newContent: agent.replace('QA', 'QA2') },
      { path: '.claude/agents/new.md', newContent: agent },
      { path: 'docs/same.md', newContent: 'same' },
    ], cur({ '.claude/agents/qa-engineer.md': agent, '.claude/agents/new.md': null, 'docs/same.md': 'same' }));
    expect(r).toEqual({ ok: false, problems: [
      { path: '.claude/agents/qa-engineer.md', reason: 'frontmatter_changed' },
      { path: '.claude/agents/new.md', reason: 'body_only_tree_no_new_files' },
      { path: 'docs/same.md', reason: 'no_change' },
    ] });
  });
  test('throws if the caller forgot to read a file from main (fail closed)', () => {
    expect(() => validateProposalFiles([{ path: 'docs/a.md', newContent: 'x' }], new Map())).toThrow();
  });
});
