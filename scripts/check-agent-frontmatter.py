# scripts/check-agent-frontmatter.py: CI check for build-team agents and skills (D-10, D-25). Copied from knowledge/meta-agent/examples/03-check-frontmatter.py.
# Why it's useful: `claude plugin validate` only catches YAML that doesn't parse. It does NOT flag frontmatter that
# starts below line 1, a missing `name`, `model: fable`, or an invalid `color` (all observed 2026-12-11, see README).
# This script checks those plus LumenAI's own rules (D-10 aliases, name = filename, skills exist, Agent only on the
# orchestrator, a ## Personality section, no disable-model-invocation on preloaded skills).
#
# Usage (needs PyYAML; run from the repo root, -I keeps the repo off Python's import path):
#   python3 -I scripts/check-agent-frontmatter.py --skills-dir .claude/skills .claude/agents/*.md .claude/skills/*/SKILL.md
# Exit code: 0 if every file passes, 1 otherwise.
#
# Verified: see knowledge/meta-agent/README.md ("How examples were verified").
import argparse
import pathlib
import sys

import yaml

ALLOWED_MODELS = {"opus", "sonnet", "haiku", "inherit"}  # D-10: never `fable`
COLORS = {"red", "blue", "green", "yellow", "purple", "orange", "pink", "cyan"}  # official list
EFFORTS = {"low", "medium", "high", "xhigh", "max"}
DESC_CAP = 1536  # skill listing cap for description + when_to_use


def read_frontmatter(path):
    text = path.read_text(encoding="utf-8")
    if not text.startswith("---\n"):
        return None, text, "frontmatter does not start on line 1 (Claude Code treats the file as documentation)"
    end = text.find("\n---", 4)
    if end == -1:
        return None, text, "no closing ---"
    try:
        data = yaml.safe_load(text[4:end]) or {}
    except yaml.YAMLError as err:
        return None, text, "YAML does not parse: " + str(err).splitlines()[0]
    if not isinstance(data, dict):
        return None, text, "frontmatter is not a mapping"
    return data, text[end + 4:], None


def tools_list(value):
    if value is None:
        return []
    if isinstance(value, list):
        return [str(v).strip() for v in value]
    return [t.strip() for t in str(value).split(",") if t.strip()]


def check_agent(path, data, body, skills_dir):
    problems = []
    for field in ("name", "description"):
        if not data.get(field):
            problems.append(f"missing required `{field}`")
    name = data.get("name")
    if name and name != path.stem:
        problems.append(f"name `{name}` != filename `{path.stem}` (repo convention)")
    if name and (":" in name or name.startswith("-") or len(name) > 256):
        problems.append("name has `:`, starts with `-` or is over 256 chars")
    if "model" in data and data["model"] not in ALLOWED_MODELS:
        problems.append(f"model `{data['model']}` not allowed; use opus, sonnet, haiku or inherit (D-10)")
    if "color" in data and data["color"] not in COLORS:
        problems.append(f"color `{data['color']}` is not one of {sorted(COLORS)}")
    if "effort" in data and data["effort"] not in EFFORTS:
        problems.append(f"effort `{data['effort']}` is not one of {sorted(EFFORTS)}")
    tools = tools_list(data.get("tools"))
    if any(t == "Agent" or t.startswith("Agent(") for t in tools) and name != "orchestrator":
        problems.append("only the orchestrator may list Agent in tools")
    if "SendMessage" in tools:
        problems.append("SendMessage lets an expert message siblings; handoffs go through the orchestrator")
    skills = data.get("skills") or []
    if len(skills) > 32:
        problems.append("more than 32 skills (only the first 32 preload)")
    if skills_dir:
        for skill in skills:
            if not (skills_dir / skill / "SKILL.md").is_file():
                problems.append(f"skill `{skill}` has no {skills_dir}/{skill}/SKILL.md")
    if "## Personality" not in body:
        problems.append("no `## Personality` section (the Agent Console shows it)")
    return problems


def check_skill(path, data):
    problems = []
    if data.get("name") and data["name"] != path.parent.name:
        problems.append(f"name `{data['name']}` != folder `{path.parent.name}`")
    desc = str(data.get("description", "")) + str(data.get("when_to_use", ""))
    if not desc:
        problems.append("no description (Claude can't tell when to use it)")
    if len(desc) > DESC_CAP:
        problems.append(f"description + when_to_use is {len(desc)} chars (> {DESC_CAP}, truncated in the listing)")
    if "<" in desc or ">" in desc:
        problems.append("angle brackets in description display as &lt; &gt;")
    if str(data.get("disable-model-invocation", "")).lower() in ("true", "yes", "on", "1"):
        problems.append("disable-model-invocation: true blocks preloading into agents")
    return problems


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--skills-dir", type=pathlib.Path)
    parser.add_argument("files", nargs="+", type=pathlib.Path)
    args = parser.parse_args()
    failed = 0
    for path in args.files:
        data, body, err = read_frontmatter(path)
        if err:
            problems = [err]
        elif path.name == "SKILL.md":
            problems = check_skill(path, data)
        else:
            problems = check_agent(path, data, body, args.skills_dir)
        print(f"{'OK  ' if not problems else 'FAIL'} {path}")
        for p in problems:
            print(f"     - {p}")
        failed += bool(problems)
    print(f"{len(args.files) - failed} passed, {failed} failed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
