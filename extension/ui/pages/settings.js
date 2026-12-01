import { api, h, icon, switchEl, guarded, toast, applyTheme, download, pickFile } from '../lib/ui.js';
import { head, section } from './common.js';
import { refreshNav } from '../dashboard.js';

export async function render(root) {
  const { settings } = await api('getSettings');
  const reload = () => { root.replaceChildren(); render(root); };
  const set = (patch, msg) => guarded(() => api('updateSettings', patch), msg);

  root.append(
    head('Settings', 'Appearance, behaviour and your data.'),
    section('Appearance'),
    h('div.card', h('div.feat', h('div.grow', h('div.t', 'Theme'), h('div.s', 'Dark is the default. “System” follows your operating system.')),
      h('div.tabs', [['dark', 'Dark'], ['light', 'Light'], ['system', 'System']].map(([v, l]) => h('button' + (settings.theme === v ? '.on' : ''), { onclick: async () => { await set({ theme: v }); applyTheme(v); reload(); } }, l))))),
    section('Behaviour'),
    h('div.card',
      feat('Show blocked count on the toolbar icon', 'Number of requests blocked on the current tab.', settings.badge, (on) => set({ badge: on }, 'Saved')),
      feat('Smart Detection', 'Analyse pages locally to find ads that filter lists miss.', settings.smartDetection, (on) => api('setSmartEnabled', on).then(() => toast('Saved'))),
      feat('Point out important issues', 'Show a notice in the popup when lists fail to update or suggestions need review.', settings.notifyImportant, (on) => set({ notifyImportant: on }, 'Saved')),
      h('div.feat', h('div.grow', h('div.t', 'Network rule budget'), h('div.s', 'Chrome allows 30,000 dynamic rules per extension. Lowering this frees memory on slow devices; lists are trimmed in priority order (security lists first).')),
        h('select', { style: { width: '180px' }, onchange: async (e) => { await set({ ruleBudget: Number(e.target.value) }, 'Rules rebuilt'); } },
          [[0, 'Automatic (max)'], [20000, '20,000'], [10000, '10,000'], [5000, '5,000']].map(([v, l]) => h('option', { value: v, selected: settings.ruleBudget === v }, l))))),
    section('Backup'),
    h('div.card.card-pad', h('p.small.text-2', { style: { marginTop: 0 } }, 'Export settings, website exceptions, custom rules, custom lists and Smart Detection learning to a file. Statistics are not included.'),
      h('div.row',
        h('button.btn', { onclick: async () => download(`aegis-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(await api('exportAll'), null, 2), 'application/json') }, icon('download'), 'Export backup'),
        h('button.btn', { onclick: async () => { const t = await pickFile('.json,application/json'); if (!t) return; let data; try { data = JSON.parse(t); } catch { return toast('That file is not valid JSON', { bad: true }); } await guarded(() => api('importAll', data), 'Backup restored'); refreshNav(); reload(); } }, icon('upload'), 'Import backup'))),
    section('Reset'),
    h('div.card.card-pad', h('div.spread', h('div', h('b', 'Reset Aegis Shield'), h('div.small.muted', 'Deletes all settings, rules, exceptions, statistics and learning, then re-downloads the default lists.')),
      h('button.btn.danger', { onclick: async () => { if (confirm('Reset everything? This cannot be undone.')) { await guarded(() => api('resetAll'), 'Aegis Shield was reset'); refreshNav(); reload(); } } }, 'Reset everything'))),
  );
}
function feat(t, s, on, fn) { return h('div.feat', h('div.grow', h('div.t', t), h('div.s', s)), switchEl(on, fn, { label: t })); }
