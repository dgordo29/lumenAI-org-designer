// Landing page (/): no API call, no sign-in wall (D-15). Text comes from copy.json.
import { h } from './lib/dom';
import { copy, copyArray, mountShell } from './lib/shell';

interface Member { id: string; n: number; name: string; job: string; tagline: string }

async function main(): Promise<void> {
  await mountShell({ page: 'home' });
  const value = document.getElementById('value-grid');
  if (value) {
    for (const v of copyArray<{ title: string; body: string }>('landing.value')) {
      value.append(h('li', {}, h('div', { class: 'card stack stack--sm' }, h('h3', {}, v.title), h('p', { class: 'muted' }, v.body))));
    }
  }
  const crew = document.getElementById('home-crew');
  if (crew) {
    for (const m of copyArray<Member>('crew.members')) {
      crew.append(h('li', {}, h('div', { class: 'card crew-card' },
        h('img', { class: 'crew-avatar', src: `/assets/brand/crew/${m.id}.svg`, alt: '', width: '72', height: '72', loading: 'lazy' }),
        h('div', {}, h('h3', {}, m.name), h('p', { class: 'muted small' }, `${copy('crew.stepLabel', { n: m.n })} · ${m.job}`), h('p', {}, m.tagline)))));
    }
  }
}
void main();
