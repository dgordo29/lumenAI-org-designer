import { describe, expect, it } from 'vitest';
import {
  claimRun, easternDay, finishRun, nextEasternMidnight, parseLimit, readLimits, refundRun, type RpcClient,
} from '../../netlify/functions/_lib/runs-ledger.js';

const UID = '11111111-2222-4333-8444-555555555555';
type Reply = { data: unknown; error: { code?: string; message?: string } | null };
function fake(reply: Reply | (() => Reply), calls: Array<[string, Record<string, unknown>]> = []): RpcClient {
  return { rpc: async (fn, args) => { calls.push([fn, args]); return typeof reply === 'function' ? reply() : reply; } };
}
const ok = (over = {}): Reply => ({ data: [{ allowed: true, reason: 'ok', user_runs: 1, global_runs: 4, run_day: '2026-12-12', ...over }], error: null });
const env = { USER_DAILY_RUNS: '3', GLOBAL_DAILY_RUNS: '15' };
const now = new Date('2026-12-12T15:00:00Z');

describe('limits parsing (fail closed)', () => {
  it('uses defaults when unset and parses integers', () => {
    expect(readLimits({})).toEqual({ user: 3, global: 15 });
    expect(readLimits({ USER_DAILY_RUNS: ' 5 ', GLOBAL_DAILY_RUNS: '20' })).toEqual({ user: 5, global: 20 });
    expect(readLimits({ USER_DAILY_RUNS: '0' })).toEqual({ user: 0, global: 15 });
  });
  it.each(['abc', 'NaN', '-1', '3.5', '1e3', '0x10', 'Infinity', '3 runs', '99999999'])('rejects %s', (v) => {
    expect(parseLimit(v, 3)).toBeNull();
    expect(readLimits({ USER_DAILY_RUNS: v })).toBeNull();
    expect(readLimits({ GLOBAL_DAILY_RUNS: v })).toBeNull();
  });
});

describe('claimRun', () => {
  it('allows and returns counts, limits, day and reset time; sends parsed integer limits', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    const r = await claimRun(UID, 'run-1', { client: fake(ok(), calls), env, now });
    expect(r).toMatchObject({ allowed: true, reason: 'ok', userRuns: 1, globalRuns: 4, limits: { user: 3, global: 15 }, runDay: '2026-12-12' });
    expect(r.resetsAt).toBe('2026-12-13T05:00:00.000Z');
    expect(calls).toEqual([['claim_diagnostic_run', { p_user_id: UID, p_run_id: 'run-1', p_user_limit: 3, p_global_limit: 15 }]]);
  });
  it('refuses at the user and global limits', async () => {
    const u = await claimRun(UID, 'r', { client: fake(ok({ allowed: false, reason: 'user_daily_limit', user_runs: 3 })), env, now });
    expect(u).toMatchObject({ allowed: false, reason: 'user_daily_limit', userRuns: 3 });
    const g = await claimRun(UID, 'r', { client: fake(ok({ allowed: false, reason: 'global_daily_limit', global_runs: 15 })), env, now });
    expect(g).toMatchObject({ allowed: false, reason: 'global_daily_limit', globalRuns: 15 });
  });
  it('23505 means already claimed, not allowed', async () => {
    const r = await claimRun(UID, 'r', { client: fake({ data: null, error: { code: '23505' } }), env, now });
    expect(r).toMatchObject({ allowed: false, reason: 'already_claimed' });
  });
  it('22023 and 55000 are refusals', async () => {
    for (const code of ['22023', '55000']) {
      expect(await claimRun(UID, 'r', { client: fake({ data: null, error: { code } }), env, now })).toMatchObject({ allowed: false, reason: 'ledger_refused' });
    }
  });
  it('any other database error or a thrown call is a refusal', async () => {
    expect(await claimRun(UID, 'r', { client: fake({ data: null, error: { code: '42501' } }), env, now })).toMatchObject({ allowed: false, reason: 'ledger_unavailable' });
    const boom: RpcClient = { rpc: async () => { throw new Error('network'); } };
    expect(await claimRun(UID, 'r', { client: boom, env, now })).toMatchObject({ allowed: false, reason: 'ledger_unavailable' });
  });
  it('a NaN or bad limit env refuses without calling the database', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    for (const bad of [{ USER_DAILY_RUNS: 'NaN' }, { GLOBAL_DAILY_RUNS: '-2' }, { USER_DAILY_RUNS: '' + 'x' }]) {
      expect(await claimRun(UID, 'r', { client: fake(ok(), calls), env: bad, now })).toMatchObject({ allowed: false, reason: 'bad_config', limits: null });
    }
    expect(calls).toHaveLength(0);
  });
  it('never allows on a malformed answer (null, empty, contradictory, wrong types)', async () => {
    for (const data of [null, [], {}, [{ allowed: 'true', reason: 'ok' }], [{ allowed: true, reason: 'mystery' }], [{ allowed: true, reason: 'user_daily_limit' }], [{ allowed: false, reason: 'ok' }]]) {
      const r = await claimRun(UID, 'r', { client: fake({ data, error: null }), env, now });
      expect(r.allowed).toBe(false);
    }
  });
  it('missing secret key config is a refusal, not an exception', async () => {
    const saved = process.env.SUPABASE_SECRET_KEY;
    delete process.env.SUPABASE_SECRET_KEY;
    try { expect(await claimRun(UID, 'r', { env, now })).toMatchObject({ allowed: false, reason: 'ledger_unavailable' }); }
    finally { if (saved !== undefined) process.env.SUPABASE_SECRET_KEY = saved; }
  });
});

describe('finishRun and refundRun', () => {
  it('return true only when the database says so', async () => {
    expect(await finishRun('r', 'succeeded', fake({ data: true, error: null }))).toBe(true);
    expect(await finishRun('r', 'failed', fake({ data: false, error: null }))).toBe(false);
    expect(await refundRun('r', fake({ data: true, error: null }))).toBe(true);
    expect(await refundRun('r', fake({ data: null, error: { code: '42501' } }))).toBe(false);
  });
  it('send the right function and arguments; throwing is false', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    await finishRun('r1', 'failed', fake({ data: true, error: null }, calls));
    await refundRun('r2', fake({ data: true, error: null }, calls));
    expect(calls).toEqual([['finish_diagnostic_run', { p_run_id: 'r1', p_status: 'failed' }], ['refund_diagnostic_run', { p_run_id: 'r2' }]]);
    const boom: RpcClient = { rpc: async () => { throw new Error('x'); } };
    expect(await refundRun('r', boom)).toBe(false);
  });
});

describe('Eastern reset time', () => {
  it('is 05:00Z in winter (EST) and 04:00Z in summer (EDT)', () => {
    expect(nextEasternMidnight(new Date('2026-12-12T15:00:00Z')).toISOString()).toBe('2026-12-13T05:00:00.000Z');
    expect(nextEasternMidnight(new Date('2026-07-01T15:00:00Z')).toISOString()).toBe('2026-07-02T04:00:00.000Z');
  });
  it('handles the DST change days (spring forward 2026-03-08, fall back 2026-11-01)', () => {
    expect(nextEasternMidnight(new Date('2026-03-08T12:00:00Z')).toISOString()).toBe('2026-03-09T04:00:00.000Z');
    expect(nextEasternMidnight(new Date('2026-03-07T12:00:00Z')).toISOString()).toBe('2026-03-08T05:00:00.000Z');
    expect(nextEasternMidnight(new Date('2026-11-01T12:00:00Z')).toISOString()).toBe('2026-11-02T05:00:00.000Z');
  });
  it('rolls the Eastern day at local midnight, not UTC midnight', () => {
    expect(easternDay(new Date('2026-12-13T04:59:59Z'))).toBe('2026-12-12');
    expect(easternDay(new Date('2026-12-13T05:00:00Z'))).toBe('2026-12-13');
  });
});
