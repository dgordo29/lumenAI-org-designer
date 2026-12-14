// Step 1 (Process Archaeologist) validation on a realistic residential real estate brokerage, through the REAL runStep
// (stop_reason, JSON, bounds repair, zod, output guard, step-1 rules) with a scripted client: no live call.
// Regression for the live failure of 2026-12-14: a brokerage's long per-deal tasks (more than 480 minutes), a seventh
// open question and an assumption that applies to "all" made zod/rules reject step 1 on every attempt.
import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, test } from 'vitest';
import { CrewStepError, repairStep1Bounds, runStep } from '../../netlify/functions/_lib/crew/runner.ts';
import { memoryStore, recordedMessage, scriptedClient } from '../../netlify/functions/_lib/crew/replay.ts';
import { CREW_STEPS } from '../../netlify/functions/_lib/crew/config.ts';
import { RunInput } from '../../netlify/functions/_lib/crew/schemas.ts';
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

  test('too many tasks still fails validation (schema_violation) with a reason built from limits, not text', async () => {
    const big = structuredClone(fx.step1);
    const extra = (i: number) => ({ ...structuredClone(big.processes[0].tasks[0]), id: `T${100 + i}`, name: `Secret task name ${i}` });
    big.processes[0].tasks.push(...Array.from({ length: 30 }, (_, i) => extra(i)));
    const e = await rejection(big);
    expect(e.code).toBe('schema_violation');
    expect(e.reason()).toContain('at most 40 tasks in total, got 46');
    expect(e.reason()).not.toContain('Secret task name');
  });

  test('truncation by max_tokens is reported with the token count', async () => {
    const store = memoryStore();
    store.putInput('run-cut', fx.input);
    const client = scriptedClient(() => recordedMessage(CREW_STEPS[1].model, '{"schemaVersion":"2","business":{', { stop_reason: 'max_tokens', usage: { ...usage, output_tokens: 8000 } }));
    const e = await runStep('run-cut', 1, { client, store, prompts: specPrompts(), data: staticData() }).then(
      () => { throw new Error('expected max_tokens'); }, (x: unknown) => x as CrewStepError);
    expect(e.code).toBe('max_tokens');
    expect(e.reason()).toContain('at 8000 of 8000 output tokens');
  });
});
