import { api, h, icon, ago, switchEl, guarded, toast } from '../lib/ui.js';
import { head, section, notice } from './common.js';

export async function render(root, params) {
  const sites = await api('getSites');
  const focus = params?.get('host');
  const reload = () => { root.replaceChildren(); render(root, focus ? new URLSearchParams('host=' + focus) : null); };

  root.append(head('Website Exceptions', 'Turn protection down for specific websites when something does not work. Malware and phishing protection always stays on unless you turn it off globally.'));

  if (focus) root.append(await troubleshooter(focus, sites, reload));

  const input = h('input', { type: 'text', placeholder: 'example.com' });
  const kind = h('select', { style: { width: '260px' } }, [['disabled', 'Turn off all ad & tracker blocking'], ['noCosmetic', 'Turn off element hiding only'], ['noNetwork', 'Turn off network blocking only']].map(([v, l]) => h('option', { value: v }, l)));
  root.append(section('Add an exception'), h('div.card.card-pad', h('div.grid', { style: { gridTemplateColumns: '1fr 260px auto', alignItems: 'center' } }, input, kind,
    h('button.btn.primary', { onclick: async () => { const host = input.value.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, ''); if (!host) return; await guarded(() => api('setSite', host, { [kind.value]: true }), `Exception added for ${host}`); reload(); } }, 'Add'))));

  const entries = Object.entries(sites).sort((a, b) => (b[1].added || 0) - (a[1].added || 0));
  root.append(section(`Exceptions (${entries.length})`));
  if (!entries.length) { root.append(h('div.card', h('div.empty', icon('globe'), h('div', 'No exceptions. Every website gets full protection.')))); return; }
  root.append(h('div.card', h('table.tbl',
    h('thead', h('tr', h('th', 'Website'), h('th', 'All blocking off'), h('th', 'Element hiding off'), h('th', 'Network blocking off'), h('th', 'Expires'), h('th', ''))),
    h('tbody', entries.map(([host, e]) => h('tr',
      h('td', h('b', host)),
      h('td', switchEl(e.disabled, async (on) => { await api('setSite', host, { disabled: on }); reload(); }, { label: 'All blocking off' })),
      h('td', switchEl(e.noCosmetic, async (on) => { await api('setSite', host, { noCosmetic: on }); reload(); }, { label: 'Element hiding off' })),
      h('td', switchEl(e.noNetwork, async (on) => { await api('setSite', host, { noNetwork: on }); reload(); }, { label: 'Network blocking off' })),
      h('td.small.muted', e.until ? ago(e.until) : 'Never'),
      h('td', h('button.btn.sm.ghost', { onclick: async () => { await api('removeSite', host); toast(`Full protection restored on ${host}`); reload(); } }, 'Remove'))))))));
}

async function troubleshooter(host, sites, reload) {
  const t = await api('troubleshoot', host);
  const temp = async (patch, label) => { await guarded(() => api('setSite', host, { ...patch, until: Date.now() + 3600e3 }), label + ' for 1 hour — reload the site to check'); reload(); };
  const blocked = Object.entries(t.blockedHosts).sort((a, b) => b[1] - a[1]);
  return h('div.card.card-pad', { style: { marginBottom: '8px', borderColor: 'var(--accent)' } },
    h('div.spread', h('h3', `Fix ${host}`), t.site ? h('span.chip.warn', 'Has an exception') : h('span.chip.good', 'Full protection')),
    h('p.small.text-2', 'Try these steps in order. Each is reversible, and malware protection stays on.'),
    h('div.grid.g2',
      step('1', 'Undo rules created for this site', `${t.customRules.length} custom rule(s) and ${t.smartRules.filter((s) => s.status === 'auto').length} Smart Detection auto-hide(s) apply here.`,
        h('button.btn.sm', { disabled: !t.customRules.length && !t.smartRules.length, onclick: async () => { const r = await guarded(() => api('restoreDefaults', host)); toast(`Restored default filtering (${r.removedRules} rule(s) removed)`); reload(); } }, 'Restore default filtering')),
      step('2', 'Turn off element hiding for 1 hour', 'Fixes missing buttons, menus or layout problems.', h('button.btn.sm', { onclick: () => temp({ noCosmetic: true }, 'Element hiding off') }, 'Try it')),
      step('3', 'Turn off network blocking for 1 hour', 'Fixes videos, logins, comments or checkouts that will not load.', h('button.btn.sm', { onclick: () => temp({ noNetwork: true }, 'Network blocking off') }, 'Try it')),
      step('4', 'Turn off protection on this site', 'Keeps ads and trackers allowed here until you change it.', h('button.btn.sm', { onclick: async () => { await guarded(() => api('setSite', host, { disabled: true }), `Protection off on ${host}`); reload(); } }, 'Turn off'))),
    blocked.length ? h('details', { style: { marginTop: '14px' } }, h('summary', `Hosts blocked on the open tab (${blocked.length}) — possible over-blocking candidates`),
      h('div.small.mono', { style: { marginTop: '8px' } }, blocked.slice(0, 20).map(([hh, n]) => h('div', `${hh} — ${n} request(s)`)))) : null,
    t.customRules.length ? h('details', { style: { marginTop: '8px' } }, h('summary', 'Custom rules affecting this site'), h('div', t.customRules.map((r) => h('div', h('span.rule-code', r.raw))))) : null,
    h('div.row', { style: { marginTop: '14px' } },
      h('button.btn.sm', { onclick: async () => { await navigator.clipboard.writeText(t.report); toast('Troubleshooting report copied. It stays on your device unless you paste it somewhere.'); } }, 'Copy troubleshooting report'),
      h('span.tiny.muted', 'Reporting is local: Aegis never uploads reports. You can share the copied text with a list maintainer if you wish.')));
}
function step(n, t, s, btn) {
  return h('div.card.card-pad', { style: { boxShadow: 'none', background: 'var(--surface-2)' } }, h('div.row', h('span.chip.accent', n), h('b', t)), h('div.small.muted', { style: { margin: '6px 0 10px' } }, s), btn);
}
