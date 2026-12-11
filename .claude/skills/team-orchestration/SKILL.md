---
name: team-orchestration
description: "Plan, split and sequence LumenAI work across the build team. Use when breaking a goal into tasks, choosing which expert does what, running experts in parallel, or routing a handoff."
user-invocable: false
---
# Team orchestration

- Read `CLAUDE.md`, `docs/decisions.md` and `docs/expert-roster.md` before planning.
- Break a goal into tasks small enough for one expert. Each task gets: owner agent, inputs (files, docs), expected output (files or a report), acceptance check, and reviewers.
- **Run independent tasks in parallel.** Launch every expert whose inputs are ready in the same turn. Serialize only real dependencies (for example, Wren's flow → Sable's visuals → frontend-engineer's build).
- **All handoffs go through the orchestrator.** Experts don't call each other. When an expert's output is another expert's input, the orchestrator passes it on with a short brief: goal, files, constraints, what is already settled.
- Enforce the review pairs in `docs/expert-roster.md` before anything merges. The qa-engineer signs off every release.
- Check every plan against the decision log. Anything that breaks a decision (D-01 to D-16) goes back to the owner as a question, not into the plan.
- Status reports to the owner: done, in progress, blocked (and on what), and decisions needed. Plain words, no internal IDs.
- Commit and push finished work to `main`. Never leave work only in a local file.
