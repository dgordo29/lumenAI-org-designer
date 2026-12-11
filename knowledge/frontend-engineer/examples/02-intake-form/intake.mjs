/*
 * Example 2: "Describe your business" form logic: counter, validation, fetch with timeout/abort.
 *
 * What it shows, and why it's good:
 *  - Counts length the same way the browser's maxlength does (UTF-16 code units,
 *    i.e. String.length), so the counter, the native constraint and the server limit agree.
 *  - Validation returns plain-language messages (WAI forms tutorial: say how to fix it).
 *    Client checks are UX only; the Netlify Function re-validates (zod) and treats the
 *    text as untrusted input.
 *  - submitDescription(): AbortSignal.any([user cancel, AbortSignal.timeout]) and a
 *    discriminated result: ok | timeout | cancelled | network | http(status). HTTP errors
 *    (fetch resolves on 4xx/5xx) are mapped explicitly, incl. 401 and 429 (D-11).
 *  - fetch is injected so the logic is testable in Node without a browser.
 * Sources: knowledge/frontend-engineer/docs/forms-and-constraint-validation.md,
 *          fetch-abort-streaming.md
 * Verified: node --test intake.test.mjs -> 8 passed (real local HTTP server + Node 22 fetch);
 *   node verify-ui.mjs (Playwright 1.63 Chromium + axe-core 4.14.1, API mocked with page.route)
 *   -> 5 checks passed, 0 axe violations, 2026-12-11.
 */
export const MIN_CHARS = 80;
export const MAX_CHARS = 2000;

export const charCount = (text) => text.length; // UTF-16 code units, same as maxlength

export function counterText(text, max = MAX_CHARS) {
  const n = charCount(text);
  const left = max - n;
  const fmt = (x) => x.toLocaleString('en-US');
  return left >= 0 ? `${fmt(n)} of ${fmt(max)} characters` : `${fmt(-left)} characters over the limit`;
}

export function validateDescription(text) {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, message: 'Describe your business to run a diagnostic.' };
  if (charCount(trimmed) < MIN_CHARS) {
    return { ok: false, message: `Add a bit more detail: at least ${MIN_CHARS} characters (you have ${charCount(trimmed)}). Mention your team and your busiest tasks.` };
  }
  if (charCount(text) > MAX_CHARS) {
    return { ok: false, message: `Shorten your description to ${MAX_CHARS.toLocaleString('en-US')} characters or fewer.` };
  }
  return { ok: true, value: trimmed };
}

const HTTP_MESSAGES = {
  401: 'Your session ended. Sign in again to run a diagnostic.',
  413: 'That description is too long. Shorten it and try again.',
  429: 'You have used today\'s live diagnostics. Resets at midnight Eastern.',
};

export async function submitDescription({
  text, token, fetchImpl = fetch, timeoutMs = 15000, signal: userSignal, endpoint = '/api/diagnostic/start',
}) {
  const v = validateDescription(text);
  if (!v.ok) return { kind: 'invalid', message: v.message };
  const signals = [AbortSignal.timeout(timeoutMs)];
  if (userSignal) signals.push(userSignal);
  const signal = AbortSignal.any(signals);
  let res;
  try {
    res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ description: v.value }),
      signal,
    });
  } catch (err) {
    if (err?.name === 'TimeoutError') return { kind: 'timeout', message: 'This is taking too long. Check your connection and try again.' };
    if (err?.name === 'AbortError') return { kind: 'cancelled', message: 'Cancelled. Nothing was run.' };
    return { kind: 'network', message: 'Can\'t reach LumenAI right now. Check your connection and try again.' };
  }
  if (!res.ok) {
    return { kind: 'http', status: res.status, message: HTTP_MESSAGES[res.status] ?? 'Something went wrong on our side. Try again in a minute.' };
  }
  return { kind: 'ok', data: await res.json() };
}
