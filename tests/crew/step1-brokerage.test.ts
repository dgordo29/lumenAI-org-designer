// Step 1 (Process Archaeologist) validation on a realistic residential real estate brokerage, through the REAL runStep
// (stop_reason, JSON, bounds repair, zod, output guard, step-1 rules) with a scripted client: no live call.
// Regression for the live failure of 2026-12-14: a brokerage's long per-deal tasks (more than 480 minutes), a seventh
// open question and an assumption that applies to "all" made zod/rules reject step 1 on every attempt.
import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, test } from 'vitest';
import { CrewStepError, repairStep1Bounds, runStep, runStep1Assessment, runStep1Inventory } from '../../netlify/functions/_lib/crew/runner.ts';
import { memoryStore, recordedMessage, scriptedClient } from '../../netlify/functions/_lib/crew/replay.ts';
import { CREW_STEPS, NETLIFY_SYNC_LIMIT_MS, SDK_TIMEOUT_MS, STEP_FUNCTION_BUDGET_MS } from '../../netlify/functions/_lib/crew/config.ts';
import { RunInput, STEP1_TASKS_MAX, splitStep1 } from '../../netlify/functions/_lib/crew/schemas.ts';
import { readJson, specPrompts, staticData } from './helpers.ts';

interface Fx { input: { description: string; metroAreaCode: string; headcountHint: number }; step1: any }
const fx = readJson<Fx>('tests/fixtures/claude/brokerage-step1.json');
const usage = { input_tokens: 6100, output_tokens: 5400, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } as Anthropic.Usage;

async function run(output: unknown) {
  const store = memoryStore();
  store.putInput('run-brokerage', fx.input);
  const client = scriptedClient(() => recordedMessage(CREW_STEPS[1].model, output, { usage }));
  return runStep('run-brokerage', 1, { client, store, prompts: specPrompts(), data: staticData(), makeCanary: () => 'LMN-brokerage-canary' });
}
async function rejection(output: unknown): Promise<CrewStepError> {
  try { await run(output); } catch (e) { if (e instanceof CrewStepError) return e; throw e; }
  throw new Error('expected step 1 to be rejected');
}
const withSummary = (summary: string) => { const o = structuredClone(fx.step1); o.business.summary = summary; return o; };
const tasksOf = (o: any) => o.processes.flatMap((p: any) => p.tasks);

describe('step 1 on a real estate brokerage description', () => {
  test('the description is a valid run input (80 to 6,000 characters, a Tampa metro, 14 people)', () => {
    expect(RunInput.safeParse(fx.input).success).toBe(true);
    expect(fx.input.description).toMatch(/real estate sales and brokerage/i);
  });

  test('a realistic answer passes: long per-deal tasks, 7 open questions and an "all" assumption no longer fail the step', async () => {
    const r = await run(fx.step1);
    const tasks = tasksOf(r.output);
    expect(tasks).toHaveLength(16);
    expect(Math.max(...tasks.map((t: any) => t.minutesPerOccurrence))).toBe(480);
    // Same hours a month: 15 deals x 720 min = 22.5 blocks of 480 min; 0.5 onboardings x 600 min = 0.63 blocks (rounded).
    const coordinate = tasks.find((t: any) => t.id === 'T11');
    expect([coordinate.minutesPerOccurrence, coordinate.occurrencesPerMonth]).toEqual([480, 22.5]);
    expect(tasks.find((t: any) => t.id === 'T16').occurrencesPerMonth).toBe(0.63);
    expect(r.output.gaps).toHaveLength(6);
    expect(r.output.assumptions.find((a: any) => a.id === 'A4')!.appliesTo).toEqual([]);
    expect(r.output.business.metroAreaCode).toBe('0045300');
    expect(r.stopRun).toBe(false);
    // Every repair is said out loud in the report's notes, in plain words.
    expect(r.codeNotes.join(' ')).toMatch(/2 tasks take more than 8 hours/);
    expect(r.codeNotes.join(' ')).toMatch(/first 6 of 7 open questions/);
    expect(r.codeNotes.join(' ')).toMatch(/1 assumption reference/);
    // Brokerage vocabulary that is not money is fine: commission splits, list price, settlement statement, escrow.
    expect(JSON.stringify(r.output)).toMatch(/commission splits/);
  });

  test('the repair keeps total monthly hours and touches nothing that is already in range', () => {
    const { value, notes } = repairStep1Bounds(structuredClone(fx.step1));
    const before = tasksOf(fx.step1), after = tasksOf(value);
    for (let i = 0; i < before.length; i++) {
      const hoursBefore = before[i].occurrencesPerMonth * before[i].minutesPerOccurrence;
      const hoursAfter = after[i].occurrencesPerMonth * after[i].minutesPerOccurrence;
      expect(Math.abs(hoursAfter - hoursBefore)).toBeLessThanOrEqual(3); // rounding of occurrences to 2 decimals
      if (before[i].minutesPerOccurrence <= 480) expect(after[i]).toEqual(before[i]);
    }
    expect(notes).toHaveLength(2);
    expect(repairStep1Bounds('not an object')).toEqual({ value: 'not an object', notes: [] });
  });
});

describe('the real safety rules still hold on the same answer', () => {
  test('a money amount copied into the output is rejected (unsafe_output), and the reason names the field, not the amount', async () => {
    const e = await rejection(withSummary('A Tampa brokerage whose average home sells for $450,000.'));
    expect(e.code).toBe('unsafe_output');
    expect(e.retryable).toBe(true);
    expect(e.reason()).toContain('$.business.summary: money');
    expect(e.reason()).not.toContain('450');
  });

  test('a link, HTML or banned wording is rejected', async () => {
    expect((await rejection(withSummary('See www.example-brokerage.com for listings.'))).reason()).toContain('$.business.summary: url');
    expect((await rejection(withSummary('Agents use <b>Follow Up Boss</b>.'))).reason()).toContain('$.business.summary: html');
    expect((await rejection(withSummary('An agent could cut savings from the front desk.'))).reason()).toContain('banned_wording');
  });

  test('more than 20 tasks: the first 20 are kept with a code note; more than 10 processes still fails, with a reason built from limits', async () => {
    const big = structuredClone(fx.step1);
    const extra = (i: number) => ({ ...structuredClone(big.processes[0].tasks[0]), id: `T${100 + i}`, name: `Secret task name ${i}` });
    big.processes[0].tasks.push(...Array.from({ length: 30 }, (_, i) => extra(i)));
    const r = await run(big);
    expect(tasksOf(r.output)).toHaveLength(STEP1_TASKS_MAX);
    expect(r.codeNotes.join(' ')).toContain(`Only the first ${STEP1_TASKS_MAX} of 46 tasks are analysed.`);

    const many = structuredClone(fx.step1);
    many.processes = Array.from({ length: 11 }, (_, i) => ({ ...structuredClone(fx.step1.processes[0]), id: `P${i + 1}`, name: `Secret process ${i}`,
      tasks: [{ ...structuredClone(fx.step1.processes[0].tasks[0]), id: `T${i + 1}` }] }));
    const e = await rejection(many);
    expect(e.code).toBe('schema_violation');
    expect(e.reason()).toMatch(/processes: Too big: expected array to have <=10 items/);
    expect(e.reason()).not.toContain('Secret process');
  });

  test('truncation by max_tokens is reported with the token count of that call', async () => {
    const store = memoryStore();
    store.putInput('run-cut', fx.input);
    const client = scriptedClient(() => recordedMessage(CREW_STEPS[1].model, '{"schemaVersion":"2-inventory","business":{', { stop_reason: 'max_tokens', usage: { ...usage, output_tokens: 2500 } }));
    const e = await runStep('run-cut', 1, { client, store, prompts: specPrompts(), data: staticData() }).then(
      () => { throw new Error('expected max_tokens'); }, (x: unknown) => x as CrewStepError);
    expect(e.code).toBe('max_tokens');
    expect(e.reason()).toContain('at 2500 of 2500 output tokens');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// D-49: Netlify ends a synchronous function at 30 s. Live step 1 was killed at 30,000 ms before its call returned.
// ---------------------------------------------------------------------------------------------------------------------

/** Conservative token estimate for compact JSON (about 3.3 characters a token; 3 rounds the count up). */
const tokensOf = (v: unknown) => Math.ceil(JSON.stringify(v).length / 3);
/** Conservative output speed for Sonnet 5.5 (measured about 127 tokens a second), plus time to the first token. */
const SLOW_TOKENS_PER_SECOND = 100;
const FIRST_TOKEN_SECONDS = 3;
const secondsFor = (tokens: number) => tokens / SLOW_TOKENS_PER_SECOND + FIRST_TOKEN_SECONDS;

describe('step 1 output size on the brokerage (D-49)', () => {
  const { inventory, assessment } = splitStep1(fx.step1);

  test('as one answer it could not finish inside the 24 s call timeout: that is why step 1 is two calls', () => {
    expect(secondsFor(tokensOf(fx.step1))).toBeGreaterThan(SDK_TIMEOUT_MS / 1000);
  });

  test('each of the two answers fits its max_tokens and finishes inside the 24 s timeout, even at a slow 100 tokens a second', () => {
    const pin = CREW_STEPS[1];
    expect(tokensOf(inventory)).toBeLessThan(pin.maxTokens);
    expect(tokensOf(assessment)).toBeLessThan(pin.assessmentMaxTokens!);
    expect(secondsFor(tokensOf(inventory))).toBeLessThan(SDK_TIMEOUT_MS / 1000);
    expect(secondsFor(tokensOf(assessment))).toBeLessThan(SDK_TIMEOUT_MS / 1000);
    // max_tokens itself is sized so a full-length answer ends near the timeout at the measured speed, never far past it.
    expect(pin.maxTokens / 127 + 1).toBeLessThan(SDK_TIMEOUT_MS / 1000);
  });

  test('the timeouts nest: call 24 s < invocation budget 27 s < Netlify 30 s, and thinking is off on every step', () => {
    expect(SDK_TIMEOUT_MS).toBeLessThan(STEP_FUNCTION_BUDGET_MS);
    expect(STEP_FUNCTION_BUDGET_MS).toBeLessThanOrEqual(NETLIFY_SYNC_LIMIT_MS - 3_000);
    for (const pin of Object.values(CREW_STEPS)) {
      expect(pin.hardTimeoutMs).toBe(SDK_TIMEOUT_MS);
      expect(pin.thinking).toBe('none');
    }
  });

  test('the prompts ask for a short task list: at most 15 tasks and short texts', () => {
    const [list, assess] = [specPrompts()[1], specPrompts().assessment1];
    expect(list).toMatch(/at most 8 processes and 15 tasks/i);
    expect(list).toMatch(/under 100 characters/);
    expect(assess).toMatch(/at most 6\)/);
    expect(assess).toMatch(/at most 4\)/);
  });

  test('the two calls run separately and merge back into the same step 1 answer', async () => {
    const store = memoryStore();
    store.putInput('run-parts', fx.input);
    const client = scriptedClient(() => recordedMessage(CREW_STEPS[1].model, fx.step1, { usage }));
    const deps = { client, store, prompts: specPrompts(), data: staticData(), makeCanary: () => 'LMN-parts' };
    const a = await runStep1Inventory('run-parts', deps);
    expect(a.kind).toBe('inventory');
    if (a.kind !== 'inventory') return;
    expect(client.calls).toHaveLength(1);
    const b = await runStep1Assessment('run-parts', structuredClone(a.record), deps); // as read back from Blobs
    expect(client.calls).toHaveLength(2);
    const whole = await run(fx.step1);
    expect(b.output).toEqual(whole.output);
    expect(b.codeNotes).toEqual(whole.codeNotes);
  });
});

describe('step 1 timeout handling on the brokerage (D-49)', () => {
  test('a call that does not answer in time fails cleanly as STEP_TIMEOUT (retryable), not killed by the platform', async () => {
    const store = memoryStore();
    store.putInput('run-slow', fx.input);
    const client = scriptedClient(() => new Promise(() => {})); // never answers
    const t0 = Date.now();
    const e = await runStep1Inventory('run-slow', { client, store, prompts: specPrompts(), data: staticData(), timeoutMs: 60 })
      .then(() => { throw new Error('expected a timeout'); }, (x: unknown) => x as CrewStepError);
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(e).toBeInstanceOf(CrewStepError);
    expect(e.code).toBe('timeout');
    expect(e.reasonCode()).toBe('STEP_TIMEOUT');
    expect(e.retryable).toBe(true);
    expect(e.reason()).toContain('exceeded 60 ms');
    expect(client.calls[0]!.options).toMatchObject({ timeout: 60, maxRetries: 0 });
  });
});
