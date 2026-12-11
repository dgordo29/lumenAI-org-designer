# Hooks for coordinating subagents and teams
Source: https://code.claude.com/docs/en/hooks (events SubagentStart, SubagentStop, TaskCreated, TaskCompleted, Stop, TeammateIdle), https://code.claude.com/docs/en/sub-agents (section "Define hooks for subagents")
Retrieved: 2026-12-11

## Where hooks can live
- **Settings files** (`.claude/settings.json` etc.): session-wide; tool events (`PreToolUse`, `PostToolUse`) also fire for subagents' tool calls.
- **Agent frontmatter** `hooks:`: fire only while that agent is active, as a subagent or as the `--agent` main session. Need the workspace trust dialog accepted for the folder holding the agent file (parent-folder trust and `-p` don't count). In frontmatter, `Stop` is converted to `SubagentStop` at runtime. Ignored for plugin agents.

## SubagentStart
- Fires when Claude spawns a subagent, resumes one, and for each new message an in-process teammate handles.
- Matcher = agent type: the frontmatter `name` (not filename), built-in names like `Explore`, or `plugin:name` (anchor with `^...$`).
- Input adds `agent_id`, `agent_type`. **Can't block** creation, but can return `hookSpecificOutput.additionalContext` to inject text into the subagent's context before its first prompt.

## SubagentStop
- Fires when a subagent finishes responding. Same matcher values.
- Input adds `stop_hook_active`, `agent_id`, `agent_type`, `agent_transcript_path`, `last_assistant_message` (text of the final response), plus `background_tasks`/`session_crons` of the parent.
- If the subagent reported through `SubagentHandback`, the report is that tool's `tool_input.message` (catch it with a `PreToolUse`/`PostToolUse` hook on `SubagentHandback`); `last_assistant_message` is only its closing text.
- Can **keep the subagent working**: return `{"decision": "block", "reason": "..."}`, exit 2 with stderr, or `hookSpecificOutput.additionalContext` (with `hookEventName: "SubagentStop"`).
- Also fires for some internal agents (prompt suggestions, `/btw`) with `agent_type` = the session's `--agent` name or `""`; a matcher that names agent types doesn't match an empty type.
- To add context to the **parent** after a foreground subagent returns, use `PostToolUse` on the `Agent` tool.

## Team events (agent teams only)
| Event | Matchers | Block / feedback |
|---|---|---|
| `TaskCreated` | none | exit 2 or `{"decision":"block","reason":...}` deletes the task, returns the message as a tool error |
| `TaskCompleted` | none | exit 2 or block keeps the task open; fires on `TaskUpdate` completion and when a teammate ends a turn with in-progress tasks |
| `TeammateIdle` | none | exit 2 or block keeps the teammate working; `{"continue": false, "stopReason": ...}` lets it go idle |

## Stop decision control (shared with SubagentStop)
`decision: "block"` + required `reason`, or `additionalContext` for a non-error instruction. Structured-output turns can't be kept going.

## Example (settings.json), from the docs' pattern
```json
{
  "hooks": {
    "SubagentStop": [
      { "matcher": "qa-engineer", "hooks": [ { "type": "command", "command": "./scripts/check-handoff.sh" } ] }
    ]
  }
}
```

## What this means for LumenAI
- A `SubagentStop` hook could enforce the handoff format (reject a report missing **Done / Checks / Needs / Open questions**) and keep the expert working. It would read `last_assistant_message`; note the exception when an expert reports through `SubagentHandback`.
- A `SubagentStart` hook could inject a fixed reminder (e.g. "D-01..D-29 are fixed; no `fable` alias") into every expert, but CLAUDE.md already reaches every non-fork subagent, so this is optional.
- These would live in `.claude/settings.json`, which is on the Agent Console **deny-list** (D-12): only a human commit can add or change them, never the console. Adding hooks is a netlify/meta-agent task with security-engineer review, approved by the owner.
- Team events (`TaskCompleted`, `TeammateIdle`) are irrelevant while agent teams stay off.
