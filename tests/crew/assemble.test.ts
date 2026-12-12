// assembleReport: the Report the UI renders (org chart, role cards, connectors, gates, cost-vs-wage,
// 90-day plan, scope summary). Built offline from recorded fixtures; economics from the
// bls-data-engineer's apply-economics-lib.mjs (no invented wages).
import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Report } from '../../netlify/functions/_lib/schemas/report.ts';
import { replayRun } from '../../netlify/functions/_lib/crew/replay.ts';
import { assembleReport, buildEconomicsInputs, buildNinetyDayPlan, rankPilotCandidates, DEFAULT_FIRST_STEP, scrubIds, type IdContext, reportAreaCode, OWNER_APPROVER_SOC, type AssembledSteps } from '../../netlify/functions/_lib/crew/assemble.ts';
import { scanOutput } from '../../netlify/functions/_lib/crew/guard.ts';
import { pathToFileURL } from 'node:url';
import type { ReportEconomics } from '../../netlify/functions/_lib/schemas/report.ts';
import { ROOT, delray, outputsOf, readJson, specPrompts, staticData, type CrewFixture } from './helpers.ts';

const data = staticData();

// The build scripts are plain .mjs; load them with typed dynamic imports (no declaration files).
const script = (name: string) => import(pathToFileURL(path.join(ROOT, 'scripts', name)).href);
const buildSampleReport = async (): Promise<Report> => (await script('build-sample-report.mjs')).buildSampleReport();
const sampleProvenance = async (): Promise<string> => (await script('build-sample-report.mjs')).SAMPLE_PROVENANCE;
const buildReportEconomics = async (report: { economicsInputs: unknown }, root: string): Promise<ReportEconomics> =>
  (await script('apply-economics-lib.mjs')).buildReportEconomics(report, root);

async function stepsOf(fx: CrewFixture): Promise<AssembledSteps> {
  const { results } = await replayRun({ runId: 'asm', input: fx.input, outputs: outputsOf(fx), deps: { prompts: specPrompts(), data, makeCanary: () => 'LMN-asm' } });
  const steps = {} as AssembledSteps;
  for (const n of [1, 2, 3, 4, 5] as const) steps[n] = { output: results[n]!.output, codeNotes: results[n]!.codeNotes, annotations: results[n]!.annotations } as never;
  return steps;
}

async function delrayReport() {
  const fx = delray();
  const steps = await stepsOf(fx);
  const areaCode = reportAreaCode(steps, fx.input);
  const economicsInputs = buildEconomicsInputs(steps, areaCode, data.catalog);
  const economics = await buildReportEconomics({ economicsInputs }, ROOT);
  return { steps, report: assembleReport({ kind: 'live', runId: '2026-12-12_01JFZQ3V7K8M2N4P6R8T0V2X4Z', generatedAt: '2026-12-12T00:00:00Z', hypothetical: false, input: fx.input, steps, economics, catalog: data.catalog, occupations: data.occupations, connectorsVersion: '2026-12-12' }) };
}

const sample = readJson<Report>('site/sample/report.json');
const reports = async () => [['sample (Bayside Keys)', sample], ['Delray reference', (await delrayReport()).report]] as const;

describe('public sample (site/sample/report.json)', () => {
  test('is up to date: equals a fresh buildSampleReport()', async () => {
    expect(JSON.parse(JSON.stringify(await buildSampleReport()))).toEqual(sample);
  });
  test('passes the Report contract and says it is hypothetical and hand-written', async () => {
    const SAMPLE_PROVENANCE = await sampleProvenance();
    expect(() => Report.parse(sample)).not.toThrow();
    expect(sample.kind).toBe('sample');
    expect(sample.hypothetical).toBe(true);
    expect(sample.runId).toBeNull();
    expect(sample.scopeSummary.disclaimers).toContain(SAMPLE_PROVENANCE);
  });
  test('wages are only what the snapshot holds: no figure on a pending wage', () => {
    for (const r of sample.economics.roles) {
      if (r.wage.status !== 'published') expect(r.wage.hourlyMedian).toBeNull();
      expect(r.agentMonthlyEstimate.label).toBe('Estimate');
    }
  });
});

describe.each([['sample'], ['delray']])('report structure (%s)', (which) => {
  const get = async () => (which === 'sample' ? sample : (await delrayReport()).report);

  test('Report.parse passes', async () => { const r = await get(); expect(() => Report.parse(r)).not.toThrow(); });

  test('org chart is one tree under a single owner root, with a node per role', async () => {
    const r = await get();
    const owners = r.orgChart.nodes.filter((n) => n.kind === 'owner');
    expect(owners).toHaveLength(1);
    expect(r.orgChart.nodes).toHaveLength(r.roles.length + 1);
    const parent = new Map(r.orgChart.edges.map((e) => [e.to, e.from]));
    for (const role of r.roles) {
      expect(parent.get(role.id), role.id).toBe(role.reportsTo);
      let at: string = role.id; let hops = 0;
      while (at !== owners[0]!.id) { at = parent.get(at as never)!; expect(at).toBeDefined(); expect(++hops).toBeLessThan(20); }
    }
    for (const n of r.orgChart.nodes.filter((x) => x.kind !== 'owner')) expect(n.kind).toBe(r.roles.find((x) => x.id === n.id)!.staffing);
  });

  test('every task sits on exactly one role card', async () => {
    const r = await get();
    const ids = r.roles.flatMap((x) => x.tasks.map((t) => t.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('connectors only for AI roles, MCP status and highRisk from the catalog', async () => {
    const r = await get();
    const ai = new Set(r.roles.filter((x) => x.staffing !== 'human').map((x) => x.id));
    for (const rc of r.connectors) {
      expect(ai.has(rc.roleId), rc.roleId).toBe(true);
      for (const c of rc.connectors) {
        const entry = data.catalog.connectors.find((e) => e.id === c.catalogId);
        expect(c.mcpStatus, c.name).toBe(entry?.mcp.status ?? 'unknown');
        if (c.mcpStatus === 'unknown') expect(c.monthlyCostRange).toBeNull();
      }
    }
  });

  test('every agent/hybrid role has a priced row in economics; human roles do not', async () => {
    const r = await get();
    const ai = r.roles.filter((x) => x.staffing !== 'human').map((x) => x.id).sort();
    expect(r.economics.roles.map((x) => x.roleId).sort()).toEqual(ai);
  });

  test('scope summary counts match the report; total is the sum of role estimates', async () => {
    const r = await get();
    const c = r.scopeSummary.counts;
    expect(c.agentRoles).toBe(r.roles.filter((x) => x.staffing === 'agent').length);
    expect(c.hybridRoles).toBe(r.roles.filter((x) => x.staffing === 'hybrid').length);
    expect(c.humanRoles).toBe(r.roles.filter((x) => x.staffing === 'human').length);
    expect(c.gates).toBe(r.gates.length);
    // Headline total: model usage plus connector subscriptions only, never review time (basis 'model_usage').
    const t = r.scopeSummary.agentMonthlyEstimateTotal!;
    expect(t).toMatchObject({ label: 'Estimate', basis: 'model_usage' });
    for (const k of ['low', 'expected', 'high'] as const) {
      const sum = r.economics.roles.reduce((s, x) => s + x.agentMonthlyEstimate.breakdown.model[k] + (x.agentMonthlyEstimate.breakdown.platform?.[k] ?? 0), 0);
      expect(t[k], k).toBeCloseTo(sum, 2);
    }
    // Review and oversight in hours a month (no wage needed), from step 5.
    const fx = which === 'sample' ? (await import('./helpers.ts')).bayside() : delray();
    const est = (await stepsOf(fx))[5].output.roleEstimates;
    for (const k of ['low', 'expected', 'high'] as const) {
      expect(r.scopeSummary.reviewHoursPerMonth![k], k).toBeCloseTo(est.reduce((s, e) => s + e.humanReviewMinutesPerMonth[k] / 60 + e.oversightHoursPerMonth[k], 0), 0);
    }
  });

  test('90-day plan (Wren §9.3): four windows plus after-day-90 when roles wait; one first pilot, up to two next; every started role names its approvals', async () => {
    const r = await get();
    const ai = r.roles.filter((x) => x.staffing !== 'human').map((x) => x.id);
    const [ready, first, next, review, after] = r.ninetyDayPlan;
    expect(r.ninetyDayPlan.map((p) => p.phase)).toEqual(['days-1-14', 'days-15-42', 'days-43-70', 'days-71-90', ...(ai.length > 3 ? ['after-day-90'] : [])]);
    expect(r.ninetyDayPlan.map((p) => p.title)).toEqual(['Get ready', 'First pilot', 'Add the next roles', 'Review and decide', ...(ai.length > 3 ? ['After day 90'] : [])]);
    expect(ready!.roleIds).toEqual([]); // no agent runs while getting ready
    expect(first!.roleIds).toHaveLength(Math.min(1, ai.length));
    const added = next!.roleIds.filter((id) => !first!.roleIds.includes(id));
    expect(added.length).toBeLessThanOrEqual(2);
    expect(review!.roleIds).toEqual(next!.roleIds); // no new roles in the review window
    expect([...next!.roleIds, ...(after?.roleIds ?? [])].sort()).toEqual([...ai].sort());
    const text = [...first!.steps, ...next!.steps].join(' ');
    for (const id of next!.roleIds) {
      const title = r.roles.find((x) => x.id === id)!.title;
      expect(text, id).toContain(`${title}, drafts-only:`);
      expect(text, id).toMatch(new RegExp(`${title}( approvals: |: no hard gate; pilot review by)`));
    }
    // Wren: owners never see internal ids in the plan text.
    for (const p of r.ninetyDayPlan) for (const s of [p.title, ...p.steps]) expect(s).not.toMatch(/\b[rgtRGT]\d+\b/);
  });

  test('owner-facing text has no internal ids: notes, gaps, key points, assumptions, adjustment notes, plan', async () => {
    const r = await get();
    const texts = [
      ...r.notes, ...r.gaps.flatMap((g) => [g.question, g.whyItMatters]), ...r.scopeSummary.keyPoints, r.scopeSummary.headline,
      ...r.assumptions.map((x) => x.text), ...r.roles.map((x) => x.adjustmentNote ?? ''), ...r.ninetyDayPlan.flatMap((p) => [p.title, ...p.steps]),
    ];
    for (const t of texts) expect(t).not.toMatch(/\b[rgtpaRGTPA]\d+\b|\b\d{7}\b/);
    const gateIds = new Set(r.gates.map((x) => x.id));
    for (const p of r.ninetyDayPlan) for (const id of p.gateIds) expect(gateIds.has(id)).toBe(true);
    for (const p of r.ninetyDayPlan) for (const s of p.steps) expect(s.length).toBeLessThanOrEqual(300);
  });

  test('crew-written text has no money, URLs, HTML, keys or banned wording', async () => {
    const r = await get();
    const { economics, sources, ...crewText } = r;
    void economics; void sources;
    // mcpSource is the catalog's documentation URL, set by code, not crew text.
    const issues = scanOutput(crewText).filter((i) => !(i.kind === 'url' && i.path.endsWith('.mcpSource')));
    expect(issues).toEqual([]);
  });
});

describe('Delray reference specifics', () => {
  test('gates: owner-set limit wording kept, public_content gate on the listing role, none added by code', async () => {
    const { report } = await delrayReport();
    expect(report.gates.find((g) => g.id === 'G8')!.trigger).toMatch(/owner-set limit/);
    expect(report.gates.find((g) => g.hardGate === 'public_content')!.roleId).toBe('R10');
    expect(report.gates.every((g) => !g.addedByCode)).toBe(true);
  });
  test('connectors: AppFolio unknown, QuickBooks official and high risk (read_write accounting)', async () => {
    const { report } = await delrayReport();
    const all = report.connectors.flatMap((rc) => rc.connectors);
    expect(all.filter((c) => c.catalogId === 'appfolio').every((c) => c.mcpStatus === 'unknown')).toBe(true);
    const qb = all.find((c) => c.catalogId === 'quickbooks-online')!;
    expect(qb.mcpStatus).toBe('official');
    expect(qb.highRisk).toBe(true);
  });
  test('area is Miami-Fort Lauderdale-West Palm Beach from the description (dropdown blank)', async () => {
    const { report } = await delrayReport();
    expect(report.business.metroAreaCode).toBe('0033100');
    expect(report.economics.areaCode).toBe('0033100');
  });
  test('approver wage: owner-approved roles use the owner SOC assumption', async () => {
    const { steps } = await delrayReport();
    const inputs = buildEconomicsInputs(steps, '0033100', data.catalog);
    expect(inputs.roles.find((x) => x.roleId === 'R10')!.approverSoc).toBe(OWNER_APPROVER_SOC);
  });
  test('pilot order (§9.2): not high-stakes first, then readiness; the first pilot is never high-stakes unless all are', async () => {
    const { steps } = await delrayReport();
    const ranked = rankPilotCandidates(steps, { catalog: data.catalog });
    const firstHigh = ranked.findIndex((c) => c.highStakes);
    if (firstHigh >= 0) expect(ranked.slice(firstHigh).every((c) => c.highStakes)).toBe(true);
    for (let i = 1; i < ranked.length; i++) {
      if (ranked[i]!.highStakes === ranked[i - 1]!.highStakes) expect(ranked[i - 1]!.readiness).toBeGreaterThanOrEqual(ranked[i]!.readiness);
    }
    expect(ranked[0]!.highStakes).toBe(false);
    // R4 has QuickBooks read_write (high risk) and money gates; R10 has only public_content (not high-stakes, rule 5).
    expect(ranked.find((c) => c.roleId === 'R4')!.highStakes).toBe(true);
    expect(ranked.find((c) => c.roleId === 'R10')!.highStakes).toBe(false);
    const plan = buildNinetyDayPlan(steps, { catalog: data.catalog });
    expect(plan[1]!.roleIds).toEqual([ranked[0]!.roleId]);
  });
  test('when every AI role is high-stakes, the plan says so and still starts with one', async () => {
    const { steps } = await delrayReport();
    const all = structuredClone(steps);
    for (const r of all[2].output.roles) if (r.staffing !== 'human') all[4].output.gates.push({ ...all[4].output.gates[0]!, id: `G${50 + Number(r.id.slice(1))}`, roleId: r.id, hardGate: 'money_movement' });
    const plan = buildNinetyDayPlan(all, { catalog: data.catalog });
    expect(plan[1]!.steps).toContain('Every agent role here touches something high stakes. The first pilot is the lowest-stakes one, with every item reviewed.');
    expect(plan[1]!.roleIds).toHaveLength(1);
  });
  test('missing first step falls back to the default drafts-only line', async () => {
    const { steps } = await delrayReport();
    const s = structuredClone(steps); s[4].output.pilotSuggestions = [];
    const plan = buildNinetyDayPlan(s, { catalog: data.catalog });
    expect(plan[1]!.steps.join(' ')).toContain(DEFAULT_FIRST_STEP);
  });
});

describe('Bayside sample specifics', () => {
  test('auto-added gates are marked addedByCode and match the step-4 annotation', () => {
    const added = sample.gates.filter((g) => g.addedByCode).map((g) => g.id);
    expect(added).toEqual(['G9', 'G10']);
  });
  test('S5: code-added gates reuse the approver, batching and minutes of the gate already on those tasks', () => {
    const gate = (id: string) => sample.gates.find((x) => x.id === id)!;
    for (const [added, sibling] of [['G9', 'G1'], ['G10', 'G4']] as const) {
      expect(gate(added).approverRoleId, added).toBe(gate(sibling).approverRoleId);
      expect(gate(added).batchable).toBe(gate(sibling).batchable);
      expect(gate(added).reviewMinutesPerOccurrence).toBe(gate(sibling).reviewMinutesPerOccurrence);
      expect(gate(added).approverRoleId).not.toBe('owner');
    }
  });
  test('Rosa S1–S4: triage is hybrid with an emergency gate; licensed and physical work stays human; records agent pilots first', () => {
    const role = (id: string) => sample.roles.find((x) => x.id === id)!;
    expect(role('R4').staffing).toBe('hybrid');
    expect(sample.gates.some((x) => x.roleId === 'R4' && x.gateType === 'exception_escalation' && x.approverRoleId === 'R6' && /water, gas, fire/.test(x.trigger))).toBe(true);
    expect(sample.roleRisks.find((x) => x.roleId === 'R4')!.severity).toBe('high');
    expect(role('R8')).toMatchObject({ title: 'Records and Reporting Agent', staffing: 'agent', socCode: '43-9061', reportsTo: 'R7' });
    expect(sample.roles.filter((x) => x.staffing === 'human').map((x) => x.socCode).sort()).toEqual(['11-9141', '41-9022', '43-3031', '43-4171', '43-5032', '49-9071']);
    expect(sample.roles.length).toBeLessThanOrEqual(12);
    expect(sample.gates.find((x) => x.id === 'G1')!.approverRoleId).toBe('R9');
    expect(sample.ninetyDayPlan[1]!.roleIds).toEqual(['R8']);
    expect(sample.connectors.flatMap((rc) => rc.connectors).filter((c) => /TransUnion/.test(c.name)).every((c) => c.catalogId === 'transunion-smartmove')).toBe(true);
    expect(JSON.stringify(sample)).not.toMatch(/\bsave\b|legal tax|would be connected/i);
  });
  test('S5: review and oversight time is shown in hours, with no wage needed', () => {
    expect(sample.scopeSummary.keyPoints.join(' ')).toMatch(/about \d+ hours a month reviewing and overseeing the agent roles \(range \d+ to \d+ hours\)/);
  });
  test('the committed file is byte-stable JSON (2-space, trailing newline)', () => {
    const text = readFileSync(path.join(ROOT, 'site/sample/report.json'), 'utf8');
    expect(text).toBe(JSON.stringify(sample, null, 2) + '\n');
  });
});

describe('scrubIds: every code-note format reads without ids', () => {
  test('notes from rules.ts', async () => {
    const { steps } = await delrayReport();
    const s1 = steps[1].output; const s2 = steps[2].output; const s4 = steps[4].output;
    const ctx: IdContext = {
      roles: new Map(s2.roles.map((r) => [r.id, r])), tasks: new Map(s1.processes.flatMap((p) => p.tasks).map((t) => [t.id, t])),
      processes: new Map(s1.processes.map((p) => [p.id, p])), gates: new Map(s4.gates.map((g) => [g.id, g])),
    };
    const cases: Array<[string, string]> = [
      ['Gate G12 (personal data) was added automatically for Rent, Invoice and Owner-Statement Drafts, approved by the same person as G4: Chase late rent (T6) handles personal data.',
        'An approval (personal data) was added automatically'],
      ['Records and Reporting Agent (R11) changed from agent to hybrid by LumenAI\'s rules: T4 moves money.', 'Records and Reporting Agent changed from agent to hybrid'],
      ['Connectors for human roles were removed (R5, R6): only agent and hybrid roles get connectors.', '(Bookkeeper, Maintenance Coordinator)'],
      ['R7: expected agent tasks clamped to the step-1 volume.', 'Work Order Intake and Dispatch Agent: expected'],
      ["Area set to 0033100 from the place named in the description (Delray Beach) using LumenAI's place table, not the model's guess 0045300.", 'Miami-Fort Lauderdale-West Palm Beach'],
      ['See A3 and P2.', 'See an assumption and'],
    ];
    for (const [input, contains] of cases) {
      const out = scrubIds(input, ctx);
      expect(out, input).toContain(contains);
      expect(out, input).not.toMatch(/\b[rgtpaRGTPA]\d+\b|\b\d{7}\b/);
    }
    expect(scrubIds('approved by the same person as G4.', ctx)).toMatch(/the approval "before late notices/i);
  });
});

describe('owner-facing plan text has no internal ids (Wren)', () => {
  test('ids the model writes in a first step become role titles or are dropped', async () => {
    const { steps } = await delrayReport();
    const s = structuredClone(steps);
    s[4].output.pilotSuggestions = [{ roleId: 'R11', firstStep: 'Draft reports for R9 (T18) and flag G3 issues.' }];
    const plan = buildNinetyDayPlan(s, { catalog: data.catalog });
    const text = plan.flatMap((p) => p.steps).join(' ');
    expect(text).toContain('Draft reports for Office Manager and flag an approval issues.');
    expect(text).not.toMatch(/\b[rgtRGT]\d+\b/);
  });
});

describe('M13 at run time: emergency gate added by code (Rosa)', () => {
  test('Delray without G10 and G11: code adds emergency gates for R7 and R12, approved by their human supervisors', async () => {
    const fx = delray();
    const outputs = outputsOf(fx);
    const s4 = structuredClone(outputs[4]) as { gates: Array<{ id: string }> };
    s4.gates = s4.gates.filter((g) => g.id !== 'G10' && g.id !== 'G11');
    const { results } = await replayRun({ runId: 'm13', input: fx.input, outputs: { ...outputs, 4: s4 }, deps: { prompts: specPrompts(), data, makeCanary: () => 'LMN-m13' } });
    const r4 = results[4]!;
    const added = r4.output.gates.filter((g) => (r4.annotations.autoAddedGateIds ?? []).includes(g.id));
    const roles = new Map(results[2]!.output.roles.map((x) => [x.id, x]));
    expect(added.map((g) => g.roleId).sort()).toEqual(['R12', 'R7']);
    for (const g of added) {
      expect(g).toMatchObject({ gateType: 'exception_escalation', hardGate: null, batchable: false, reversibility: 'hard_to_reverse', reviewMinutesPerOccurrence: 2 });
      expect(g.trigger).toBe('Any request that mentions water, gas, fire, no heat or AC, or a safety problem, or that the agent is unsure about');
      expect(g.approverRoleId).toBe(roles.get(g.roleId)!.reportsTo); // R7 reports to R6, R12 to R9, both human
      expect(roles.get(g.approverRoleId)!.staffing).toBe('human');
    }
    expect(r4.codeNotes.join(' ')).toMatch(/\(emergencies\) was added automatically/);
  });
  test('the reference run and the Bayside sample already have their emergency gates, so code adds none', async () => {
    const { bayside } = await import('./helpers.ts');
    for (const fx of [delray(), bayside()]) expect((await stepsOf(fx))[4].codeNotes.join(' ')).not.toMatch(/emergencies/);
  });
});

describe('step-4 first pilot steps (§9.4, enforced in code)', () => {
  test('too long, two sentences, repeated or on a human role: dropped with a note', async () => {
    const fx = delray();
    const s4 = structuredClone(fx.steps['4']) as { pilotSuggestions: Array<{ roleId: string; firstStep: string }> };
    s4.pilotSuggestions = [
      { roleId: 'R3', firstStep: 'Draft inquiry replies for four weeks. Leasing agents send every reply.' },
      { roleId: 'R4', firstStep: Array.from({ length: 26 }, () => 'word').join(' ') },
      { roleId: 'R7', firstStep: 'Triage work orders as drafts for two weeks; the coordinator confirms every dispatch.' },
      { roleId: 'R7', firstStep: 'Second suggestion for the same role.' },
      { roleId: 'R2', firstStep: 'Leasing agents are people; no pilot.' },
    ];
    const { results } = await replayRun({ runId: 'p', input: fx.input, outputs: { ...outputsOf(fx), 4: s4 }, deps: { prompts: specPrompts(), data, makeCanary: () => 'LMN-p' } });
    expect(results[4]!.output.pilotSuggestions.map((p) => p.roleId)).toEqual(['R7']);
    expect(results[4]!.codeNotes.join(' ')).toMatch(/standard drafts-only step/);
  });
});

describe('Rosa crew/02 rule: hybrid roles never hold human-led tasks (fixtures)', () => {
  test.each([['bayside'], ['delray']])('%s', async (which) => {
    const { bayside } = await import('./helpers.ts');
    const steps = await stepsOf(which === 'bayside' ? bayside() : delray());
    const { readinessOf, allTasks } = await import('../../netlify/functions/_lib/crew/rules.ts');
    const tasks = new Map(allTasks(steps[1].output).map((t) => [t.id, t]));
    for (const r of steps[2].output.roles.filter((x) => x.staffing === 'hybrid')) {
      for (const id of r.taskIds) expect(readinessOf(tasks.get(id)!).label, `${r.id} ${id}`).not.toMatch(/human/);
    }
  });
});
