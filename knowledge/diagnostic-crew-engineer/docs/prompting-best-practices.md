# Prompting best practices for crew system prompts
Source: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices ,
https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-sonnet-5-5 ,
https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback
Retrieved: 2026-12-11

## General principles (apply to Sonnet 5.5 and Haiku 5.5)
- **Be clear and direct.** Treat Claude as "a brilliant but new employee who lacks context".
  Key test: would a colleague with minimal context follow the prompt? Be specific about output
  format and constraints; use numbered steps when order or completeness matters.
- **Give context / motivation.** Explaining why a rule exists ("read aloud by a TTS engine, so no
  ellipses") works better than a bare "NEVER …"; Claude generalizes from the reason.
- **Use examples.** Few-shot examples are "one of the most reliable ways to steer" format, tone
  and structure. Make them relevant, diverse (cover edge cases, avoid accidental patterns) and
  wrapped in `<example>` / `<examples>` tags so they aren't read as instructions.
- **Structure with XML tags.** Wrap each kind of content in its own tag (`<instructions>`,
  `<context>`, `<input>`), use consistent descriptive names, nest for hierarchy
  (`<documents><document index="n">…`).
- **Give a role** in the system prompt; even one sentence helps.
- **Long inputs (20K+ tokens):** put long data at the top, the question/instructions after it.
- Techniques that name a model were measured on that model; test them on your own evals first.

## Output and formatting
- Say what to do rather than what not to do; match prompt style to the output you want.
- Prefill on the last assistant turn is not supported from Claude 4.6 models on (400). Use
  structured outputs or direct instructions instead.
- To skip preambles: direct instruction, XML output tags, or structured outputs.

## Thinking and chaining
- Effort guides thinking depth but doesn't guarantee a token count; `max_tokens` is the hard
  ceiling on thinking + reply.
- Explicit prompt chaining (sequential calls) is still useful "when you need to inspect
  intermediate outputs or enforce a specific pipeline structure" — each step can be logged,
  evaluated or branched.
- Sonnet 5.5 + structured outputs on rule-applying tasks: add "Think the problem through before
  you answer." (see effort-and-thinking.md).

## Don't ask for reasoning in the output
- Prompts that ask the model to reproduce its reasoning (a `reasoning`/`thinking` JSON field, a
  `<thinking>` scratchpad, "show your full reasoning") can trigger `reasoning_extraction`
  refusals on Sonnet 5.5 and Haiku 5.5. Ask for a short explanation or the evidence instead.
  Examples in the prompt that show reasoning in tags can also trigger it.

## Sonnet 5.5 specifics worth knowing
- It can add unrequested extras at higher effort; a "stop when done, don't add what wasn't asked"
  instruction limits scope.
- Safeguard refusal categories and the limited server-side fallback: see
  stop-reasons-refusals-and-fallback.md.

## What this means for LumenAI
- The crew prompts already follow the core advice: one-sentence role, the product context
  ("scopes and recommends; never connects"), explicit limits (≤ 10 processes, ≤ 40 tasks…), and
  "Return only JSON matching the schema".
- **Untrusted input:** keep the business description inside `<business_description>` tags (step 1
  does), state in the system prompt that it is data written by the public, and neutralize any
  `</business_description>` inside the text before wrapping (see `wrapUntrusted()` in
  `examples/02-crew-step-runner.mjs`). Later steps should also wrap step outputs that echo user
  text (task names, systems mentioned) in their own tags, e.g. `<step1_output>`. Tags help Claude
  separate data from instructions; they are not a security boundary — server-side checks (zod,
  coverage checks, no tools, D-02) are the real defense.
- **Explain the why** for the rules that matter most: e.g. "Never write money amounts — code
  computes costs from official prices so figures stay consistent and labeled as estimates."
- **Examples:** a short `<example>` with 1–2 tasks/roles per step would steady formats (IDs,
  frequency enums), but use a non-property-management business so the model doesn't copy
  Bayside Keys into every run. Measure the token cost on the eval set.
- Keep `verdictReason` etc. as "one plain sentence"; don't add reasoning fields.
- No prefill anywhere (400 on current models).
