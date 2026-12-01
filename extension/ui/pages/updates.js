import { api, h, icon, ago, dateTime, switchEl, guarded, toast } from '../lib/ui.js';
import { head, section, kpi } from './common.js';

export async function render(root) {
  const [d, log, { settings }] = await Promise.all([api('getLists'), api('getUpdateLog'), api('getSettings')]);
  const active = d.lists.filter((l) => l.active);
  const failing = active.filter((l) => l.meta.status === 'error');
  const newest = Math.max(0, ...active.map((l) => l.meta.lastUpdated || 0));
  const oldest = Math.min(...active.map((l) => l.meta.lastUpdated || 0));
  const reload = () => { root.replaceChildren(); render(root); };
  const btn = h('button.btn.primary', { onclick: async () => { btn.disabled = true; btn.textContent = 'Checking…'; const r = await guarded(() => api('updateAllLists')); toast(`${r.updated} of ${r.attempted} lists updated`); reload(); } }, icon('refresh'), 'Check for updates now');

  root.append(
    head('Update Center', 'Filter lists update automatically in the background. Each download is validated before it replaces the previous version.', btn),
    h('div.grid.g4',
      kpi('Lists in use', String(active.length), `${failing.length} failing`),
      kpi('Last update', newest ? ago(newest) : 'never', newest ? dateTime(newest) : ''),
      kpi('Oldest list', oldest ? ago(oldest) : 'never', 'Lists respect each publisher’s expiry'),
      kpi('Extension version', chrome.runtime.getManifest().version, 'Updates through the Chrome Web Store or by reloading')),
    section('Automatic updates'),
    h('div.card',
      h('div.feat', h('div.grow', h('div.t', 'Update filter lists automatically'), h('div.s', 'Checked hourly; a list is downloaded when it is older than its expiry or your interval.')),
        switchEl(settings.autoUpdate, async (on) => { await guarded(() => api('updateSettings', { autoUpdate: on }), on ? 'Automatic updates on' : 'Automatic updates off'); })),
      h('div.feat', h('div.grow', h('div.t', 'Maximum list age'), h('div.s', 'Lists that publish a shorter expiry (e.g. URLhaus, 12 h) are refreshed sooner.')),
        h('select', { style: { width: '160px' }, onchange: async (e) => { await guarded(() => api('updateSettings', { updateIntervalHours: Number(e.target.value) }), 'Saved'); } },
          [[6, '6 hours'], [12, '12 hours'], [24, '1 day'], [72, '3 days'], [168, '1 week']].map(([v, l]) => h('option', { value: v, selected: settings.updateIntervalHours === v }, l))))),
    section('Safety checks on every update'),
    h('div.card.card-pad', h('ul.reasons', { style: { margin: 0 } },
      h('li', 'HTTPS only, from the list’s official address; credentials are never sent.'),
      h('li', 'Size limit (25 MB) and content checks — web pages or scripts are rejected.'),
      h('li', 'Must parse as a real filter list; otherwise the previous version stays active.'),
      h('li', 'Rules Chrome rejects are dropped individually instead of failing the whole update.'),
      h('li', 'Nothing in a list is executed: scriptlets only reference functions bundled with Aegis.'))),
    section('Update history'),
    h('div.card', log.length ? h('table.tbl', h('tbody', log.map((u) => h('tr', h('td.small.muted', { style: { width: '170px' } }, dateTime(u.ts)), h('td.small', u.message), h('td', u.ok ? h('span.chip.good', 'OK') : h('span.chip.bad', 'Failed'))))))
      : h('div.empty', 'No updates yet.')),
  );
}
