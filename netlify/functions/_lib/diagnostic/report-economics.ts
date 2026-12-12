// report.economics for a live run (owner: software-architect; math: economics.ts, bls-data-engineer, D-31, D-39).
// Same output as scripts/apply-economics-lib.mjs buildReportEconomics, but importable by functions
// (scripts/ is outside the allowed import roots, D-31). Pure: wages and pricing are passed in.
import { buildRoleEconomics, type PricingModels, type WageResult } from '../economics.ts';
import type { SnapshotInfo } from '../wages.ts';
import type { EconomicsInputs } from '../crew/assemble.ts';
import type { ReportEconomics } from '../schemas/report.ts';

export interface WageLookup {
  wage: (soc: string, areaCode: string) => WageResult;
  info: () => SnapshotInfo;
}

export function buildLiveReportEconomics(inputs: EconomicsInputs, lookup: WageLookup,
  pricing: { version: string; models: PricingModels }): ReportEconomics {
  const byRole = new Map(inputs.step5.roleEstimates.map((r) => [r.roleId, r]));
  const roles = inputs.roles.map((role) => {
    const workload = byRole.get(role.roleId);
    if (!workload) throw new Error(`no step-5 estimate for role ${role.roleId}`);
    return buildRoleEconomics({
      role: { roleId: role.roleId, soc: role.soc, tasks: role.tasks, platformMonthly: role.platformMonthly,
        ...(role.approverSoc ? { approverSoc: role.approverSoc } : {}) },
      workload, areaCode: inputs.areaCode, wageFor: lookup.wage, models: pricing.models, pricingVersion: pricing.version,
    });
  });
  const info = lookup.info();
  return {
    schemaVersion: 1,
    pricingVersion: pricing.version,
    areaCode: inputs.areaCode,
    wageSnapshot: {
      source: 'BLS OEWS', period: info.period, dataYear: info.dataYear, seed: info.seed, generatedAt: info.generatedAt,
      pendingBanner: info.banner,
      derivedNote: 'Monthly = hourly median x 173.33 and annual = hourly median x 2,080, both derived.',
    },
    roles,
    disclaimers: [
      'Agent costs are estimates under the assumptions shown beside them.',
      'Wages are BLS OEWS median hourly figures; monthly and annual figures are derived from them.',
    ],
  } as ReportEconomics; // shape-checked by Report.parse in assembleReport
}
