// D-50: only run STARTS are rate-limited. A full run's step calls (6 with step 1 split in two, D-49, up to 18
// with every retry) and its report reads must never hit a Netlify rate-limit rule, and nothing else between the
// browser and the function (redirects, the service worker, CSP) may answer or block a step call.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

const ROOT = path.resolve(__dirname, '../..');
const FN_DIR = path.join(ROOT, 'netlify/functions');

interface RateLimit { windowLimit: number; windowSize: number; aggregateBy: string[] }
interface FnConfig { path?: string | string[]; method?: string | string[]; rateLimit?: RateLimit }

async function functionConfigs(): Promise<Record<string, FnConfig>> {
  const out: Record<string, FnConfig> = {};
  for (const f of readdirSync(FN_DIR).filter((n) => n.endsWith('.mts'))) {
    const mod = (await import(path.join(FN_DIR, f))) as { config?: FnConfig };
    out[f.replace(/\.mts$/, '')] = mod.config ?? {};
  }
  return out;
}

/** Netlify's code-based rule as documented: path-scoped, counted per domain and IP over windowSize seconds. */
function edgeLimiter(configs: Record<string, FnConfig>) {
  const rules = Object.values(configs).filter((c) => c.rateLimit && typeof c.path === 'string')
    .map((c) => ({ path: c.path as string, ...c.rateLimit! }));
  const seen = new Map<string, number[]>(); // rule path + ip -> request times (s)
  return (req: { path: string; ip: string; t: number }): 'limited' | 'passed' => {
    let limited = false;
    for (const r of rules.filter((x) => x.path === req.path)) {
      const key = `${r.path}|${req.ip}`;
      const times = (seen.get(key) ?? []).filter((t) => req.t - t < r.windowSize);
      if (times.length >= r.windowLimit) limited = true;
      times.push(req.t);
      seen.set(key, times);
    }
    return limited ? 'limited' : 'passed';
  };
}

/** One run as the browser makes it: start, step 1 in two calls, steps 2-5, report reads; `tries` calls per call. */
function runRequests(ip: string, t0: number, tries = 1): Array<{ path: string; ip: string; t: number }> {
  const reqs = [{ path: '/api/diagnostic/start', ip, t: t0 }];
  let t = t0 + 1;
  for (const _part of ['1-inventory', '1-assessment', '2', '3', '4', '5']) {
    for (let i = 0; i < tries; i += 1) { reqs.push({ path: '/api/diagnostic/step', ip, t }); t += 2; }
    t += 8; // typical call time (D-49 estimates: 5-16 s)
  }
  reqs.push({ path: '/api/diagnostic/report', ip, t }, { path: '/api/diagnostic/report', ip, t: t + 1 });
  return reqs;
}

describe('rate limits apply to run starts only (D-50)', () => {
  test('only diagnostic-start and console-chat carry a rule (the Free plan allows 2); step and report have none', async () => {
    const configs = await functionConfigs();
    const limited = Object.entries(configs).filter(([, c]) => c.rateLimit).map(([n]) => n).sort();
    expect(limited).toEqual(['console-chat', 'diagnostic-start']);
    expect(configs['diagnostic-start']!.path).toBe('/api/diagnostic/start');
    expect(configs['diagnostic-step']!.path).toBe('/api/diagnostic/step');
    expect(configs['diagnostic-step']!.rateLimit).toBeUndefined();
    expect(configs['diagnostic-report']!.rateLimit).toBeUndefined();
  });

  test("a full run's step calls are never rate-limited, even with every retry and several runs from one IP", async () => {
    const limit = edgeLimiter(await functionConfigs());
    // Worst case from one IP inside one 3-minute window: 6 runs (two people behind one router, 3 each),
    // every step call tried 3 times (18 step calls a run).
    const all = Array.from({ length: 6 }, (_, i) => runRequests('203.0.113.7', i * 20, 3)).flat().sort((a, b) => a.t - b.t);
    const results = all.map((r) => ({ ...r, result: limit(r) }));
    const steps = results.filter((r) => r.path === '/api/diagnostic/step');
    expect(steps.length).toBe(6 * 18);
    expect(steps.filter((r) => r.result === 'limited')).toEqual([]);
    expect(results.filter((r) => r.path === '/api/diagnostic/report' && r.result === 'limited')).toEqual([]);
    // The start rule still works: the 6th start inside 180 s is the only thing blocked.
    expect(results.filter((r) => r.result === 'limited').map((r) => r.path)).toEqual(['/api/diagnostic/start']);
  });

  test('one normal run (1 start, 6 step calls, report reads) passes untouched', async () => {
    const limit = edgeLimiter(await functionConfigs());
    expect(runRequests('198.51.100.2', 0).map(limit).every((r) => r === 'passed')).toBe(true);
  });
});

describe('nothing between the browser and the step function answers or blocks a step call', () => {
  test('netlify.toml: no redirect touches /api and no redirect carries a rate limit; no _redirects file', () => {
    const toml = readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8');
    const froms = [...toml.matchAll(/^\s*from\s*=\s*"([^"]+)"/gm)].map((m) => m[1]!);
    expect(froms.length).toBeGreaterThan(0);
    for (const f of froms) expect(f.startsWith('/api') || f === '/*').toBe(false);
    expect(toml).not.toMatch(/rate_limit/);
    expect(existsSync(path.join(ROOT, 'site/_redirects'))).toBe(false);
  });

  test('the service worker leaves POST requests to the browser (no respondWith before the method check)', () => {
    const sw = readFileSync(path.join(ROOT, 'site/sw.js'), 'utf8');
    const handler = sw.slice(sw.indexOf("addEventListener('fetch'"));
    const methodCheck = handler.indexOf("if (request.method !== 'GET') return;");
    expect(methodCheck).toBeGreaterThan(0);
    expect(handler.indexOf('respondWith')).toBeGreaterThan(methodCheck);
  });

  test("CSP connect-src allows same-origin API calls ('self')", () => {
    const headers = readFileSync(path.join(ROOT, 'site/_headers'), 'utf8');
    const csp = headers.split('\n').find((l) => l.includes('Content-Security-Policy'))!;
    expect(csp).toMatch(/connect-src 'self'/);
  });
});
