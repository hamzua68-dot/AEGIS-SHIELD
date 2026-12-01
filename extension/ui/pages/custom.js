import { api, h, icon, ago, switchEl, guarded, toast, download, pickFile } from '../lib/ui.js';
import { head, section } from './common.js';

let mode = 'simple';
const KIND = { network: 'Blocks requests', 'network-allow': 'Allows requests', cosmetic: 'Hides elements', 'cosmetic-exception': 'Stops hiding', scriptlet: 'Script protection', popup: 'Pop-up' };

export async function render(root) {
  const { rules, history } = await api('getCustomRules');
  const reload = async () => { root.replaceChildren(); await render(root); };

  root.append(head('Custom Rules', 'Your own rules. They apply on top of the filter lists and are never overwritten by updates.',
    h('button.btn', { onclick: async () => download('aegis-custom-rules.txt', await api('exportCustomRules')) }, icon('download'), 'Export'),
    h('button.btn', { onclick: async () => { const t = await pickFile('.txt,text/plain'); if (!t) return; const r = await guarded(() => api('addCustomRules', t, { source: 'import' })); toast(`Imported ${r.added.length} rules${r.errors.length ? `, ${r.errors.length} skipped as invalid` : ''}${r.skipped.length ? `, ${r.skipped.length} duplicates` : ''}`); reload(); } }, icon('upload'), 'Import'),
    history.length ? h('button.btn', { onclick: async () => { const r = await api('undoCustom'); toast(r ? `Undone: ${r.op} ${r.label}` : 'Nothing to undo'); reload(); } }, icon('undo'), 'Undo last change') : null));

  root.append(h('div.tabs', { style: { marginBottom: '14px' } },
    h('button' + (mode === 'simple' ? '.on' : ''), { onclick: () => { mode = 'simple'; reload(); } }, 'Quick rules'),
    h('button' + (mode === 'advanced' ? '.on' : ''), { onclick: () => { mode = 'advanced'; reload(); } }, 'Advanced editor')));
  root.append(mode === 'simple' ? simple(reload) : advanced(reload));

  root.append(section(`Your rules (${rules.length})`));
  if (!rules.length) { root.append(h('div.card', h('div.empty', icon('code'), h('div', 'No custom rules yet. Rules you approve from Smart Detection, the Scanner or “Report a missed ad” appear here too.')))); return; }
  root.append(h('div.card', h('table.tbl',
    h('thead', h('tr', h('th', 'Rule'), h('th', 'What it does'), h('th', 'Source'), h('th', 'Added'), h('th', ''), h('th', 'On'))),
    h('tbody', rules.slice().reverse().map((r) => {
      const expired = r.expiresAt && r.expiresAt < Date.now();
      return h('tr',
        h('td', { style: { maxWidth: '320px' } }, h('span.rule-code', r.raw), r.expiresAt ? h('div.tiny.muted', expired ? 'Expired' : `Temporary · expires ${ago(r.expiresAt)}`) : null),
        h('td.small', h('div', KIND[r.kind] || r.kind), h('div.tiny.muted', r.explain), r.reason ? h('div.tiny.muted', 'Why: ' + r.reason) : null),
        h('td.small', r.source, r.confidence ? h('div.tiny.muted', r.confidence + ' confidence') : null, r.tested ? h('div.tiny.muted', 'previewed') : null),
        h('td.small.muted', ago(r.createdAt)),
        h('td', h('div.row', { style: { gap: '2px' } },
          h('button.btn.sm.ghost', { title: 'Edit', onclick: async () => { const v = prompt('Edit rule', r.raw); if (v && v !== r.raw) { await guarded(() => api('updateCustomRule', r.id, { raw: v }), 'Rule updated'); reload(); } } }, 'Edit'),
          h('button.btn.sm.ghost', { title: 'Delete', 'aria-label': 'Delete rule', onclick: async () => { await api('deleteCustomRules', [r.id]); toast('Rule deleted', { action: 'Undo', onAction: async () => { await api('undoCustom'); reload(); } }); reload(); } }, icon('trash')))),
        h('td', switchEl(r.enabled, async (on) => { await api('updateCustomRule', r.id, { enabled: on }); toast(on ? 'Rule enabled' : 'Rule disabled'); }, { label: 'Enable rule' })));
    })))));
}

function simple(reload) {
  const type = h('select', [['domain', 'Block a domain everywhere'], ['domain-site', 'Block a domain on one website'], ['url', 'Block URLs containing a pattern'], ['hide', 'Hide an element on a website'], ['allow', 'Never block a domain']].map(([v, l]) => h('option', { value: v }, l)));
  const a = h('input', { type: 'text' });
  const b = h('input', { type: 'text' });
  const temp = h('select', { style: { width: '170px' } }, [['0', 'Permanent'], ['1', 'For 1 hour'], ['24', 'For 1 day'], ['168', 'For 1 week']].map(([v, l]) => h('option', { value: v }, l)));
  const preview = h('div.small.muted', { style: { minHeight: '20px' } });
  const build = () => {
    const x = a.value.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, ''), y = b.value.trim();
    switch (type.value) {
      case 'domain': return x ? `||${x}^` : '';
      case 'domain-site': return x && y ? `||${x}^$domain=${y.replace(/^https?:\/\//, '').replace(/\/.*$/, '')}` : '';
      case 'url': return a.value.trim() ? a.value.trim() : '';
      case 'hide': return x && y ? `${x}##${y}` : '';
      case 'allow': return x ? `@@||${x}^` : '';
    }
    return '';
  };
  const labels = () => {
    const t = type.value;
    a.placeholder = t === 'hide' ? 'Website, e.g. news.example.com' : t === 'url' ? 'Pattern, e.g. /ads/banner_ or ||cdn.example.com/track' : 'Domain, e.g. ads.example.net';
    b.placeholder = t === 'hide' ? 'CSS selector, e.g. .sidebar-promo' : t === 'domain-site' ? 'On website, e.g. news.example.com' : '';
    b.classList.toggle('hidden', !(t === 'hide' || t === 'domain-site'));
  };
  const update = async () => {
    const rule = build();
    if (!rule) { preview.textContent = ''; return; }
    const v = await api('validateRule', rule);
    preview.replaceChildren(h('span.rule-code', rule), ' ', v.ok ? h('span', { style: { color: 'var(--good)' } }, '✓ ' + v.explain) : h('span', { style: { color: 'var(--bad)' } }, v.error));
  };
  type.onchange = () => { labels(); update(); };
  a.oninput = b.oninput = update;
  labels();
  return h('div.card.card-pad',
    h('div.grid', { style: { gridTemplateColumns: '260px 1fr 1fr 170px auto', alignItems: 'center' } }, type, a, b, temp,
      h('button.btn.primary', { onclick: async () => {
        const rule = build();
        if (!rule) return toast('Fill in the fields first', { bad: true });
        const hours = Number(temp.value);
        const r = await guarded(() => api('addCustomRules', rule, { source: 'manual', expiresAt: hours ? Date.now() + hours * 3600e3 : null }));
        if (r.errors.length) return toast(r.errors[0].error, { bad: true });
        toast(r.skipped.length ? 'That rule already exists' : 'Rule added', { action: 'Undo', onAction: async () => { await api('undoCustom'); reload(); } });
        reload();
      } }, 'Add rule')),
    preview);
}

function advanced(reload) {
  const ta = h('textarea', { rows: 10, spellcheck: false, placeholder: '! One rule per line — Adblock Plus / uBlock Origin syntax\n||ads.example.net^\nexample.com##.sponsored-box\n@@||cdn.example.com^$script\nexample.com##+js(set, adsEnabled, false)' });
  const out = h('div.small', { style: { marginTop: '10px' } });
  let timer;
  ta.oninput = () => { clearTimeout(timer); timer = setTimeout(async () => {
    const lines = ta.value.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('!')).slice(0, 50);
    const res = await Promise.all(lines.map((l) => api('validateRule', l)));
    out.replaceChildren(...lines.map((l, i) => h('div', { style: { color: res[i].ok ? 'var(--text-2)' : 'var(--bad)' } }, res[i].ok ? '✓ ' : '✗ ', h('span.mono', l), ' — ', res[i].ok ? res[i].explain : res[i].error)));
  }, 250); };
  return h('div.card.card-pad', ta, out,
    h('div.row', { style: { marginTop: '12px' } },
      h('button.btn.primary', { onclick: async () => {
        const r = await guarded(() => api('addCustomRules', ta.value, { source: 'manual' }));
        toast(`Added ${r.added.length} rule${r.added.length === 1 ? '' : 's'}${r.errors.length ? ` · ${r.errors.length} invalid line(s) skipped` : ''}`, { bad: !!r.errors.length && !r.added.length });
        if (r.added.length) reload();
      } }, 'Validate & add'),
      h('span.small.muted', 'Supported: network filters with common options, element hiding (##, #@#), :has(), and bundled scriptlets. Procedural, redirect and raw-JavaScript filters are rejected for safety.')));
}
