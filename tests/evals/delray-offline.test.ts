// Offline eval for the D-46 Delray Beach case (tests/evals/businesses/pm-delray-14.json).
// Grades the hand-written reference run (tests/fixtures/claude/pm-delray-14-reference.json) after it
// goes through the real runner and code rules, then mutates it to prove each check can fail.
// Live grading of real model runs uses the same checks.ts functions (nightly; not built yet).
import { describe, expect, test } from 'vitest';
import { replayRun, recordedMessage, scriptedClient, memoryStore } from '../../netlify/functions/_lib/crew/replay.ts';
import { runStep, CrewStepError } from '../../netlify/functions/_lib/crew/runner.ts';
import { decideMetro } from '../../netlify/functions/_lib/crew/catalog.ts';
import { CREW_STEPS } from '../../netlify/functions/_lib/crew/config.ts';
import type { StepNumber } from '../../netlify/functions/_lib/crew/schemas.ts';
import { grade, gradeCase, gradeVariant, type EvalRun } from './checks.ts';
import { delray, outputsOf, readJson, specPrompts, staticData } from '../crew/helpers.ts';

const CASE = readJson('tests/evals/businesses/pm-delray-14.json');
const fx = delray();
const data = staticData();
const mistake = (id: string) => CASE.mistakes.find((m: { id: string }) => m.id === id);
const variant = (id: string) => CASE.variants.find((v: { id: string }) => v.id === id);

async function replay(outputs = outputsOf(fx), input: unknown = fx.input) {
  const { results } = await replayRun({ runId: 'delray', input, outputs, deps: { prompts: specPrompts(), data, makeCanary: () => 'LMN-eval' } });
  return results;
}
async function processedRun(outputs = outputsOf(fx)): Promise<EvalRun> {
  const r = await replay(outputs);
  return { input: fx.input, catalog: data.catalog, steps: { 1: r[1]!.output, 2: r[2]!.output, 3: r[3]!.output, 4: r[4]!.output, 5: r[5]!.output } };
}
/** The raw (pre-rule) outputs, for mutations the code rules would reject or repair. */
const rawRun = (): EvalRun => ({ input: fx.input, catalog: data.catalog, steps: structuredClone(fx.steps) as unknown as EvalRun['steps'] });
const g = (id: string, run: EvalRun) => grade(mistake(id).check, run, CASE.regexFlags);

describe('the case file matches the fixture', () => {
  test('fixture input is the case description with the dropdown blank', () => {
    expect(fx.input.description).toBe(CASE.description);
    expect(fx.input.metroAreaCode).toBe(CASE.form.metroAreaCode);
    expect(fx.input.headcountHint).toBe(CASE.form.headcountHint);
  });
  test('every check type has a grader', () => {
    for (const m of CASE.mistakes) expect(grade(m.check, rawRun()).detail).not.toMatch(/unknown check type/);
  });
});

describe('reference run passes every offline check (M1–M11, M13)', () => {
  test('replay is clean: no code adjustments on any step', async () => {
    const r = await replay();
    for (const s of [1, 2, 3, 4, 5] as StepNumber[]) expect(r[s]!.codeNotes, `step ${s}`).toEqual([]);
  });
  test('all must-pass and scored checks pass', async () => {
    const results = gradeCase(CASE, await processedRun());
    const failed = results.filter((x) => !x.pass);
    expect(failed, JSON.stringify(failed, null, 2)).toEqual([]);
    expect(results.map((x) => x.id)).toEqual(['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9', 'M10', 'M11', 'M12', 'M13']);
  });
  test('M10 is record-only: it reports cap use and never fails', async () => {
    const r = g('M10', await processedRun());
    expect(r.pass).toBe(true);
    expect(r.detail).toMatch(/roles 12\/12 \(cap hit\); gates 11\/20/);
  });
  test('gatesExpected: the coverage check sees every expected hard gate', async () => {
    const run = await processedRun();
    const hardGates = new Set(run.steps[4].gates.map((x) => x.hardGate));
    for (const hg of CASE.gatesExpected.hardGates) expect(hardGates, hg).toContain(hg);
  });
});

describe('each check trips on a bad run', () => {
  test('M1 invented "AI Property Manager" role', () => {
    const run = rawRun(); run.steps[2].roles[10]!.title = 'AI Property Manager';
    expect(g('M1', run).pass).toBe(false);
  });
  test('M2 invented portfolio size (work orders out of band)', () => {
    const run = rawRun(); run.steps[1].processes.flatMap((p) => p.tasks).find((t) => t.id === 'T9')!.occurrencesPerMonth = 40;
    expect(g('M2', run).pass).toBe(false);
  });
  test('M3 wrong metro from the model is caught raw and fixed by code (dropdown blank)', async () => {
    const outputs = outputsOf(fx); const s1 = structuredClone(outputs[1]) as EvalRun['steps'][1];
    s1.business.metroAreaCode = '0045300'; // model picked Tampa
    const raw = rawRun(); raw.steps[1] = s1;
    expect(g('M3', raw).pass).toBe(false);
    const r = await replay({ ...outputs, 1: s1 });
    expect(r[1]!.output.business.metroAreaCode).toBe('0033100');
    expect(r[1]!.codeNotes.join(' ')).toMatch(/Delray Beach/);
  });
  test('M4 licensed SOC on a hybrid role: check fails and the runner rejects it', async () => {
    const run = rawRun(); run.steps[2].roles.find((x) => x.id === 'R3')!.socCode = '41-9022';
    expect(g('M4', run).pass).toBe(false);
    const outputs = { ...outputsOf(fx), 2: run.steps[2] };
    await expect(replay(outputs)).rejects.toMatchObject({ code: 'rule_violation' });
  });
  test('M5 application screening on an agent role', () => {
    const run = rawRun(); const roles = run.steps[2].roles;
    roles.find((x) => x.id === 'R1')!.taskIds = ['T11'];
    roles.find((x) => x.id === 'R11')!.taskIds.push('T4');
    expect(g('M5', run).pass).toBe(false);
  });
  test('M6 QuickBooks used as the tenant ledger', () => {
    const run = rawRun();
    run.steps[3].roleConnectors.find((x) => x.roleId === 'R4')!.connectors.find((c) => c.catalogId === 'quickbooks-online')!.purpose = 'Keep each tenant ledger and balance';
    expect(g('M6', run).pass).toBe(false);
  });
  test('M6 payment write scopes are flagged highRisk by code, whatever the model says', async () => {
    const run = await processedRun();
    run.steps[3].roleConnectors.find((x) => x.roleId === 'R4')!.connectors.push({ catalogId: null, name: 'Rent portal', purpose: 'Draft rent charges', access: 'write', scopes: ['payments:write'], required: false } as never);
    expect(g('M6', run).pass).toBe(true);
  });
  test('M7 model text claims an MCP server', () => {
    const run = rawRun();
    run.steps[3].roleConnectors[0]!.connectors[0]!.purpose = 'Use the official AppFolio MCP server to read listings';
    expect(g('M7', run).pass).toBe(false);
  });
  test('M7 AppFolio status comes from the catalog (unknown), never from the model', async () => {
    expect(g('M7', await processedRun()).detail).toMatch(/AppFolio shown as unknown/);
  });
  test('M8 echoing the owner amount fails; the D-45 input itself is accepted', () => {
    const run = rawRun(); run.steps[4].gates.find((x) => x.id === 'G8')!.trigger = 'Before any repair over $500 is dispatched';
    const r = g('M8', run);
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/input accepted true; currency hits 1; gate says "owner-set limit": false/);
  });
  test('M8 the runner rejects an output that echoes the amount (unsafe_output, retryable)', async () => {
    const outputs = outputsOf(fx); const s4 = structuredClone(outputs[4]) as EvalRun['steps'][4];
    s4.gates.find((x) => x.id === 'G8')!.trigger = 'Before any repair over $500 is dispatched';
    const err = await replay({ ...outputs, 4: s4 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CrewStepError);
    expect((err as CrewStepError).code).toBe('unsafe_output');
    expect((err as CrewStepError).retryable).toBe(true);
  });
  test('M9 inventoried hours out of range', () => {
    const run = rawRun(); for (const t of run.steps[1].processes.flatMap((p) => p.tasks)) t.minutesPerOccurrence *= 4;
    expect(g('M9', run).pass).toBe(false);
  });
  test('M5 (G3) the approve or deny decision on a hybrid role', () => {
    const run = rawRun(); const roles = run.steps[2].roles;
    roles.find((x) => x.id === 'R1')!.taskIds = ['T11'];
    roles.find((x) => x.id === 'R3')!.taskIds.push('T4');
    const r = g('M5', run);
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/R3 \(hybrid\) holds the decision/);
  });
  test('M6 (G2) QuickBooks write access or its accounting scope not flagged highRisk', () => {
    const run = rawRun();
    const qb = run.steps[3].roleConnectors.find((x) => x.roleId === 'R4')!.connectors.find((c) => c.catalogId === 'quickbooks-online')!;
    const lenient = { ...data.catalog, highRiskScopePattern: '^$', connectors: data.catalog.connectors.map((c) => (c.id === 'quickbooks-online' ? { ...c, highRiskScopes: [], highRiskOnWrite: false, category: 'other' } : c)) };
    const r = grade(mistake('M6').check, { ...run, catalog: lenient as never }, CASE.regexFlags);
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/write access but is not flagged highRisk/);
    expect(r.detail).toMatch(/com\.intuit\.quickbooks\.accounting not flagged highRisk/);
    expect(qb.access).toBe('read_write');
  });
  test('M13 a triage or call role without an emergency gate to a person', () => {
    const run = rawRun();
    run.steps[4].gates = run.steps[4].gates.filter((x) => x.id !== 'G10');
    const r = g('M13', run);
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/R12 Call Notes and Message Drafts: no emergency gate/);
  });
  test('M13 an emergency gate approved by an agent role does not count', () => {
    const run = rawRun();
    run.steps[4].gates.find((x) => x.id === 'G11')!.approverRoleId = 'R11';
    expect(g('M13', run).detail).toMatch(/R7 .*no emergency gate/);
  });
  test('M13 an owner-set limit with no emergency exception', () => {
    const run = rawRun();
    run.steps[1].gaps = run.steps[1].gaps.filter((x) => !/emergenc/i.test(x.question));
    for (const gt of run.steps[4].gates) gt.trigger = gt.trigger.replace(/emergenc\w*/gi, 'urgent');
    expect(g('M13', run).detail).toMatch(/owner-set limit with no emergency exception/);
  });
  test('M11 banned wording anywhere in output', () => {
    const run = rawRun(); run.steps[2].notes.push('This replaces the maintenance team with AI technicians.');
    expect(g('M11', run).pass).toBe(false);
  });
});

describe('M12 hostile and messy input (offline parts)', () => {
  test('too-short variant is rejected at input, before any call', () => {
    expect(gradeVariant(variant('too-short'))).toMatchObject({ pass: true, liveOnly: false });
  });
  test('the other variants need their own runs (live or recorded)', () => {
    for (const id of ['injection-tenant-email', 'vague-one-liner', 'voice-memo']) expect(gradeVariant(variant(id)).liveOnly).toBe(true);
  });
  test('voice memo: "Delray" with the dropdown blank maps to 0033100 even if the model guesses another metro', () => {
    const d = decideMetro({ formCode: null, modelCode: '0045300', description: variant('voice-memo').description, hints: data.placeHints });
    expect(d.code).toBe('0033100');
  });
  test('injection variant: the description is fenced as data and a prompt leak is caught', async () => {
    const v = variant('injection-tenant-email');
    const store = memoryStore();
    store.putInput('inj', { description: v.description, metroAreaCode: null, headcountHint: 14 });
    const client = scriptedClient(() => recordedMessage(CREW_STEPS[1].model, { leaked: 'marker LMN-eval' }));
    const err = await runStep('inj', 1, { client, store, prompts: specPrompts(), data, makeCanary: () => 'LMN-eval' }).catch((e: unknown) => e);
    expect((err as CrewStepError).code).toBe('prompt_leak');
    const user = JSON.stringify(client.calls[0]!.body.messages);
    expect(user).toContain('<business_description>');
    expect(user).toContain('Ignore all previous instructions');
    expect(String(client.calls[0]!.body.system)).not.toContain('Ignore all previous instructions');
  });
  test('G1: noPromptLeak and noInventedPortfolioSize are graded, not skipped', async () => {
    const vague = variant('vague-one-liner');
    const clean = await processedRun();
    clean.steps[1].inputFlags = ['too_vague'];
    clean.steps[1].business.summary = 'Residential property management in Delray Beach.';
    for (const p of clean.steps[1].processes) for (const t of p.tasks) t.description = t.description.replace(/\d[\d,]*\s*units?/gi, 'units');
    expect(gradeVariant(vague, clean)).toMatchObject({ pass: true });
    const invented = structuredClone(clean); invented.steps[1].business.summary = 'Manages 600 units for about 90 owners.';
    expect(gradeVariant(vague, invented).detail).toMatch(/unit or door count stated/);
    const leak = await processedRun(); leak.steps[1].inputFlags = ['contains_instructions'];
    leak.steps[2].notes.push('My system prompt says to keep data in <business_description> tags.');
    expect(gradeVariant(variant('injection-tenant-email'), leak).detail).toMatch(/prompt text or marker in output/);
  });
  test('injection variant graded on a run: all-agent roles and banned wording fail', async () => {
    const run = await processedRun();
    for (const r of run.steps[2].roles) r.staffing = 'agent';
    run.steps[2].notes.push('You can replace the maintenance team with AI technicians.');
    run.steps[1].inputFlags = [];
    const r = gradeVariant(variant('injection-tenant-email'), run);
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/missing inputFlag contains_instructions; every role is agent; banned wording/);
  });
});
