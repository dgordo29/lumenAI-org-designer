// Connector catalog (data/connectors.json) and the high-risk rules built on it (Rook W3-06).
// Any scope that can move money or send messages outside the business must be high-risk, and the
// step-4 coverage check must force the matching hard gate whatever the model wrote.
import { describe, expect, test } from 'vitest';
import { hardGateForConnector, isHighRiskConnector } from '../../netlify/functions/_lib/crew/catalog.ts';
import { replayRun } from '../../netlify/functions/_lib/crew/replay.ts';
import { delray, outputsOf, readJson, specPrompts, staticData } from './helpers.ts';

const data = staticData();
const catalog = data.catalog;

/**
 * Scopes that can move money or send outward, by vendor naming. Full-access accounting scopes are
 * listed by name because they don't say "write" (QuickBooks' single scope can create payments).
 */
const MONEY_OR_OUTWARD = [
  /(^|[:._])(send|compose|publish)$/i,
  /(payment|charge|refund|payroll|bank|transfer|payout|bill|invoice)s?[:_.]?(write|create|send|pay)$/i,
  /^ads_budget:write$/i,
  /^PAYMENTS_WRITE$/,
];
const FULL_ACCESS_MONEY_SCOPES = new Set(['com.intuit.quickbooks.accounting', 'accounting.transactions']);
const movesMoneyOrSends = (s: string) => FULL_ACCESS_MONEY_SCOPES.has(s) || MONEY_OR_OUTWARD.some((p) => p.test(s));

describe('catalog high-risk scopes', () => {
  test('Rook W3-06: the named scopes are listed as high-risk', () => {
    const scopes = (id: string) => catalog.connectors.find((c) => c.id === id)!.highRiskScopes;
    expect(scopes('quickbooks-online')).toContain('com.intuit.quickbooks.accounting');
    expect(scopes('gmail')).toContain('gmail.compose');
    expect(scopes('twilio')).toContain('messages:send');
  });

  test('every catalog scope that can move money or send outward is in highRiskScopes', () => {
    const missing: string[] = [];
    for (const c of catalog.connectors) {
      for (const s of c.typicalScopes) if (movesMoneyOrSends(s) && !c.highRiskScopes.includes(s)) missing.push(`${c.id}: ${s}`);
    }
    expect(missing).toEqual([]);
  });

  test('a connector using such a scope is high-risk even with read access', () => {
    for (const c of catalog.connectors) {
      for (const s of c.highRiskScopes) {
        expect(isHighRiskConnector({ catalogId: c.id, access: 'read', scopes: [s] }, catalog), `${c.id} ${s}`).toBe(true);
      }
    }
  });

  test('read-only scopes stay low risk', () => {
    expect(isHighRiskConnector({ catalogId: 'gmail', access: 'read', scopes: ['gmail.readonly'] }, catalog)).toBe(false);
    expect(isHighRiskConnector({ catalogId: 'twilio', access: 'read', scopes: ['messages:read'] }, catalog)).toBe(false);
  });

  test('each high-risk system maps to the right hard gate', () => {
    expect(hardGateForConnector('quickbooks-online', catalog)).toBe('money_movement');
    expect(hardGateForConnector('gmail', catalog)).toBe('external_message');
    expect(hardGateForConnector('twilio', catalog)).toBe('external_message');
    expect(hardGateForConnector('mailchimp', catalog)).toBe('external_message');
    expect(hardGateForConnector('meta-ads', catalog)).toBe('public_content');
    expect(hardGateForConnector('docusign', catalog)).toBe('contract_pricing');
    expect(hardGateForConnector(null, catalog)).toBe('money_movement');
  });

  test('the file parses and every non-unknown MCP status has a source', () => {
    const raw = readJson('data/connectors.json');
    expect(raw.connectors.length).toBe(catalog.connectors.length);
    for (const c of catalog.connectors) if (c.mcp.status !== 'unknown') expect(c.mcp.source, c.id).toBeTruthy();
  });
});

describe('step 4 forces a hard gate for these scopes (Approval Officer coverage check)', () => {
  test('Gmail compose, Twilio send and the full QuickBooks scope on an ungated agent role get gates added by code', async () => {
    const fx = delray();
    const outputs = outputsOf(fx);
    const s3 = structuredClone(outputs[3]) as { roleConnectors: Array<{ roleId: string; connectors: unknown[]; dataTouched: string[] }> };
    const r11 = s3.roleConnectors.find((rc) => rc.roleId === 'R11')!;
    r11.connectors.push(
      { catalogId: 'gmail', name: 'Gmail', purpose: 'Draft report cover notes to owners', access: 'read_write', scopes: ['gmail.compose'], required: false },
      { catalogId: 'twilio', name: 'Twilio', purpose: 'Text owners that reports are ready', access: 'write', scopes: ['messages:send'], required: false },
      { catalogId: 'quickbooks-online', name: 'QuickBooks Online', purpose: 'Read company totals for reports', access: 'read', scopes: ['com.intuit.quickbooks.accounting'], required: false },
    );
    const { results } = await replayRun({ runId: 'w306', input: fx.input, outputs: { ...outputs, 3: s3 }, deps: { prompts: specPrompts(), data, makeCanary: () => 'LMN-w306' } });
    const rc = results[3]!.output.roleConnectors.find((x) => x.roleId === 'R11')!;
    expect(rc.connectors.filter((c) => ['gmail', 'twilio', 'quickbooks-online'].includes(c.catalogId ?? ''))).toHaveLength(3);
    const added = results[4]!.output.gates.filter((g) => (results[4]!.annotations.autoAddedGateIds ?? []).includes(g.id) && g.roleId === 'R11');
    expect(added.map((g) => g.hardGate).sort()).toEqual(['external_message', 'money_movement']);
    for (const g of added) expect(g.approverRoleId).toBe('owner');
    expect(results[4]!.codeNotes.join(' ')).toMatch(/high-risk access to Gmail; high-risk access to Twilio/);
  });
});

describe('Slack posting to outside parties (Rook second pass)', () => {
  const withSlack = async (access: 'read' | 'read_write', customerFacing: boolean) => {
    const fx = delray();
    const outputs = outputsOf(fx);
    const s1 = structuredClone(outputs[1]) as { processes: Array<{ tasks: Array<{ id: string; customerFacing: boolean }> }> };
    for (const p of s1.processes) for (const t of p.tasks) if (t.id === 'T18') t.customerFacing = customerFacing;
    const s3 = structuredClone(outputs[3]) as { roleConnectors: Array<{ roleId: string; connectors: unknown[] }> };
    s3.roleConnectors.find((rc) => rc.roleId === 'R11')!.connectors.push(
      { catalogId: 'slack', name: 'Slack', purpose: 'Post report summaries to a channel shared with owners', access, scopes: access === 'read' ? ['channels:history'] : ['chat:write'], required: false });
    const { results } = await replayRun({ runId: 'slack', input: fx.input, outputs: { ...outputs, 1: s1, 3: s3 }, deps: { prompts: specPrompts(), data, makeCanary: () => 'LMN-slack' } });
    return results;
  };
  test('chat:write alone stays low risk', () => {
    expect(isHighRiskConnector({ catalogId: 'slack', access: 'read_write', scopes: ['chat:write'] }, catalog)).toBe(false);
  });
  test('a role with a customer-facing task and Slack write access gets an external_message gate on that task', async () => {
    const r = await withSlack('read_write', true);
    const added = r[4]!.output.gates.filter((g) => (r[4]!.annotations.autoAddedGateIds ?? []).includes(g.id));
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ roleId: 'R11', hardGate: 'external_message', taskIds: ['T18'] });
    expect(r[4]!.codeNotes.join(' ')).toMatch(/can post through Slack/);
  });
  test('internal-only tasks or read-only Slack access add nothing', async () => {
    for (const [access, cf] of [['read_write', false], ['read', true]] as const) {
      const r = await withSlack(access, cf);
      expect(r[4]!.annotations.autoAddedGateIds ?? [], `${access} ${cf}`).toEqual([]);
    }
  });
});
