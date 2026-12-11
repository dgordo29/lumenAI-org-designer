#!/usr/bin/env bash
# scripts/netlify-ignore.sh: Netlify `ignore` command (D-17).
# Netlify runs it before every build: exit 0 = skip the build, exit 1 = build.
# Skips only when every file changed since the last deployed commit is under docs/, knowledge/,
# .claude/ or crew/. Builds whenever it can't tell (first deploy, unknown or equal refs, git error).
# Note: crew/ and .claude/agents/ changes then go live with the next deploy that touches other files,
# or a manual "Trigger deploy" in the Netlify UI. Builds started by a build hook are never ignored.
set -u
base="${CACHED_COMMIT_REF:-}"
head="${COMMIT_REF:-HEAD}"
if [ -z "$base" ] || [ "$base" = "$head" ] || ! git cat-file -e "${base}^{commit}" 2>/dev/null; then
  echo "netlify-ignore: no usable previous commit; building"; exit 1
fi
if ! changed="$(git diff --name-only "$base" "$head" --)"; then
  echo "netlify-ignore: git diff failed; building"; exit 1
fi
while IFS= read -r f; do
  [ -z "$f" ] && continue
  case "$f" in
    docs/*|knowledge/*|.claude/*|crew/*) ;;
    *) echo "netlify-ignore: $f changed; building"; exit 1 ;;
  esac
done <<< "$changed"
echo "netlify-ignore: only docs/, knowledge/, .claude/ or crew/ changed; skipping build"
exit 0
