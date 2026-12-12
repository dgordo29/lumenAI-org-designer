// Rook W3-13: external links built from report data are https only, in the browser helper and in the schema.
import { describe, expect, test } from 'vitest';
import { httpsHref } from '../../src/web/lib/dom.ts';
import { SourcedUsdRange } from '../../netlify/functions/_lib/schemas/common.ts';

describe('httpsHref', () => {
  test('keeps absolute https URLs', () => {
    expect(httpsHref('https://www.appfolio.com/pricing')).toBe('https://www.appfolio.com/pricing');
  });
  test('refuses script, data, http, relative and credentialed URLs', () => {
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'data:text/html,<script>1</script>',
      'http://example.com', '/relative', '//evil.com', 'https://user:pw@evil.com', '', null, 42]) expect(httpsHref(bad)).toBeNull();
  });
});

describe('SourcedUsdRange.source', () => {
  const base = { low: 1, high: 2, checked: '2026-12-01' };
  test('https passes; javascript: and http: fail', () => {
    expect(SourcedUsdRange.safeParse({ ...base, source: 'https://a.example/p' }).success).toBe(true);
    expect(SourcedUsdRange.safeParse({ ...base, source: 'javascript:alert(1)' }).success).toBe(false);
    expect(SourcedUsdRange.safeParse({ ...base, source: 'http://a.example/p' }).success).toBe(false);
  });
});
