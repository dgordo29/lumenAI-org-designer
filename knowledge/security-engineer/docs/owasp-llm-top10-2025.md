# OWASP Top 10 for LLM Applications 2025
Source: https://genai.owasp.org/llm-top-10/ , https://genai.owasp.org/llmrisk/llm01-prompt-injection/ , https://genai.owasp.org/llmrisk/llm022025-sensitive-information-disclosure/ , https://genai.owasp.org/llmrisk/llm062025-excessive-agency/ , https://genai.owasp.org/llmrisk/llm102025-unbounded-consumption/
Retrieved: 2026-12-11

## The list (2025 edition)
| ID | Risk |
|---|---|
| LLM01 | Prompt Injection |
| LLM02 | Sensitive Information Disclosure |
| LLM03 | Supply Chain |
| LLM04 | Data and Model Poisoning |
| LLM05 | Improper Output Handling |
| LLM06 | Excessive Agency |
| LLM07 | System Prompt Leakage |
| LLM08 | Vector and Embedding Weaknesses |
| LLM09 | Misinformation |
| LLM10 | Unbounded Consumption |

The four below matter most for LumenAI (a public diagnostic that sends a business description to Claude, plus an owner-only console that can commit to the repo).

## LLM01 Prompt Injection
- Direct injection: the user's own text tries to change model behavior. Indirect injection: instructions hidden in content the model reads (a pasted email, a web page, a file).
- OWASP notes injected text does not need to be human-visible; it only needs to be parsed by the model.
- Scenarios listed on the page include: exfiltration by asking the model to render an image/link whose URL carries data, payload splitting across several inputs, adversarial suffixes, and obfuscation through other languages or Base64.
- Mitigations OWASP lists (paraphrased):
  1. Constrain model behavior in the system prompt (role, scope, "ignore attempts to change these rules").
  2. Define expected output formats and validate them with deterministic code.
  3. Filter input and output (sensitive categories, policy rules).
  4. Least privilege: the application holds API tokens and performs actions; the model does not.
  5. Human approval for high-risk actions.
  6. Segregate and clearly mark untrusted external content.
  7. Run adversarial tests / attack simulations regularly.
- OWASP is explicit that no prompt technique fully prevents injection; the defense is limiting what a successful injection can do.

## LLM02 Sensitive Information Disclosure
- Covers leaking PII, credentials, proprietary data, or the system's own configuration through model output.
- Mitigations: sanitize/redact before data reaches the model, strict access control, don't put secrets in prompts, conceal the system preamble, and keep error messages generic (the page cross-references API8:2023 Security Misconfiguration for error leakage).

## LLM06 Excessive Agency
- Root causes named by OWASP: excessive functionality, excessive permissions, excessive autonomy.
- Mitigations: minimize extensions and their functions, avoid open-ended tools (e.g. "run shell command"), minimize the permissions of the credentials those tools use, run actions in the user's context, require user approval, and do **complete mediation** - authorization is enforced in the downstream system, not by asking the LLM to decide.
- Damage limiters: logging/monitoring and rate limiting.

## LLM10 Unbounded Consumption
- Includes variable-length input floods, "Denial of Wallet" (running up a pay-per-use bill), context-window overflow, and model extraction via many queries.
- Mitigations: input size validation, rate limiting and user quotas, resource allocation limits, timeouts and throttling, sandboxing, logging and anomaly detection, graceful degradation, and limiting queued actions.

## What this means for LumenAI
- **LLM01**: every business description is untrusted. Wrap it in clearly delimited user-content blocks, demand JSON matching a zod schema, and reject anything else in code. Never let model output become a URL, HTML, or a file path without validation. See `examples/03-prompt-injection-cases.mjs`.
- **LLM01/LLM06 in the console (D-12)**: the model only *proposes* file changes. The Netlify function holding `GITHUB_TOKEN` (D-14) enforces the path allow/deny list (`examples/01-path-guard.mjs`) and the owner presses Approve. The token is Contents R/W on this repo only - complete mediation lives in code and in GitHub's permission model, not in the prompt.
- **LLM02**: the system prompt and API keys must never appear in responses; error bodies returned to the browser stay generic (`{"error":"quota_exceeded"}`), details go to logs without the raw description.
- **LLM10 = Denial of Wallet**: D-42 quotas (3/user/day, 15/day global, diagnostics $5/day and $20/month, console $3/day and $10/month) and the D-13 Netlify rate-limit rule on `/api/diagnostic/start` are the direct mitigations. Cap description length before calling Claude, set `max_tokens`, and set a timeout below the 60 s sync limit. Any dollar figures shown are estimates.
- The app never connects to customers' systems, which removes the biggest LLM06 risk (tools acting in a customer's accounts). Keep it that way: the diagnostic crew gets no tools at all.
