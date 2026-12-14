// Output-size budget for every crew call on the 14-person Tampa brokerage (D-51).
//
// Live evidence (Anthropic Console, 2026-12-14): every step 4 call stopped at max_tokens with exactly 3,000 output
// tokens in 17-19 s, so the JSON was cut off. This test builds the answer each call is expected to give for the
// brokerage when the model fills every list and text field up to the caps its prompt states, estimates its tokens
// conservatively, and fails when any call's expected answer is within 25% of its max_tokens, or when a call that used
// its whole max_tokens could not end inside the 24 s call timeout.
import { describe, expect, test } from 'vitest';
import {
  ASSUMED_FIRST_TOKEN_SECONDS, ASSUMED_OUTPUT_TOKENS_PER_SECOND, CREW_STEPS, MAX_TOKENS_HEADROOM, SDK_TIMEOUT_MS,
} from '../../netlify/functions/_lib/crew/config.ts';
import { STEP3_LIMITS, STEP5_LIMITS } from '../../netlify/functions/_lib/crew/runner.ts';
import { STEP4_LIMITS, splitStep1, type Step1Output, type Step2Output } from '../../netlify/functions/_lib/crew/schemas.ts';
import { readJson, specPrompts } from './helpers.ts';

/** Conservative token estimate for compact JSON (about 3.3 characters a token for this text; 3 rounds the count up). */
const tokensOf = (v: unknown) => Math.ceil(JSON.stringify(v).length / 3);
/** `n` ordinary words (6 characters with the space, a little longer than average English). */
const words = (n: number) => Array.from({ length: n }, (_, i) => ['review', 'client', 'agents', 'listing', 'closing', 'escrow'][i % 6]).join(' ');
const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);

// The brokerage as the crew sees it: step 1 recorded from a realistic answer; 12 roles at most (crew/02), of which
// 7 are agent or hybrid (owner-run brokerages keep licensed work with people, D-46); about 16 tasks.
const brokerage = readJson<{ step1: Step1Output }>('tests/fixtures/claude/brokerage-step1.json');
const delray = readJson<{ steps: Record<string, unknown> }>('tests/fixtures/claude/pm-delray-14-reference.json');
const ROLES = 12, AI_ROLES = 7, PEOPLE_ROLES = ROLES - AI_ROLES;
const TASKS = 16;

function step2AtCaps(): unknown {
  const sample = (delray.steps['2'] as Step2Output).roles;
  const roles = ids('R', ROLES).map((id, i) => ({ ...sample[i % sample.length]!, id, taskIds: [`T${(i % TASKS) + 1}`, `T${((i + 5) % TASKS) + 1}`] }));
  return { ...(delray.steps['2'] as object), roles };
}

function step3AtCaps(): unknown {
  const L = STEP3_LIMITS;
  return {
    schemaVersion: '1',
    roleConnectors: ids('R', AI_ROLES).map((roleId) => ({
      roleId,
      connectors: Array.from({ length: L.connectorsPerRole }, (_, i) => ({
        catalogId: 'google-workspace-gmail', name: 'Gmail (Google Workspace)', purpose: words(L.purposeWords),
        access: 'read_write', scopes: Array.from({ length: L.scopesPerConnector }, () => 'https://www.googleapis.com/auth/gmail.compose'),
        required: i < 2,
      })),
      dataTouched: Array.from({ length: L.dataTouchedMax }, () => words(L.dataTouchedWords)),
    })),
    unmatchedSystems: Array.from({ length: L.unmatchedMax }, () => ({ name: 'Brokerage back office', note: words(L.noteWords) })),
  };
}

function step4GatesAtCaps(): unknown {
  const L = STEP4_LIMITS;
  return {
    schemaVersion: '2-gates',
    gates: ids('G', L.modelGatesMax).map((id, i) => ({
      id, roleId: `R${(i % AI_ROLES) + 1}`, taskIds: [`T${i + 1}`, `T${i + 2}`], trigger: words(L.triggerWords),
      gateType: 'pre_payment_approval', hardGate: 'money_movement', approverRoleId: `R${AI_ROLES + 1}`,
      whatApproverSees: words(L.approverSeesWords), reversibility: 'hard_to_reverse', batchable: false, reviewMinutesPerOccurrence: 10,
    })),
  };
}

function step4PlanAtCaps(): unknown {
  const L = STEP4_LIMITS;
  return {
    schemaVersion: '2-plan',
    roleRisks: Array.from({ length: L.risksMax }, (_, i) => ({ roleId: `R${Math.floor(i / L.risksPerRole) + 1}`, risk: words(L.riskWords), mitigation: words(L.mitigationWords), severity: 'medium' })),
    pilotSuggestions: ids('R', AI_ROLES).map((roleId) => ({ roleId, firstStep: words(25) })),
  };
}

function step5AtCaps(): unknown {
  const L = STEP5_LIMITS;
  const r = (low: number, expected: number, high: number) => ({ low, expected, high });
  return {
    schemaVersion: '1',
    roleEstimates: ids('R', AI_ROLES).map((roleId) => ({
      roleId, runtimeModel: 'claude-sonnet-5-5',
      agentTasksPerMonth: r(1200, 1800, 2400), inputTokensPerTask: r(12000, 24000, 48000), outputTokensPerTask: r(1500, 3000, 6000),
      humanReviewMinutesPerMonth: r(1200, 1800, 2400), oversightHoursPerMonth: r(10, 15, 20),
      assumptions: Array.from({ length: L.assumptionsPerRole }, () => words(L.assumptionWords)),
    })),
    globalAssumptions: Array.from({ length: L.globalAssumptionsMax }, () => words(L.assumptionWords)),
  };
}

const { inventory, assessment } = splitStep1(brokerage.step1);
const CALLS: Array<{ name: string; step: 1 | 2 | 3 | 4 | 5; maxTokens: number; expected: unknown }> = [
  { name: 'step 1 task list', step: 1, maxTokens: CREW_STEPS[1].maxTokens, expected: inventory },
  { name: 'step 1 assessment', step: 1, maxTokens: CREW_STEPS[1].assessmentMaxTokens!, expected: assessment },
  { name: 'step 2 roles', step: 2, maxTokens: CREW_STEPS[2].maxTokens, expected: step2AtCaps() },
  { name: 'step 3 connectors', step: 3, maxTokens: CREW_STEPS[3].maxTokens, expected: step3AtCaps() },
  { name: 'step 4 gates', step: 4, maxTokens: CREW_STEPS[4].maxTokens, expected: step4GatesAtCaps() },
  { name: 'step 4 risks and pilot steps', step: 4, maxTokens: CREW_STEPS[4].planMaxTokens!, expected: step4PlanAtCaps() },
  { name: 'step 5 workload', step: 5, maxTokens: CREW_STEPS[5].maxTokens, expected: step5AtCaps() },
];

describe('every crew call on the 14-person brokerage fits well inside its max_tokens and the 24 s timeout (D-51)', () => {
  test.each(CALLS)('$name: expected answer is under 75% of max_tokens', ({ maxTokens, expected }) => {
    expect(MAX_TOKENS_HEADROOM).toBe(0.75);
    expect(tokensOf(expected)).toBeLessThanOrEqual(Math.floor(maxTokens * MAX_TOKENS_HEADROOM));
  });

  test.each(CALLS)('$name: even an answer that used all of max_tokens ends inside the 24 s call timeout', ({ step, maxTokens }) => {
    const speed = ASSUMED_OUTPUT_TOKENS_PER_SECOND[CREW_STEPS[step].model];
    expect(maxTokens / speed + ASSUMED_FIRST_TOKEN_SECONDS).toBeLessThan(SDK_TIMEOUT_MS / 1000);
  });

  test('step 4 as one answer at its old caps (20 gates, 3 risks per role, long texts) would not fit: the live failure', () => {
    const old = {
      schemaVersion: '2',
      gates: Array.from({ length: 20 }, (_, i) => ({ ...(step4GatesAtCaps() as { gates: object[] }).gates[0]!, id: `G${i + 1}`, trigger: words(22), whatApproverSees: words(20) })),
      roleRisks: Array.from({ length: AI_ROLES * 3 }, (_, i) => ({ roleId: `R${(i % AI_ROLES) + 1}`, risk: words(22), mitigation: words(26), severity: 'high' })),
      pilotSuggestions: (step4PlanAtCaps() as { pilotSuggestions: unknown[] }).pilotSuggestions,
    };
    expect(tokensOf(old)).toBeGreaterThan(3000);
  });

  test('the caps the budget assumes are the caps the prompts state', () => {
    const p = specPrompts();
    expect(p[4]).toMatch(new RegExp(`At most ${STEP4_LIMITS.modelGatesMax} gates`));
    expect(p[4]).toMatch(new RegExp(`trigger: at most ${STEP4_LIMITS.triggerWords} words`));
    expect(p[4]).toMatch(new RegExp(`whatApproverSees: at most ${STEP4_LIMITS.approverSeesWords} words`));
    expect(p[4]).toMatch(/at most one other gate per role/);
    expect(p[4]).toMatch(/by id only/);
    expect(p.plan4).toMatch(new RegExp(`at most ${STEP4_LIMITS.risksPerRole} per role and ${STEP4_LIMITS.risksMax} in all`));
    expect(p.plan4).toMatch(new RegExp(`risk: at most ${STEP4_LIMITS.riskWords} words`));
    expect(p.plan4).toMatch(new RegExp(`mitigation: at most ${STEP4_LIMITS.mitigationWords} words`));
    expect(p[3]).toMatch(new RegExp(`at most ${STEP3_LIMITS.connectorsPerRole} connectors per role and ${STEP3_LIMITS.scopesPerConnector} scopes`));
    expect(p[3]).toMatch(new RegExp(`purpose at most ${STEP3_LIMITS.purposeWords}`));
    expect(p[5]).toMatch(new RegExp(`at most ${STEP5_LIMITS.assumptionsPerRole} per role and ${STEP5_LIMITS.globalAssumptionsMax} global`));
    expect(p[5]).toMatch(new RegExp(`each at most ${STEP5_LIMITS.assumptionWords} words`));
    expect(p[2]).toMatch(/At most 12 roles/);
  });

  test('the brokerage shape the budget uses is realistic: 12 roles, 7 of them agent or hybrid, 5 people roles', () => {
    expect(AI_ROLES + PEOPLE_ROLES).toBe(12);
    expect(brokerage.step1.business.headcount).toBe(14);
  });
});
