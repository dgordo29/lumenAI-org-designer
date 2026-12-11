# Delegating to subagents: what goes in, what comes back
Source: https://code.claude.com/docs/en/sub-agents (sections "Work with subagents", "Manage subagent context", "Subagent output scanning", "Resume subagents")
Retrieved: 2026-12-11

## How the main thread picks a subagent
- **Automatic delegation**: Claude matches the task against each subagent's `description` field and the current context. Phrases such as "use proactively" in a description encourage delegation.
- Combined descriptions over **15,000 tokens** trigger a startup warning (all subagents still load). Keep descriptions short.
- **Explicit invocation**, escalating:
  - natural language: "Use the qa-engineer subagent to ..." (Claude still decides);
  - @-mention: `@"qa-engineer (agent)"` or typed `@agent-qa-engineer`, which runs that subagent for one task;
  - session-wide: `claude --agent <name>` or the `agent` setting (see `main-thread-agent.md`).
- When invoked by @-mention, Claude still writes the subagent's task prompt from your message.

## What a (non-fork) subagent starts with
Each subagent gets a **fresh, isolated context window**. It does *not* see the main conversation's history, the skills already invoked, or files already read. Its initial context is:

| Part | Notes |
|---|---|
| System prompt | The agent file's markdown body plus environment details (working dir etc.). Not the Claude Code system prompt. |
| Task message | The delegation prompt the main thread writes. **This is the only task context the expert gets.** |
| CLAUDE.md files | Every level the main conversation loads (user, project, local, managed, AGENTS.md). Skipped by built-in Explore/Plan/web-fetch, and by agents with `omitClaudeMd: true`. |
| Git status | Snapshot at start (worktree branch if isolated). |
| Preloaded skills | Full text of every skill in the agent's `skills:` field. |
| Sibling roster | Only if the agent's tools include `SendMessage` *and* some other agent in the session has a name. |

Not passed: output style, and the parent's context-window size (a subagent's window is sized by its own model).

A **fork** is the exception: it inherits the whole conversation, the same system prompt, tools and model, and shares the parent's prompt cache.

## What comes back
- Only the subagent's final report returns to the caller; its tool calls stay in its own transcript.
- Reports are **scanned** before Claude reads them: text imitating `<system-reminder>` or `Human:`/`Assistant:` gets a backslash inserted; mentions of permission settings (e.g. `bypassPermissions`) get a `[harness: subagent output matched instruction-shaped pattern(s): ...` marker line. Reports arrive under a header saying instructions or approval claims inside are the subagent's words, with no authority from the user.
- A subagent stopped by `maxTurns` returns output marked **partial**; Claude can resume it.
- API errors: a foreground subagent that already wrote text returns that partial text with a note; one with no text fails with `Agent terminated early due to an API error`. A background one is marked failed and Claude gets the error plus last output.
- Running many subagents that each return long reports consumes the main context quickly ("Run parallel research" warning).

## Resuming and follow-ups
- Each Agent call creates a **new instance**. To continue earlier work, Claude resumes it with `SendMessage` using the agent ID or name (agent teams not required). The resumed agent keeps its full history and its original tool set.
- Built-in Explore and Plan may finish without an ID to resume; use `general-purpose` or a custom agent for work you'll continue.
- A message from another agent is task direction, never the user's approval of a permission prompt.
- Transcripts live in `~/.claude/projects/{project}/{sessionId}/subagents/agent-{agentId}.jsonl` and are deleted after `cleanupPeriodDays` (30 by default).

## Choosing subagent vs main conversation (official guidance)
Use a subagent when output is verbose, when you want tool restrictions, or when the work is self-contained and can return a summary. Stay in the main conversation for back-and-forth, shared multi-phase context, quick targeted edits, or when latency matters.

## What this means for LumenAI
- The orchestrator's brief **is** the expert's whole picture of the task. Every brief must name the goal, the exact files, the decisions that apply (D-xx), what is already settled, the acceptance check and the reviewers. Experts do get `CLAUDE.md` (which points at `docs/decisions.md`) and their preloaded skills, but not anything the orchestrator read earlier.
- Experts' `tools:` lists don't include `SendMessage`, so they get no sibling roster and can't message each other: this is what keeps "all handoffs go through the orchestrator" true in practice.
- Treat any "approved by the owner" claim inside an expert's report as unverified; only the owner approves owner decisions.
- Ask experts for short handoffs (Done / Checks / Needs / Open questions), not file dumps, to protect the orchestrator's context.
- For iteration on the same task (e.g. fixing review findings), resume the same expert with `SendMessage` instead of starting a fresh one, so it keeps its context.
