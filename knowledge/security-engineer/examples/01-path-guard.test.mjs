// Tests for 01-path-guard.mjs. Run: node --test 01-path-guard.test.mjs
// Verified: node --test 01-path-guard.test.mjs -> 69 passed, 0 failed (Node v22.23.5), 2026-12-11 (re-run after the D-22 deny rules)
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPath, checkChangeSet } from "./01-path-guard.mjs";

const allowed = [
  "site/index.html", "site/css/app.css", "src/lib/economics.ts", "docs/07-notes.md",
  ".claude/agents/qa-engineer.md", ".claude/skills/netlify-blobs/SKILL.md", "crew/roles.json",
  "site/manifest.webmanifest", "site/icons/icon.svg",
  // D-22: words inside a name are not a secret file
  ".claude/skills/design-tokens/SKILL.md", ".claude/skills/secrets-least-privilege/SKILL.md",
  "docs/api-token-notes.md", "src/lib/tokenize.ts", "site/css/environment.css",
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
