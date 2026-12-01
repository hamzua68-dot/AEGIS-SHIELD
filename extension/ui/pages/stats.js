import { api, h, fmt, barChart, hBars, toast } from '../lib/ui.js';
import { head, section, kpi, notice } from './common.js';
import { dailySeries } from './overview.js';
import { icon } from '../lib/ui.js';

let range = 14;
let metric = 'blocked';
const METRICS = {
  blocked: { label: 'Requests blocked', pick: (e) => (e.ad || 0) + (e.tracker || 0) + (e.threat || 0), unit: 'requests' },
  ad: { label: 'Ads blocked', pick: (e) => e.ad || 0, unit: 'ad requests' },
  tracker: { label: 'Trackers blocked', pick: (e) => e.tracker || 0, unit: 'tracker requests' },
  hidden: { label: 'Elements hidden', pick: (e) => e.hidden || 0, unit: 'elements' },
};

export async function render(root) {
  const st = await api('getStats');
  const settings = (await api('getSettings')).settings;
  const t = st.totals;
  const reload = () => { root.replaceChildren(); render(root); };
  const days = dailySeries(st, range, METRICS[metric].pick);
  const sum = (n, pick) => dailySeries(st, n, pick).reduce((a, d) => a + d.value, 0);
  const week = sum(7, METRICS[metric].pick), prevWeek = sum(14, METRICS[metric].pick) - week;

  root.append(
    head('Statistics', 'Real counts only. Network numbers come from Chrome reporting requests our rules blocked; hidden elements are counted on the actual page.',
      h('button.btn.ghost', { onclick: async () => { if (confirm('Reset all statistics?')) { await api('resetStats'); toast('Statistics reset'); reload(); } } }, 'Reset statistics')),
    h('div.grid.g4',
      kpi('Ads blocked', fmt(t.ad), 'Network requests'), kpi('Trackers blocked', fmt(t.tracker), 'Network requests'),
      kpi('Threats blocked', fmt(t.threat), 'Malware / phishing / miner requests'), kpi('Elements hidden', fmt(t.hidden), 'Page elements, not requests')),
    h('div.grid.g4', { style: { marginTop: '14px' } },
      kpi('Pop-ups prevented', fmt(t.popups), 'Windows/tabs closed or never opened'), kpi('Links cleaned', fmt(t.cleaned), 'Tracking parameters removed'),
      kpi('Cookies stripped', fmt(t.cookies), 'Tracker requests (Strict privacy)'), kpi('This week', fmt(week), `${METRICS[metric].label.toLowerCase()} · ${prevWeek ? (week >= prevWeek ? '+' : '') + Math.round(((week - prevWeek) / Math.max(1, prevWeek)) * 100) + '% vs last week' : 'no data for last week'}`)),
    section('Daily activity',
      h('div.tabs', Object.entries(METRICS).map(([k, m]) => h('button' + (metric === k ? '.on' : ''), { onclick: () => { metric = k; reload(); } }, m.label))),
      h('div.tabs', [7, 14, 30, 90].map((n) => h('button' + (range === n ? '.on' : ''), { onclick: () => { range = n; reload(); } }, n + 'd')))),
    h('div.card.card-pad', h('div.label', { style: { marginBottom: '8px' } }, `${METRICS[metric].label} per day`), barChart(days, { unit: METRICS[metric].unit }),
      h('details', { style: { marginTop: '10px' } }, h('summary', 'Show as table'), h('table.tbl', h('thead', h('tr', h('th', 'Day'), h('th', 'Ads'), h('th', 'Trackers'), h('th', 'Threats'), h('th', 'Hidden'), h('th', 'Pop-ups'))),
        h('tbody', dailySeries(st, range, () => 0).slice().reverse().map((d) => h('tr', h('td', d.full), ...['ad', 'tracker', 'threat', 'hidden', 'popups'].map((k) => h('td.num', String(d.e[k] || 0))))))))),
    h('div.grid.g2', { style: { marginTop: '14px' } },
      h('div.card.card-pad', h('h3', { style: { marginBottom: '12px' } }, 'Protection by category'),
        hBars([{ label: 'Ad requests blocked', value: t.ad || 0 }, { label: 'Tracker requests blocked', value: t.tracker || 0 }, { label: 'Elements hidden (cosmetic)', value: t.hidden || 0 },
          { label: 'Threat requests blocked', value: t.threat || 0 }, { label: 'Pop-ups prevented', value: t.popups || 0 }, { label: 'Links cleaned', value: t.cleaned || 0 }])),
      h('div.card.card-pad', h('h3', { style: { marginBottom: '12px' } }, 'Websites with the most blocking'),
        settings.keepSiteStats ? (Object.keys(st.sites).length ? hBars(Object.entries(st.sites).map(([s, e]) => ({ label: s, value: (e.ad || 0) + (e.tracker || 0) + (e.threat || 0), note: `${e.ad || 0} ads · ${e.tracker || 0} trackers · ${e.hidden || 0} hidden` })).sort((a, b) => b.value - a.value).slice(0, 10)) : h('div.small.muted', 'No data yet.'))
          : h('div.small.muted', 'Per-site statistics are off (Privacy page).'))),
    h('div', { style: { marginTop: '14px' } }, notice(icon('info'), h('b', 'How to read these numbers. '),
      '“Blocked” = network requests Chrome stopped because of Aegis rules. “Hidden” = elements removed from pages by element-hiding rules; the ad may already have been blocked at the network level, so the two can overlap. Ads that Smart Detection only suggested are not counted until you approve them.')),
  );
}
