// Tests for 01-path-guard.mjs. Run: node --test 01-path-guard.test.mjs
// Verified: node --test 01-path-guard.test.mjs -> 99 passed, 0 failed (Node v22.23.5), 2026-12-12 (re-run after adding the src/web/console denies, W3-03)
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPath, checkChangeSet, checkFrontmatterUnchanged, frontmatterBlock } from "./01-path-guard.mjs";

const allowed = [
  "site/index.html", "site/css/app.css", "src/ui/render-report.ts", "docs/07-notes.md",
  ".claude/agents/qa-engineer.md", ".claude/skills/netlify-blobs/SKILL.md", "crew/roles.json",
  "site/icons/icon.svg", "site/sample/report.json", "site/js/app.js",
  // D-22: words inside a name are not a secret file
  ".claude/skills/design-tokens/SKILL.md", ".claude/skills/secrets-least-privilege/SKILL.md",
  "docs/api-token-notes.md", "src/ui/tokenize.ts", "site/css/environment.css",
  // D-32 config rule matches whole tool-config names only
  "docs/config.md", "site/js/app-config.js", "site/data/config.json",
];
for (const p of allowed) test(`allows ${p}`, () => assert.equal(checkPath(p).ok, true));

const denied = {
  // traversal and normalization tricks
  "site/../netlify.toml": "dot_segment",
  "./site/index.html": "dot_segment",
  "site//index.html": "empty_segment",
  "/site/index.html": "absolute",
  "site/": "trailing_slash",
  "site\\..\\netlify.toml": "bad_characters",
  "C:/site/index.html": "bad_characters",
  "site/%2e%2e/netlify.toml": "bad_characters",
  "site/index.html\u0000.md": "bad_characters",
  "site/index\n.html": "bad_characters",
  "site/ind\u0435x.html": "bad_characters",       // Cyrillic e look-alike
  "site/cafe\u0301.md": "bad_characters",         // NFC turns this into U+00E9, still non-ASCII
  "site/.git/config": "git_dir",
  "": "empty",
  // deny-list wins even inside allowed trees
  "site/package.json": "denied_basename",
  ".claude/settings.json": "denied_prefix",
  ".claude/settings.local.json": "denied_prefix",
  ".claude/hooks/pre.sh": "denied_prefix",
  // case tricks against deny prefixes / basenames
  "Netlify/functions/start.mts": "denied_prefix",
  "NETLIFY.TOML": "denied_secret_file",
  ".GitHub/workflows/ci.yml": "denied_prefix",
  "scripts/fetch-wages.mjs": "denied_prefix",
  "package-lock.json": "denied_basename",
  // D-31/D-32 round three: enforcing code, console UI, PWA control files, tool configs
  "src/lib/economics.ts": "denied_prefix",
  "SRC/lib/Economics.ts": "denied_prefix",
  "src/lib/schemas/step1.ts": "denied_prefix",
  "netlify/functions/_lib/economics.ts": "denied_prefix",
  "netlify/functions/_lib/policy.ts": "denied_prefix",
  "site/console/index.html": "denied_prefix",
  "site/console/app.js": "denied_prefix",
  "src/web/console.ts": "denied_prefix",
  "src/web/lib/console/diff.ts": "denied_prefix",
  "site/sw.js": "denied_path",
  "site/manifest.webmanifest": "denied_path",
  "site/vite.config.ts": "denied_tool_config",
  "vite.config.mjs": "denied_tool_config",
  "src/eslint.config.js": "denied_tool_config",
  "site/postcss.config.cjs": "denied_tool_config",
  "src/.babelrc.json": "denied_tool_config",
  "site/.postcssrc.json": "denied_tool_config",
  "tsconfig.json": "denied_tool_config",
  "src/tsconfig.build.json": "denied_tool_config",
  "site/jsconfig.json": "denied_tool_config",
  "site/.browserslistrc": "denied_tool_config",
  // outside the allow-list or wrong extension
  "README.md": "not_in_allow_list",
  "CLAUDE.md": "not_in_allow_list",
  "data/wages-snapshot.json": "not_in_allow_list",
  "site/app.sh": "extension_not_allowed",
  "site/Makefile": "extension_not_allowed",
};
for (const [p, reason] of Object.entries(denied)) {
  test(`denies ${JSON.stringify(p)} (${reason})`, () => {
    const r = checkPath(p);
    assert.equal(r.ok, false);
    assert.equal(r.reason, reason);
  });
}

// D-22 secret-file deny rules: every category denies, anywhere in the tree, even
// inside allowed folders and even when the extension would otherwise be allowed.
const secretDenied = {
  "site/.env.local": "env_file", "src/.ENV": "env_file", ".env": "env_file", "docs/.env.production": "env_file",
  "src/certs/server.pem": "key_file", "site/tls.key": "key_file", "src/keys/id_ed25519": "key_file",
  "src/keys/id_rsa.pub": "key_file", "docs/release.p12": "key_file", "site/app.keystore": "key_file",
  "site/.npmrc": "token_file", "crew/token.json": "token_file", "crew/Credentials.json": "token_file",
  "docs/secrets.yaml": "token_file", "src/.git-credentials": "token_file", "site/github.token": "token_file",
  "site/_headers": "netlify_config", "site/_redirects": "netlify_config", "site/_HEADERS": "netlify_config",
  "netlify.toml": "netlify_config", ".netlify/state.json": "netlify_config", "site/.netlify/blobs.json": "netlify_config",
};
for (const [p, rule] of Object.entries(secretDenied)) {
  test(`D-22 denies ${p} (${rule})`, () => {
    const r = checkPath(p);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "denied_secret_file");
    assert.equal(r.rule, rule);
  });
}

test("D-22: names that only start like an env file are not env files", () => {
  // ".envrc" is not ".env" or ".env.*"; it is still refused, but by the extension allow-list.
  assert.equal(checkPath("site/.envrc").reason, "extension_not_allowed");
});

test("symlink and submodule modes are refused even for allowed paths", () => {
  assert.equal(checkPath("site/index.html", "120000").reason, "mode_not_regular_file");
  assert.equal(checkPath("site/vendor", "160000").reason, "mode_not_regular_file");
  assert.equal(checkPath("site/run.js", "100755").reason, "mode_not_regular_file");
});

test("non-string input is refused", () => {
  assert.equal(checkPath(undefined).ok, false);
  assert.equal(checkPath(["site/index.html"]).ok, false);
});

test("change set caps", () => {
  const f = (i, size = 10) => ({ path: `site/p${i}.html`, mode: "100644", content: "x".repeat(size) });
  assert.equal(checkChangeSet([f(1), f(2)]).ok, true);
  assert.equal(checkChangeSet(Array.from({ length: 21 }, (_, i) => f(i))).reason, "too_many_files");
  assert.equal(checkChangeSet([f(1, 200 * 1024 + 1)]).reason, "file_too_large");
  assert.equal(checkChangeSet(Array.from({ length: 6 }, (_, i) => f(i, 190 * 1024))).reason, "change_set_too_large");
  assert.equal(checkChangeSet([f(1), { ...f(1), path: "SITE/P1.html" }]).reason, "duplicate_path_case_insensitive");
  const bad = checkChangeSet([f(1), { path: "netlify.toml", mode: "100644", content: "" }]);
  assert.deepEqual(bad, { ok: false, reason: "denied_secret_file", rule: "netlify_config", path: "netlify.toml" });
  assert.equal(checkChangeSet([]).reason, "no_files");
});

test("D-22: design-tokens and secrets-least-privilege skills stay editable", () => {
  assert.deepEqual(checkPath(".claude/skills/design-tokens/SKILL.md"), { ok: true, path: ".claude/skills/design-tokens/SKILL.md" });
  assert.deepEqual(checkPath(".claude/skills/secrets-least-privilege/SKILL.md"), { ok: true, path: ".claude/skills/secrets-least-privilege/SKILL.md" });
});

// D-32: agent and skill files may change their body only.
const agent = "---\nname: qa-engineer\ndescription: QA\nmodel: sonnet\n---\nYou own quality.\n";
test("D-32: body-only edit of an agent file is allowed", () => {
  assert.equal(checkFrontmatterUnchanged(".claude/agents/qa-engineer.md", agent, agent.replace("You own quality.", "You own quality and tests.")).ok, true);
});
test("D-32: changing an agent's model, tools or skills is refused", () => {
  for (const changed of [agent.replace("model: sonnet", "model: opus"), agent.replace("description: QA\n", "description: QA\ntools: Bash\n")]) {
    assert.equal(checkFrontmatterUnchanged(".claude/agents/qa-engineer.md", agent, changed).reason, "frontmatter_changed");
  }
});
test("D-32: removing or unterminating the frontmatter is refused", () => {
  assert.equal(checkFrontmatterUnchanged(".claude/agents/qa-engineer.md", agent, "You own quality.\n").reason, "frontmatter_changed");
  assert.equal(checkFrontmatterUnchanged(".claude/agents/qa-engineer.md", agent, "---\nname: qa-engineer\nYou own quality.\n").reason, "frontmatter_changed");
  assert.equal(frontmatterBlock("---\nname: x\n"), null);
});
test("D-32: skill frontmatter is protected the same way, new agent/skill files are refused", () => {
  const skill = "---\nname: design-tokens\ndescription: Tokens\n---\nBody\n";
  assert.equal(checkFrontmatterUnchanged(".claude/skills/design-tokens/SKILL.md", skill, skill + "More.\n").ok, true);
  assert.equal(checkFrontmatterUnchanged(".claude/skills/design-tokens/SKILL.md", skill, skill.replace("Tokens", "Tokens; user-invocable")).reason, "frontmatter_changed");
  assert.equal(checkFrontmatterUnchanged(".claude/agents/new-agent.md", null, agent).reason, "body_only_tree_no_new_files");
});
test("D-32: files outside the body-only trees are not affected", () => {
  assert.equal(checkFrontmatterUnchanged("crew/01-process-archaeologist.md", "a", "b").ok, true);
});
