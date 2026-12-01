import { api, h, icon, fmt, ago, switchEl, guarded, toast } from '../lib/ui.js';
import { head, section, kpi, notice } from './common.js';
import { refreshNav } from '../dashboard.js';

const CAT = { ad: 'Ads', tracker: 'Privacy', threat: 'Security', annoyance: 'Annoyances' };

export async function render(root) {
  const d = await api('getLists');
  const rep = d.report;
  const c = d.counts;
  const reload = async () => { root.replaceChildren(); await render(root); refreshNav(); };
  const updateAll = h('button.btn', { onclick: async () => { updateAll.disabled = true; updateAll.textContent = 'Updating…'; const r = await guarded(() => api('updateAllLists')); toast(`Updated ${r.updated} of ${r.attempted} lists`); reload(); } }, icon('refresh'), 'Update all now');

  root.append(
    head('Filter Lists', 'Trusted, community-maintained lists downloaded straight from their publishers to this device and converted into Chrome’s native blocking rules.', updateAll),
    h('div.grid.g4',
      kpi('Network rules in use', `${fmt(c.dynamic)} / ${fmt(c.dynamicLimit)}`, 'Chrome’s limit for extension rules'),
      kpi('Domains covered', fmt(c.domainsCovered), 'Many domains share one rule'),
      kpi('Duplicates removed', fmt(rep?.duplicates || 0), 'Same filter in several lists'),
      kpi('Skipped (limit)', fmt(rep?.skippedForBudget || 0), rep?.skippedForBudget ? 'Disable overlapping lists to make room' : 'Everything fits')),
    d.mode !== 'custom' ? h('div', { style: { marginTop: '14px' } }, notice(icon('info'), `Lists are chosen by your protection mode. Turning a list on or off switches you to Custom Protection. Recommended set: EasyList, EasyPrivacy, Peter Lowe’s list and URLhaus.`)) : null,
    rep?.conflicts?.length ? h('div', { style: { marginTop: '14px' } }, h('div.notice.warn', icon('alert'), h('div', h('b', `${rep.conflicts.length} conflicts detected. `), 'One list blocks a domain that another explicitly allows; the allow rule wins to protect site compatibility. ',
      h('details', h('summary', 'Show conflicts'), h('div.small.mono', rep.conflicts.slice(0, 20).map((x) => h('div', `${x.domain}: blocked by ${x.blockedBy}, allowed by ${x.allowedBy}`))))))) : null,
  );

  for (const cat of ['threat', 'ad', 'tracker', 'annoyance']) {
    const ls = d.lists.filter((l) => l.category === cat);
    if (!ls.length) continue;
    root.append(section(CAT[cat]), h('div.card', ls.map((l) => row(l, reload))));
  }

  // custom list form
  const url = h('input', { type: 'url', placeholder: 'https://example.org/filters.txt' });
  const name = h('input', { type: 'text', placeholder: 'Name (optional)' });
  const cat = h('select', ['ad', 'tracker', 'annoyance', 'threat'].map((x) => h('option', { value: x }, CAT[x])));
  root.append(section('Add a custom list'),
    h('div.card.card-pad',
      h('p.small.text-2', { style: { marginTop: 0 } }, 'Use only lists from sources you trust. Aegis accepts HTTPS lists, treats them strictly as data and never runs code from them — but a bad list can still block things you need.'),
      h('div.grid', { style: { gridTemplateColumns: '2fr 1fr 160px auto', alignItems: 'center' } }, url, name, cat,
        h('button.btn.primary', { onclick: async (e) => { e.target.disabled = true; try { await guarded(() => api('addCustomList', { url: url.value.trim(), name: name.value.trim(), category: cat.value }), 'List added and enabled'); reload(); } catch { e.target.disabled = false; } } }, 'Add list'))));
}

function row(l, reload) {
  const m = l.meta || {};
  const status = m.status === 'ok' ? h('span.chip.good', 'Up to date') : m.status === 'error' ? h('span.chip.bad', { title: m.error }, 'Update failed') : m.status === 'updating' ? h('span.chip.warn', 'Updating…') : l.selected ? h('span.chip.warn', 'Not downloaded') : h('span.chip', 'Not downloaded');
  const counts = m.counts ? `${fmt(m.counts.network)} network · ${fmt(m.counts.cosmetic)} cosmetic${m.counts.scriptlets ? ` · ${fmt(m.counts.scriptlets)} scriptlets` : ''} · ${fmt(m.counts.unsupported)} unsupported` : '';
  const use = l.inUse ? ` · ${fmt(l.inUse.rules)} Chrome rules${l.inUse.dropped ? `, ${fmt(l.inUse.dropped)} filters over limit` : ''}` : '';
  return h('div.list-item',
    h('div.grow',
      h('div.row.wrap', h('b', l.name), status, l.isCustom ? h('span.chip.accent', 'Custom') : null, l.selected && !l.active ? h('span.chip', 'Off via a protection switch') : null),
      h('div.small.text-2', l.description),
      h('div.tiny.muted', { style: { marginTop: '4px' } }, [m.lastUpdated ? `Updated ${ago(m.lastUpdated)}` : 'Never updated', counts, use].filter(Boolean).join(' · ')),
      m.status === 'error' ? h('div.tiny', { style: { color: 'var(--bad)' } }, m.error) : null,
      h('div.tiny.muted', l.license ? `License: ${l.license} · ` : '', h('a', { href: l.homepage || l.url, target: '_blank', rel: 'noreferrer' }, 'Source'))),
    h('div.row',
      h('button.btn.sm.ghost', { title: 'Update now', 'aria-label': 'Update ' + l.name, onclick: async (e) => { e.currentTarget.disabled = true; const r = await guarded(() => api('updateList', l.id)); toast(r.updated ? `${l.name} updated` : `${l.name}: update failed`, { bad: !r.updated }); reload(); } }, icon('refresh')),
      l.isCustom ? h('button.btn.sm.ghost', { title: 'Remove list', onclick: async () => { if (confirm(`Remove ${l.name}?`)) { await guarded(() => api('removeCustomList', l.id), 'List removed'); reload(); } } }, icon('trash')) : null,
      switchEl(l.selected, async (on) => { await guarded(() => api('setListEnabled', l.id, on), `${l.name} ${on ? 'enabled' : 'disabled'}`); reload(); }, { label: l.name })));
}
