// Rasterizes the LumenAI app icons with headless Chromium (Playwright).
// Run: NODE_PATH=/opt/node-tools/node_modules node scripts/build-icons.mjs
// (or with `playwright` installed locally). Output is committed; this is not part of the Netlify build.
// Placeholder mark (an org-chart glyph) until Sable's 1024x1024 master is final:
// if site/assets/brand/app-icon.svg exists it is used for the "any" and maskable art instead.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'site', 'icons');
mkdirSync(out, { recursive: true });

const NAVY = '#0B1F3A';
const SKY = '#7CC4FF';
const WHITE = '#FFFFFF';

// The mark lives in a 100x100 box centered at (50,50). `scale` shrinks it around the center.
const mark = (scale) => `
  <g transform="translate(50 50) scale(${scale}) translate(-50 -50)" fill="none" stroke="${WHITE}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M50 34 V50 M24 66 V50 H76 V66"/>
    <circle cx="50" cy="24" r="10" fill="${SKY}" stroke="none"/>
    <rect x="14" y="66" width="20" height="16" rx="5" fill="${WHITE}" stroke="none"/>
    <rect x="66" y="66" width="20" height="16" rx="5" fill="${WHITE}" stroke="none"/>
    <rect x="40" y="66" width="20" height="16" rx="5" fill="${WHITE}" stroke="none"/>
    <path d="M50 50 V66"/>
  </g>`;
const bg = (radius) => `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#15305C"/><stop offset="1" stop-color="${NAVY}"/></linearGradient></defs>
  <rect width="100" height="100" rx="${radius}" fill="url(#g)"/>`;
const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="1024" height="1024">${inner}</svg>\n`;

const brandMaster = path.join(root, 'site', 'assets', 'brand', 'app-icon.svg');
// Sable's master is a full-bleed opaque square whose mark sits inside the maskable safe circle,
// so one master serves any, maskable and apple-touch (the OS applies its own mask or rounding).
const master = existsSync(brandMaster) ? readFileSync(brandMaster, 'utf8') : null;
const variants = master
  ? { any: master, maskable: master, apple: master }
  : { any: svg(bg(22) + mark(1.0)), maskable: svg(bg(0) + mark(0.62)), apple: svg(bg(0) + mark(0.82)) }; // placeholder art
writeFileSync(path.join(out, 'source.svg'), variants.any);
writeFileSync(path.join(out, 'favicon.svg'), master
  ? master.replace(/ width="1024" height="1024"/, '')
  : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${bg(22) + mark(1.0)}</svg>\n`);

const targets = [
  ['icon-192.png', 'any', 192], ['icon-512.png', 'any', 512],
  ['maskable-192.png', 'maskable', 192], ['maskable-512.png', 'maskable', 512],
  ['apple-touch-icon.png', 'apple', 180],
  ['favicon-16.png', 'any', 16], ['favicon-32.png', 'any', 32], ['favicon-48.png', 'any', 48],
];
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [file, kind, size] of targets) {
  await page.setViewportSize({ width: size, height: size });
  const body = variants[kind].replace(/width="1024" height="1024"/, `width="${size}" height="${size}"`).replace(/<\?xml[^>]*\?>/, '');
  await page.setContent(`<html><body style="margin:0;background:transparent">${body}</body></html>`);
  const buf = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  writeFileSync(path.join(out, file), buf);
}
await browser.close();

// favicon.ico: PNG-compressed ICO with 16, 32, 48 (PNG-in-ICO is valid since Windows Vista).
const sizes = [16, 32, 48];
const pngs = sizes.map((s) => readFileSync(path.join(out, `favicon-${s}.png`)));
const header = Buffer.alloc(6); header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
let offset = 6 + 16 * sizes.length;
const dir = sizes.map((s, i) => {
  const e = Buffer.alloc(16);
  e[0] = s; e[1] = s; e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
  e.writeUInt32LE(pngs[i].length, 8); e.writeUInt32LE(offset, 12);
  offset += pngs[i].length;
  return e;
});
writeFileSync(path.join(root, 'site', 'favicon.ico'), Buffer.concat([header, ...dir, ...pngs]));
const { unlinkSync } = await import('node:fs');
for (const s of sizes) unlinkSync(path.join(out, `favicon-${s}.png`));
console.log('icons written to site/icons and site/favicon.ico');
