// Copy lookup. All UI words live in site/content/copy.json (Wren); lib/shell.ts loads and fills them.
// With a `fallback`, copyOr() uses the English default only when copy.json has no such key yet
// (each such key is listed in the handoff for Wren to add).
import { copy, copyOr } from '../shell';

export type Tokens = Record<string, string | number>;

export function t(path: string, tokens?: Tokens, fallback?: string): string {
  return fallback === undefined ? copy(path, tokens) : copyOr(path, fallback, tokens);
}
