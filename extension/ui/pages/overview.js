import { api, h, fmt, ago, icon, barChart, dateTime } from '../lib/ui.js';
import { head, section, kpi, notice } from './common.js';

export function dailySeries(stats, days, pick) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400e3);
    const key = d.toISOString().slice(0, 10);
    const e = stats.daily[key] || {};
    out.push({ label: d.toLocaleDateString(undefined, { day: 'numeric' }), full: d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }), value: pick(e), e });
  }
  return out;
}

export async function render(root, params) {
  const ov = await api('getOverview');
  const t = ov.stats.totals;
  const listsOk = ov.lists.filter((l) => l.status === 'ok').length;
  root.append(
    head('Overview', 'Everything Aegis Shield did for you, on this device only.'),
    params.get('welcome') ? h('div', { style: { marginBottom: '16px' } }, notice(icon('shield'),
      h('b', 'You are protected. '), 'Standard Protection is already on — no setup needed. Filter lists are downloading in the background; built-in rules protect you meanwhile. ',
      h('a', { href: '#protection' }, 'Compare protection modes →'))) : null,
    h('div.card.hero-status',
      h('div.orb' + (ov.active ? '' : '.off'), icon(ov.active ? 'shield' : 'pause')),
      h('div.grow',
        h('h2', ov.active ? 'Protection is active' : ov.settings.enabled ? 'Protection is paused' : 'Protection is off'),
        h('div.text-2', `${ov.mode.label} Protection · ${listsOk}/${ov.lists.length} filter lists ready · ${fmt(ov.counts.domainsCovered)} domains and ${fmt(ov.counts.dynamic)} rules loaded`),
        ov.pending ? h('div.small', { style: { marginTop: '6px' } }, h('a', { href: '#smart' }, `${ov.pending} Smart Detection suggestion${ov.pending > 1 ? 's' : ''} waiting for review →`)) : null),
      h('a.btn', { href: '#protection' }, 'Change mode')),
    section('All-time protection', h('span.small.muted', `since ${new Date(ov.stats.since).toLocaleDateString()}`)),
    h('div.grid.g4',
      kpi('Ads blocked', fmt(t.ad), 'Ad requests stopped before loading'),
      kpi('Trackers blocked', fmt(t.tracker), 'Tracking requests stopped'),
      kpi('Elements hidden', fmt(t.hidden), 'Ad boxes & overlays removed from pages'),
      kpi('Threats & pop-ups', fmt((t.threat || 0) + (t.popups || 0)), `${fmt(t.threat || 0)} dangerous requests · ${fmt(t.popups || 0)} pop-up${t.popups === 1 ? '' : 's'}`)),
    section('Last 14 days', h('a.small', { href: '#stats' }, 'Detailed statistics →')),
    h('div.card.card-pad', h('div.label', { style: { marginBottom: '8px' } }, 'Requests blocked per day'),
      barChart(dailySeries(ov.stats, 14, (e) => (e.ad || 0) + (e.tracker || 0) + (e.threat || 0)).map((d) => ({ ...d, detail: `${d.e.ad || 0} ads · ${d.e.tracker || 0} trackers` })), { unit: 'requests' })),
    h('div.grid.g2', { style: { marginTop: '14px' } },
      h('div.card.card-pad',
        h('div.spread', h('h3', 'Filter lists'), h('a.small', { href: '#lists' }, 'Manage →')),
        h('div.stack', { style: { marginTop: '12px' } }, ov.lists.map((l) => h('div.spread.small',
          h('span.row', h('span.status-dot.' + l.status), l.name), h('span.muted', l.status === 'ok' ? 'updated ' + ago(l.lastUpdated) : l.status))))),
      h('div.card.card-pad',
        h('h3', 'Recent activity'),
        ov.log.length ? h('div.stack', { style: { marginTop: '12px' } }, ov.log.map((e) => h('div.small', h('span.muted', dateTime(e.ts) + ' · '), e.message)))
          : h('div.empty', 'Nothing yet.'))),
  );
}
