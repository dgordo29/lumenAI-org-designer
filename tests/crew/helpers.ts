// Shared loaders for crew tests: static data from data/ and docs/, the prompt manifest, fixtures.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCatalog, parsePlaceHints } from '../../netlify/functions/_lib/crew/catalog.ts';
import { extractSystemPrompt, type SpecPrompts, type StaticData } from '../../netlify/functions/_lib/crew/prompts.ts';
import { CREW_STEPS } from '../../netlify/functions/_lib/crew/config.ts';
import { occupations } from '../../netlify/functions/_lib/wages.ts';
import type { StepNumber } from '../../netlify/functions/_lib/crew/schemas.ts';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const readJson = <T = any>(p: string): T => JSON.parse(readFileSync(path.join(ROOT, p), 'utf8')) as T;
export const readText = (p: string): string => readFileSync(path.join(ROOT, p), 'utf8');

export function staticData(): StaticData {
  return {
    catalog: parseCatalog(readJson('data/connectors.json')),
    placeHints: parsePlaceHints(readJson('data/place-hints.json')),
    // The server-side 44-occupation list (data/occupations.json via wages.ts), same as the functions use.
    occupations: occupations().map((o) => ({ soc: o.soc, title: o.title })),
    pricingModels: Object.keys(readJson('data/pricing.json').models),
    defaultReviewMinutes: 3,
  };
}

/** Spec prompts read straight from crew/*.md (the manifest generator does the same extraction). */
export function specPrompts(): SpecPrompts {
  const out = {} as SpecPrompts;
  for (const step of [1, 2, 3, 4, 5] as StepNumber[]) out[step] = extractSystemPrompt(readText(`crew/${CREW_STEPS[step].specFile}`));
  out.assessment1 = extractSystemPrompt(readText(`crew/${CREW_STEPS[1].specFile}`), 'Assessment prompt');
  out.plan4 = extractSystemPrompt(readText(`crew/${CREW_STEPS[4].specFile}`), 'Plan prompt');
  return out;
}

export interface CrewFixture { input: { description: string; metroAreaCode: string | null; headcountHint: number | null }; steps: Record<string, unknown> }
export const bayside = (): CrewFixture => readJson('tests/fixtures/claude/bayside-keys.json');
export const delray = (): CrewFixture => readJson('tests/fixtures/claude/pm-delray-14-reference.json');

export const outputsOf = (fx: CrewFixture) =>
  Object.fromEntries(Object.entries(fx.steps).map(([k, v]) => [Number(k), v])) as Partial<Record<StepNumber, unknown>>;
