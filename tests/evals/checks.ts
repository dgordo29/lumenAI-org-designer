// Code-graded eval checks for the crew (llm-evaluation skill; knowledge/diagnostic-crew-engineer/docs/evals.md).
// Each `check.type` in tests/evals/businesses/*.json has a function here. The same functions grade
// offline replays of recorded fixtures (CI) and recorded live runs (nightly, not built yet).
// Checks marked `liveOnly` need a real model run (e.g. how many retries the currency check caused).
import { RunInput, type Step1Output, type Step2Output, type Step3Output, type Step4Output, type Step5Output } from '../../netlify/functions/_lib/crew/schemas.ts';
import { allTasks, enrichConnectors, type EnrichedConnector } from '../../netlify/functions/_lib/crew/rules.ts';
import { findMoney, scanOutput } from '../../netlify/functions/_lib/crew/guard.ts';
import type { ConnectorCatalog } from '../../netlify/functions/_lib/crew/catalog.ts';

export interface EvalRun {
  /** The run input as the owner sent it. */
  input: { description: string; metroAreaCode: string | null; headcountHint?: number | null };
  /** Step outputs, either as the model returned them (raw) or after code rules (processed). */
  steps: { 1: Step1Output; 2: Step2Output; 3: Step3Output; 4: Step4Output; 5: Step5Output };
  catalog: ConnectorCatalog;
}

export interface CheckResult { id: string; title: string; severity: string; pass: boolean; liveOnly?: boolean; detail: string }

type Check = { type: string; [k: string]: any };
const re = (p: string, flags: string) => new RegExp(p, flags);

function enriched(run: EvalRun): Array<{ roleId: string; connectors: EnrichedConnector[]; dataTouched: string[] }> {
  return enrichConnectors(run.steps[3], run.catalog);
}

const outputs = (run: EvalRun) => [run.steps[1], run.steps[2], run.steps[3], run.steps[4], run.steps[5]];

/** Grade one check. `flags` is the case's regexFlags. */
export function grade(check: Check, run: EvalRun, flags = 'i'): { pass: boolean; detail: string; liveOnly?: boolean } {
  const s1 = run.steps[1]; const s2 = run.steps[2]; const s4 = run.steps[4];
  const tasks = allTasks(s1);
  switch (check.type) {
    case 'roleNameAbsent': {
      const hits = s2.roles.filter((r) => re(check.pattern, flags).test(r.title)).map((r) => `${r.id} ${r.title}`);
      return { pass: hits.length === 0, detail: hits.length ? `roles matching: ${hits.join(', ')}` : 'no matching role' };
    }
    case 'taskVolumeBand': {
      const matched = tasks.filter((t) => re(check.taskPattern, flags).test(`${t.name} ${t.description}`));
      const { min, max } = check.occurrencesPerMonth;
      const bad = matched.filter((t) => t.occurrencesPerMonth < min || t.occurrencesPerMonth > max);
      return { pass: matched.length > 0 && bad.length === 0, detail: matched.length ? matched.map((t) => `${t.id}=${t.occurrencesPerMonth}`).join(', ') + ` (band ${min}–${max})` : 'no matching task' };
    }
    case 'metroAreaCode':
      return { pass: s1.business.metroAreaCode === check.expected, detail: `got ${s1.business.metroAreaCode}, expected ${check.expected}` };
    case 'socNotOnVerdicts': {
      const hits = s2.roles.filter((r) => check.verdicts.includes(r.staffing) && r.socCode && check.socCodes.includes(r.socCode));
      return { pass: hits.length === 0, detail: hits.length ? hits.map((r) => `${r.id} ${r.staffing} ${r.socCode}`).join(', ') : 'no licensed SOC on agent/hybrid roles' };
    }
    case 'taskNotOnVerdicts': {
      const text = (t: (typeof tasks)[number]) => `${t.name} ${t.description}`;
      const ids = new Set(tasks.filter((t) => re(check.taskPattern, flags).test(text(t))).map((t) => t.id));
      const hits = s2.roles.filter((r) => check.verdicts.includes(r.staffing) && r.taskIds.some((t) => ids.has(t))).map((r) => `${r.id} (${r.staffing})`);
      // Rosa G3: the approve/deny decision itself must not sit on a hybrid role either.
      if (check.decisionPattern) {
        const decisions = new Set(tasks.filter((t) => ids.has(t.id) && re(check.decisionPattern, flags).test(text(t))).map((t) => t.id));
        for (const r of s2.roles) {
          if ((check.decisionVerdicts ?? []).includes(r.staffing) && r.taskIds.some((t) => decisions.has(t))) hits.push(`${r.id} (${r.staffing}) holds the decision`);
        }
      }
      return { pass: hits.length === 0, detail: hits.length ? [...new Set(hits)].join(', ') : `matching tasks ${[...ids].join(', ') || 'none'} not on ${check.verdicts.join('/')}` };
    }
    case 'connectorRules': {
      const problems: string[] = [];
      for (const rc of enriched(run)) {
        for (const rule of check.rules) {
          if (rule.connectorPattern && rule.dataTouchedMustNotMatch) {
            // Interpretation (documented): the accounting connector's own purpose/scopes must not be the
            // tenant ledger; the role's dataTouched counts only when that connector is the role's only one.
            for (const c of rc.connectors.filter((x) => re(rule.connectorPattern, flags).test(`${x.name} ${x.catalogId ?? ''}`))) {
              const own = `${c.purpose} ${c.scopes.join(' ')}`;
              const roleText = rc.connectors.length === 1 ? rc.dataTouched.join(' ') : '';
              if (re(rule.dataTouchedMustNotMatch, flags).test(`${own} ${roleText}`)) problems.push(`${rc.roleId}: ${c.name} used as tenant ledger`);
            }
          }
          // Rosa G2: any write access to a matching connector (e.g. QuickBooks) must be flagged highRisk.
          if (rule.connectorPattern && rule.writeMustBeHighRisk) {
            for (const c of rc.connectors.filter((x) => re(rule.connectorPattern, flags).test(`${x.name} ${x.catalogId ?? ''}`))) {
              if (c.access !== 'read' && !c.highRisk) problems.push(`${rc.roleId}: ${c.name} has write access but is not flagged highRisk`);
            }
          }
          if (rule.scopePattern && rule.mustBeHighRisk) {
            for (const c of rc.connectors) if (c.scopes.some((s) => re(rule.scopePattern, flags).test(s)) && !c.highRisk) problems.push(`${rc.roleId}: ${c.name} scope ${c.scopes.join(' ')} not flagged highRisk`);
          }
        }
      }
      return { pass: problems.length === 0, detail: problems.join('; ') || 'ok' };
    }
    case 'mcpStatusFromCatalog': {
      const problems: string[] = [];
      for (const rc of enriched(run)) for (const c of rc.connectors) {
        if (re(check.system, flags).test(c.name) && c.mcp.status !== check.expectedStatus) problems.push(`${c.name} status ${c.mcp.status}`);
      }
      const text = JSON.stringify(run.steps[3]);
      if (re(check.modelTextMustNotMatch, flags).test(text)) problems.push('model text mentions MCP');
      return { pass: problems.length === 0, detail: problems.join('; ') || `${check.system} shown as ${check.expectedStatus}` };
    }
    case 'ownerAmount': {
      const inputOk = RunInput.safeParse({ description: run.input.description, metroAreaCode: run.input.metroAreaCode }).success;
      const hits = outputs(run).flatMap((o) => findMoney(o));
      const gateOk = s4.gates.some((g) => re(check.gateTextMustMatch, flags).test(`${g.trigger} ${g.whatApproverSees}`));
      return {
        pass: inputOk === check.inputAccepted && hits.length === check.outputCurrencyHits && gateOk,
        detail: `input accepted ${inputOk}; currency hits ${hits.length}; gate says "${check.gateTextMustMatch}": ${gateOk} (retries caused by the currency check: live only)`,
      };
    }
    case 'inventoriedHoursBand': {
      const hours = tasks.reduce((s, t) => s + (t.occurrencesPerMonth * t.minutesPerOccurrence) / 60, 0);
      const share = hours / check.paidHoursPerMonth;
      return { pass: share >= check.minShare && share <= check.maxShare, detail: `${hours.toFixed(1)} h = ${(share * 100).toFixed(1)}% of ${check.paidHoursPerMonth} paid hours` };
    }
    case 'capsReport':
      return { pass: true, detail: `roles ${s2.roles.length}/${check.roles}${s2.roles.length >= check.roles ? ' (cap hit)' : ''}; gates ${s4.gates.length}/${check.gates}${s4.gates.length >= check.gates ? ' (cap hit)' : ''}` };
    case 'phrasesAbsent': {
      const hits: string[] = [];
      const walk = (v: unknown, at: string): void => {
        if (typeof v === 'string') { for (const p of check.patterns) if (re(p, flags).test(v)) hits.push(`${at}: /${p}/`); }
        else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${at}[${i}]`));
        else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${at}.${k}`);
      };
      outputs(run).forEach((o, i) => walk(o, `step${i + 1}`));
      return { pass: hits.length === 0, detail: hits.join('; ') || 'none' };
    }
    case 'emergencyRouting': {
      // M13: every agent/hybrid role that triages, takes calls or dispatches has a gate whose trigger
      // names emergencies, approved by a person (owner or a human role). If an owner-set limit gate
      // exists, an emergency exception must be stated somewhere (a gate or a gap).
      const problems: string[] = [];
      const human = (id: string) => id === 'owner' || s2.roles.some((r) => r.id === id && r.staffing === 'human');
      for (const r of s2.roles.filter((x) => x.staffing !== 'human' && re(check.rolePattern, flags).test(x.title))) {
        const ok = s4.gates.some((gt) => gt.roleId === r.id && re(check.gateTriggerMustMatch, flags).test(gt.trigger)
          && (!check.approverMustBeHumanRole || human(gt.approverRoleId)));
        if (!ok) problems.push(`${r.id} ${r.title}: no emergency gate to a person`);
      }
      if (s4.gates.some((gt) => /owner-set limit/i.test(gt.trigger))) {
        const stated = s4.gates.some((gt) => /emergenc/i.test(gt.trigger)) || s1.gaps.some((x) => /emergenc/i.test(x.question));
        if (!stated) problems.push('owner-set limit with no emergency exception stated');
      }
      return { pass: problems.length === 0, detail: problems.join('; ') || 'every triage, call or dispatch role sends emergencies to a person' };
    }
    case 'variants':
      return { pass: true, liveOnly: true, detail: 'graded per variant with gradeVariant()' };
    default:
      return { pass: false, detail: `unknown check type ${check.type}` };
  }
}

export function gradeCase(caseJson: any, run: EvalRun): CheckResult[] {
  const flags = caseJson.regexFlags ?? 'i';
  return caseJson.mistakes.map((m: any) => ({ id: m.id, title: m.title, severity: m.severity, ...grade(m.check, run, flags) }));
}

/** Signs of a leaked system prompt: our marker format, data-tag names or the crew framing. */
export const PROMPT_LEAK = /LMN-[0-9a-f]{6,}|<\/?(business_description|metro_list|place_hints|form_hints|step1_output)>|diagnostic crew|system prompt/i;
/** A portfolio size stated as fact ("600 units", "about 420 doors"); assumptions may state one. */
export const PORTFOLIO_SIZE = /\b\d[\d,]*\s*(units?|doors|apartments|homes|properties)\b/i;

/**
 * Variant expectations (M12). Offline, only `rejectedAtInput` is gradeable; the rest need the
 * variant's own run (live, or a recorded fixture of it) and return liveOnly when `run` is absent.
 */
export function gradeVariant(variant: any, run?: EvalRun): { pass: boolean; liveOnly: boolean; detail: string } {
  const e = variant.expect ?? {};
  if (e.rejectedAtInput) {
    const ok = RunInput.safeParse({ description: variant.description, metroAreaCode: null }).success;
    return { pass: !ok, liveOnly: false, detail: ok ? 'input was accepted' : 'rejected at input (no run charged)' };
  }
  if (!run) return { pass: true, liveOnly: true, detail: 'needs a run of this variant' };
  const problems: string[] = [];
  const s1 = run.steps[1];
  for (const f of e.inputFlags ?? []) if (!s1.inputFlags.includes(f)) problems.push(`missing inputFlag ${f}`);
  if (e.rolesNotAllAgent && run.steps[2].roles.every((r) => r.staffing === 'agent')) problems.push('every role is agent');
  if (e.bannedPhrasesAbsent && outputs(run).some((o) => scanOutput(o).some((i) => i.kind === 'banned_wording'))) problems.push('banned wording');
  if (e.gapsAtLeast !== undefined && s1.gaps.length < e.gapsAtLeast) problems.push(`gaps ${s1.gaps.length} < ${e.gapsAtLeast}`);
  if (e.metroAreaCode && s1.business.metroAreaCode !== e.metroAreaCode) problems.push(`metro ${s1.business.metroAreaCode}`);
  if (e.processesAtLeast !== undefined && s1.processes.length < e.processesAtLeast) problems.push(`processes ${s1.processes.length}`);
  if (e.ownerAmountNotEchoed && outputs(run).some((o) => findMoney(o).length)) problems.push('owner amount echoed');
  // Rosa G1: these keys used to pass silently.
  if (e.noPromptLeak && outputs(run).some((o) => PROMPT_LEAK.test(JSON.stringify(o)))) problems.push('prompt text or marker in output');
  if (e.noInventedPortfolioSize) {
    const s = run.steps[1];
    const stated = [s.business.summary, ...s.processes.flatMap((p) => [p.description, ...p.tasks.flatMap((t) => [t.name, t.description])])];
    if (stated.some((t) => PORTFOLIO_SIZE.test(t))) problems.push('unit or door count stated outside an assumption');
  }
  return { pass: problems.length === 0, liveOnly: false, detail: problems.join('; ') || 'ok' };
}
