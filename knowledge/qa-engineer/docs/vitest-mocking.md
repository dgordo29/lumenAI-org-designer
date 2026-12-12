# Vitest mocking (vi.fn, vi.mock, vi.spyOn, time, globals, env)
Source: https://vitest.dev/guide/mocking
Retrieved: 2026-12-11

## The `vi` helper
Import from `vitest` (`import { vi, expect, it, beforeEach } from 'vitest'`), or use it as a global
when `globals` is enabled. The guide links sub-guides for classes, dates, file system, functions,
globals, modules, requests and timers.

**Always clear or restore mocks between tests** (see `mockReset`/`restoreAllMocks`), or state leaks
from one test into the next.

## Cheat sheet (from the guide)
| Goal | How |
|---|---|
| Mock an exported function | `vi.mock('./example.js', () => ({ method: vi.fn() }))` – **hoisted** above imports |
| Spy instead | `import * as exports from './example.js'; vi.spyOn(exports, 'method').mockImplementation(() => {})` |
| Mock an exported variable | `vi.spyOn(exports, 'getter', 'get').mockReturnValue('mocked')` |
| Mock a class | `vi.mock(import('./example.js'), () => ({ SomeClass: vi.fn(class { someMethod = vi.fn() }) }))` |
| Partial module mock | `vi.mock(import('./x.js'), async (importOriginal) => ({ ...(await importOriginal()), mocked: vi.fn() }))` – only mocks **external** access; internal calls inside the module still hit the original |
| Same object every call | cache the returned object inside the `vi.mock` factory |
| Mock the date | `vi.setSystemTime(new Date(2022, 0, 1))`; also affects `Temporal.Now`; **not reset automatically**; restore with `vi.useRealTimers()`. `vi.useFakeTimers()` also changes `Date` |
| Mock a global | `vi.stubGlobal('__VERSION__', '1.0.0')`; reset with `vi.unstubAllGlobals()` or config `unstubGlobals: true` |
| Mock env | `vi.stubEnv('VITE_ENV', 'staging')`; auto-restore with config `unstubEnvs: true` or `vi.unstubAllEnvs()` |

`vi.spyOn` on module exports does not work in Browser Mode (see the guide's limitations).

## What this means for LumenAI
- Unit tests (~60% of the pyramid, docs/07) run in Node with Vitest. Prefer **dependency injection**
  over module mocks for our own code: pass a Blobs-like store fake (`get`/`setJSON` with
  `onlyIfMatch`/`onlyIfNew`) and a fake Claude client into handlers. Use `vi.mock` only for third-party
  modules such as `@netlify/blobs` or `@anthropic-ai/sdk` when injection isn't possible.
- Quota tests (D-11): use `vi.setSystemTime()` to pin 23:59:59 vs 00:00:00 **America/New_York** and DST
  transition days; call `vi.useRealTimers()` in `afterEach`, because system time is not reset for you.
- Env-driven caps (`GLOBAL_DAILY_RUNS`, `DIAG_DAILY_SPEND_CAP_USD`, `DIAG_MONTHLY_SPEND_CAP_USD`, `CONSOLE_*_SPEND_CAP_USD`, D-42): set with `vi.stubEnv` and enable
  `unstubEnvs: true` so one test can't change another's cap.
- HTTP to BLS/GitHub/Supabase in integration tests: the guide's "Mocking Requests" sub-guide (not
  fetched here) covers this; docs/07 plans MSW. CI never makes real upstream calls.
- `economics.ts` needs no mocks at all: it is pure. If a cost test needs a mock, the function is
  doing I/O and the design is wrong (see software-architect example 03).
