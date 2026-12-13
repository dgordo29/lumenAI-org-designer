#!/usr/bin/env node
// Did a wage refresh change anything that matters? Compares two snapshots while ignoring bookkeeping fields
// (when the fetch ran and how many queries it used), so a re-fetch of identical BLS data opens no pull request.
// Usage: node scripts/wages-changed.mjs <old.json> <new.json>   -> prints "changed" or "unchanged" (exit 0 either way)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const IGNORED = new Set(['generatedAt', 'fetchedAt', 'queriesUsed']);

/** Copy of a snapshot without the fields that change on every run. */
export function wageContent(snapshot) {
  const strip = (v) => {
    if (Array.isArray(v)) return v.map(strip);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => !IGNORED.has(k)).map(([k, x]) => [k, strip(x)]));
    return v;
  };
  return strip(snapshot);
}

export const wagesChanged = (oldSnap, newSnap) => JSON.stringify(wageContent(oldSnap)) !== JSON.stringify(wageContent(newSnap));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [oldPath, newPath] = process.argv.slice(2);
  if (!oldPath || !newPath) { console.error('usage: wages-changed.mjs <old.json> <new.json>'); process.exit(2); }
  const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
  console.log(wagesChanged(read(oldPath), read(newPath)) ? 'changed' : 'unchanged');
}
