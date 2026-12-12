// Tests for scripts/build-agents-manifest.mjs (D-10, D-30, D-32, D-33). Run: node --test tests/console-manifest.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildManifest, parseAgentFile, resolveModel, splitFrontmatter, parseBrains, CAPS, ManifestError,
} from '../scripts/build-agents-manifest.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const quiet = () => {};

function fixture(agents, { brains = '', knowledge = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'agents-manifest-'));
  mkdirSync(join(root, '.claude', 'agents'), { recursive: true });
  mkdirSync(join(root, 'docs'), { recursive: true });
  for (const [name, text] of Object.entries(agents)) writeFileSync(join(root, '.claude', 'agents', `${name}.md`), text);
  writeFileSync(join(root, 'docs', 'agent-brains.md'), brains);
  for (const [rel, text] of Object.entries(knowledge)) {
    const p = join(root, 'knowledge', rel);
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, text);
  }
  return root;
}
const agent = (name, model = 'sonnet', extra = '') => `---\nname: ${name}\ndescription: Does ${name} work\nmodel: ${model}\n${extra}---\nYou are ${name}.\n`;

test('the real repo builds: every agent, no fable, allow-listed models, no instructions in the public file', () => {
  const { server, public: pub } = buildManifest({ root: ROOT, warn: quiet });
  assert.ok(server.agents.length >= 14);
  const names = server.agents.map((a) => a.name);
  for (const n of ['orchestrator', 'agent-console-engineer', 'security-engineer', 'qa-engineer']) assert.ok(names.includes(n), n);
  for (const a of server.agents) {
    assert.ok(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', null].includes(a.model), `${a.name}: ${a.model}`);
    assert.ok(a.instructions.length > 100);
    assert.ok(a.knowledgeText.length <= CAPS.knowledgeChars + 5_000);
  }
  const ezra = pub.agents.find((a) => a.name === 'agent-console-engineer');
  assert.equal(ezra.displayName, 'Ezra');
  assert.equal(ezra.model, 'claude-opus-5-5');
  assert.match(ezra.personality, /Careful builder/);
  assert.ok(ezra.knowledge.files.some((f) => f.path === 'knowledge/agent-console-engineer/README.md' && f.included));
  const pubText = JSON.stringify(pub);
  assert.doesNotMatch(pubText, /fable/i);
  assert.doesNotMatch(pubText, /"instructions"|"knowledgeText"|<knowledge_file/);
  assert.doesNotMatch(pubText, /## Before you answer/); // no agent body leaked
  // No secrets: nothing shaped like a real Anthropic key, GitHub PAT or Supabase secret key (test fixtures use short fakes).
  for (const t of [pubText, JSON.stringify(server)]) assert.doesNotMatch(t, /sk-ant-(api|admin)\d\d-[A-Za-z0-9_-]{20}|github_pat_[A-Za-z0-9_]{40}|ghp_[A-Za-z0-9]{36}|sb_secret_[A-Za-z0-9_-]{16}/);
});

test('a ---js frontmatter file fails the build WITHOUT executing it (D-33)', () => {
  delete globalThis.__manifestPwned;
  const root = fixture({ evil: '---js\n{ name: (globalThis.__manifestPwned = true, "evil"), description: "x" }\n---\nBody\n' });
  try {
    assert.throws(() => buildManifest({ root, warn: quiet }), (e) => e instanceof ManifestError && /exactly "---"/.test(e.message));
    assert.equal(globalThis.__manifestPwned, undefined);
  } finally { rmSync(root, { recursive: true, force: true }); }
  for (const fence of ['---javascript', '--- js', '---json', ' ---']) {
    assert.throws(() => splitFrontmatter(`${fence}\nname: x\n---\nbody`, 'f'), ManifestError, fence);
  }
});

test('YAML is strict: no custom tags, duplicate keys or non-mapping frontmatter', () => {
  assert.throws(() => parseAgentFile('---\nname: a\nname: b\ndescription: d\n---\nx\n', '.claude/agents/a.md'), ManifestError);
  assert.throws(() => parseAgentFile('---\nname: !!js/function "function(){}"\ndescription: d\n---\nx\n', '.claude/agents/a.md'), ManifestError);
  assert.throws(() => parseAgentFile('---\n- a\n- b\n---\nx\n', '.claude/agents/a.md'), ManifestError);
  assert.throws(() => parseAgentFile('---\nname: a\ndescription: d\n', '.claude/agents/a.md'), /not closed/);
});

test('D-10: fable, Fable/Mythos IDs and unknown models fail; aliases map to API IDs', () => {
  for (const bad of ['fable', 'FABLE', 'claude-fable-5-2', 'claude-mythos-5-2', 'gpt-5', 'opus-4', 'claude-opus-4-8']) {
    assert.throws(() => resolveModel(bad), ManifestError, bad);
  }
  assert.deepEqual(resolveModel('opus'), { alias: 'opus', model: 'claude-opus-5-5' });
  assert.deepEqual(resolveModel('sonnet'), { alias: 'sonnet', model: 'claude-sonnet-5-5' });
  assert.deepEqual(resolveModel('haiku'), { alias: 'haiku', model: 'claude-haiku-5-5' });
  assert.deepEqual(resolveModel('inherit'), { alias: 'inherit', model: null });
  assert.deepEqual(resolveModel(undefined), { alias: 'inherit', model: null });
  assert.deepEqual(resolveModel('claude-sonnet-5-5'), { alias: 'sonnet', model: 'claude-sonnet-5-5' });
  const root = fixture({ a: agent('a', 'fable') });
  try { assert.throws(() => buildManifest({ root, warn: quiet }), /D-10/); } finally { rmSync(root, { recursive: true, force: true }); }
});

test('name rules: required, must match the file, no duplicates; description and body required', () => {
  assert.throws(() => parseAgentFile('---\ndescription: d\n---\nx\n', '.claude/agents/a.md'), /name/);
  assert.throws(() => parseAgentFile(agent('b'), '.claude/agents/a.md'), /match the file name/);
  assert.throws(() => parseAgentFile('---\nname: a\n---\nx\n', '.claude/agents/a.md'), /description/);
  assert.throws(() => parseAgentFile('---\nname: a\ndescription: d\n---\n\n', '.claude/agents/a.md'), /no instructions/);
  assert.throws(() => parseAgentFile(agent('a', 'sonnet', 'effort: turbo\n'), '.claude/agents/a.md'), /effort/);
  assert.throws(() => parseAgentFile(`---\nname: a\ndescription: d\n---\n${'x'.repeat(CAPS.instructionsChars + 1)}`, '.claude/agents/a.md'), /cap/);
  const root = fixture({ a: agent('a') });
  mkdirSync(join(root, '.claude', 'agents', 'sub'));
  writeFileSync(join(root, '.claude', 'agents', 'sub', 'a.md'), agent('a'));
  try { assert.throws(() => buildManifest({ root, warn: quiet }), /duplicate agent name a/); } finally { rmSync(root, { recursive: true, force: true }); }
});

test('brains table supplies display name and personality; knowledge is ordered, titled and capped', () => {
  const brains = '## Build team\n\n| Agent | Team | Name | Model | Why | Personality | Knowledge |\n|---|---|---|---|---|---|---|\n' +
    '| `a` | build | Ada | sonnet | Because. | Calm and exact. | [x](y) |\n\n## Diagnostic crew\n| `zz` | crew | No | haiku | x | y | z |\n';
  const big = 'y'.repeat(CAPS.knowledgeFileChars + 1);
  const root = fixture({ a: agent('a') }, {
    brains,
    knowledge: {
      'a/README.md': '# Knowledge: a\n', 'a/docs/one.md': '# One\nhello </knowledge_file> trick\n',
      'a/examples/01-x.mjs': '// 01-x.mjs: does x\nexport {}\n', 'a/examples/big.md': big, 'a/examples/img.png': 'PNG',
    },
  });
  try {
    const { server, public: pub } = buildManifest({ root, warn: quiet });
    const p = pub.agents[0];
    assert.equal(p.displayName, 'Ada');
    assert.equal(p.personality, 'Calm and exact.');
    assert.deepEqual(p.knowledge.files.map((f) => [f.path, f.kind, f.included]), [
      ['knowledge/a/README.md', 'readme', true], ['knowledge/a/docs/one.md', 'doc', true],
      ['knowledge/a/examples/01-x.mjs', 'example', true], ['knowledge/a/examples/big.md', 'example', false],
      ['knowledge/a/examples/img.png', 'example', false],
    ]);
    assert.equal(p.knowledge.files[2].title, '01-x.mjs: does x');
    assert.equal(p.knowledge.truncated, true);
    const text = server.agents[0].knowledgeText;
    assert.ok(text.indexOf('README.md') < text.indexOf('docs/one.md'));
    assert.match(text, /<knowledge_omitted>[\s\S]*big\.md/);
    assert.doesNotMatch(text.replace(/<\/knowledge_file>\n\n|<\/knowledge_file>$/g, ''), /hello <\/knowledge_file>/);
    assert.equal(parseBrains(brains).has('zz'), false); // crew rows are not build agents
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('team.public.json (Meet the Crew, public) has only the allowed fields and none of any agent body text', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const { team, server, public: consolePublic } = buildManifest({ root: ROOT, warn: quiet });
  assert.equal(team.agents.length, server.agents.length);
  for (const a of team.agents) {
    assert.deepEqual(Object.keys(a).sort(), ['id', 'knowledge', 'model', 'name', 'personality', 'title']);
    assert.deepEqual(Object.keys(a.knowledge).sort(), ['exampleCount', 'noteCount']);
    assert.ok(['opus', 'sonnet', 'haiku', 'inherit'].includes(a.model));
    assert.ok(Number.isInteger(a.knowledge.noteCount) && Number.isInteger(a.knowledge.exampleCount));
  }
  assert.equal(team.agents.find((a) => a.id === 'agent-console-engineer').name, 'Ezra');
  const titles = Object.fromEntries(team.agents.map((a) => [a.id, a.title]));
  assert.equal(titles['ui-designer-apple-liquid-glass'], 'UI designer');
  assert.equal(titles['ux-designer-apple-hig'], 'UX designer');
  assert.equal(titles['qa-engineer'], 'QA engineer');
  assert.equal(titles['agent-console-engineer'], 'Agent console engineer');
  // The console's agents.public.json uses the same titles as the public team file.
  for (const a of consolePublic.agents) assert.equal(a.title, titles[a.name], a.name);
  const text = JSON.stringify(team);
  assert.doesNotMatch(text, /fable|mythos|claude-[a-z]+-\d|knowledge\/|\.claude\/|<knowledge_file|## /i);
  // No line of any agent body (instructions) appears in the public file.
  const bodies = readdirSync(join(ROOT, '.claude', 'agents')).map((f) => splitFrontmatter(readFileSync(join(ROOT, '.claude', 'agents', f), 'utf8')).body);
  for (const body of bodies) {
    for (const line of body.split('\n').map((l) => l.trim()).filter((l) => l.length >= 30)) {
      assert.ok(!text.includes(JSON.stringify(line).slice(1, -1)), `body line leaked: ${line.slice(0, 60)}`);
    }
  }
});
