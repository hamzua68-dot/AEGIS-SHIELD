import { api, h, icon, ago, switchEl, guarded, toast, confChip, riskChip } from '../lib/ui.js';
import { head, section, kpi, notice } from './common.js';
import { refreshNav } from '../dashboard.js';

const SIGNAL_NAMES = {
  knownAdHost: 'Known ad network', adClickLink: 'Ad-click links', adMarkup: 'Ad-slot markup', adLabel: '“Advertisement” labels',
  strongToken: 'Ad-like class names', weakToken: 'Weak class-name hints', iabSize: 'Standard ad sizes', thirdPartyFrame: 'Third-party frames',
  trackerHost: 'Tracker references', fakeDownload: 'Fake download buttons', clickOverlay: 'Click-hijacking layers', newsletter: 'Newsletter pop-ups',
  cookieOverlay: 'Cookie overlays', pushPrompt: 'Push prompts', genericOverlay: 'Other overlays',
};
let tab = 'pending';

export async function render(root) {
  const st = await api('getSmartState');
  const by = (s) => st.suggestions.filter((x) => x.status === s);
  const L = st.learning;
  const adjusted = Object.entries(L.weights).filter(([, w]) => w !== 1).sort((a, b) => Math.abs(b[1] - 1) - Math.abs(a[1] - 1));
  const patterns = st.suggestions.filter((s) => s.source === 'pattern');
  const policy = { off: 'Never hides anything on its own — every finding waits for you.', known: 'Hides automatically only when an ad network from your filter lists is involved; everything else waits for you.', high: 'Hides high-confidence ads automatically; medium-confidence findings wait for you.' }[st.autoPolicy];

  const tabs = [['pending', 'Needs review'], ['auto', 'Auto-hidden'], ['approved', 'Approved'], ['rejected', 'Rejected']];
  const list = by(tab);

  root.append(
    head('Smart Detection', 'Finds ads and annoyances that filter lists miss, explains why, and only blocks with strong evidence or your approval. It learns from your decisions — locally.',
      h('div.row', h('span.small.text-2', st.enabled ? 'On' : 'Off'), switchEl(st.enabled, async (on) => { await api('setSmartEnabled', on); toast(on ? 'Smart Detection on' : 'Smart Detection off'); root.replaceChildren(); render(root); }, { label: 'Smart Detection' }))),
    h('div.grid.g4',
      kpi('Waiting for review', String(by('pending').length), 'Medium/high-confidence findings'),
      kpi('Auto-hidden', String(by('auto').length), 'High confidence, low risk'),
      kpi('You approved', String(L.approvedCount || 0), 'Saved as your rules'),
      kpi('You rejected', String(L.rejectedCount || 0), 'Never suggested again')),
    h('div', { style: { marginTop: '14px' } }, notice(icon('info'), h('b', 'Current policy: '), policy, ' ', h('a', { href: '#protection' }, 'Change'))),
    section('Findings', h('div.tabs', tabs.map(([id, label]) => h('button' + (tab === id ? '.on' : ''), { onclick: () => { tab = id; root.replaceChildren(); render(root); } }, `${label} (${by(id).length})`))),
      by('approved').length + by('rejected').length ? h('button.btn.sm.ghost', { onclick: async () => { await api('clearResolvedSuggestions'); root.replaceChildren(); render(root); } }, 'Clear resolved') : null),
    h('div.card', list.length ? list.map((s) => item(s, root)) : h('div.empty', icon('spark'), h('div', tab === 'pending' ? 'Nothing to review. Smart Detection works quietly in the background while you browse.' : 'Nothing here yet.'))),
    h('div.grid.g2', { style: { marginTop: '14px' } },
      h('div.card.card-pad', h('h3', 'What Aegis has learned'),
        h('p.small.muted', 'Each decision nudges how much a signal counts (between 0.5× and 1.5×). Only these numbers are stored — never the pages you visited.'),
        adjusted.length ? h('div.stack', adjusted.slice(0, 8).map(([k, w]) => h('div.spread.small', h('span', SIGNAL_NAMES[k] || k), h('span.chip' + (w > 1 ? '.good' : '.warn'), `${w.toFixed(2)}×`))))
          : h('div.small.muted', 'No adjustments yet — approve or reject a few findings.'),
        h('div', { style: { marginTop: '12px' } }, h('button.btn.sm', { onclick: async () => { if (confirm('Reset everything Smart Detection learned?')) { await api('resetLearning'); toast('Learning reset'); root.replaceChildren(); render(root); } } }, 'Reset learning'))),
      h('div.card.card-pad', h('h3', 'Discovered advertising patterns'),
        h('p.small.muted', 'When you confirm ads from the same unlisted host on two or more different sites, Aegis proposes blocking that host everywhere.'),
        patterns.length ? h('div.stack', patterns.map((p) => h('div.spread.small', h('span.rule-code', p.domain), h('span.chip', p.status)))) : h('div.small.muted', 'None yet.'))),
    section('Filter update history'),
    h('div.card', st.updateLog.length ? h('table.tbl', h('tbody', st.updateLog.map((u) => h('tr', h('td.small.muted', { style: { width: '140px' } }, ago(u.ts)), h('td.small', u.message), h('td', u.ok ? h('span.chip.good', 'OK') : h('span.chip.bad', 'Failed'))))))
      : h('div.empty', 'No updates yet.')),
  );
}

function item(s, root) {
  const ruleInput = h('input', { type: 'text', value: s.rule, spellcheck: false, 'aria-label': 'Rule' });
  const edit = h('div.hidden', { style: { marginTop: '8px' } }, ruleInput);
  const reload = async () => { root.replaceChildren(); await render(root); refreshNav(); };
  const approve = async (net) => {
    const edited = !edit.classList.contains('hidden') ? ruleInput.value.trim() : null;
    await guarded(() => api('approveSuggestion', s.id, edited, net), 'Rule saved — it applies on every visit from now on');
    reload();
  };
  const buttons = [];
  if (s.status === 'pending' || s.status === 'auto') {
    buttons.push(h('button.btn.sm.primary', { onclick: () => approve(false) }, s.status === 'auto' ? 'Keep hiding permanently' : s.kind === 'network' ? 'Block' : 'Hide on this site'));
    if (s.networkProposal && !s.networkProposal.rejected) buttons.push(h('button.btn.sm', { onclick: () => approve(true), title: s.networkProposal.risk.notes.join(' ') }, `Block ${s.networkProposal.domain} everywhere`));
    buttons.push(h('button.btn.sm', { onclick: () => edit.classList.toggle('hidden') }, 'Edit rule'));
    buttons.push(h('button.btn.sm.ghost', { onclick: async () => { await api('rejectSuggestion', s.id); toast(s.status === 'auto' ? 'It will no longer be hidden (reload the page)' : 'Rejected — won’t be suggested again'); reload(); } }, s.status === 'auto' ? 'Stop hiding — not an ad' : 'Not an ad'));
  } else {
    buttons.push(h('button.btn.sm.ghost', { onclick: async () => { await api('deleteSuggestion', s.id); reload(); } }, icon('trash'), 'Remove'));
    if (s.status === 'approved') buttons.push(h('a.btn.sm.ghost', { href: '#custom' }, 'View rule'));
  }
  return h('div.list-item',
    h('div.grow',
      h('div.row.wrap', h('b', s.description), confChip(s.confidence), s.risk ? riskChip(s.risk.level) : null,
        s.source === 'pattern' ? h('span.chip.accent', 'New pattern') : null, s.seen > 1 ? h('span.chip', `seen ${s.seen}×`) : null),
      h('div.small.muted', { style: { marginTop: '2px' } }, `${s.host === '*' ? 'All websites' : s.host} · ${ago(s.ts)} · score ${Math.round((s.score || 0) * 100)}% · from ${s.source}`),
      h('ul.reasons', (s.reasons || []).map((r) => h('li', r))),
      s.risk?.notes?.length ? h('div.small', { style: { marginTop: '6px' } }, h('span.muted', 'Compatibility: '), s.risk.notes.join(' ')) : null,
      h('div', { style: { marginTop: '8px' } }, h('span.rule-code', s.rule), s.tested ? h('span.chip.good', { style: { marginLeft: '6px' } }, 'Previewed') : h('span.chip', { style: { marginLeft: '6px' } }, 'Not previewed')),
      edit,
      h('div.small.muted', { style: { marginTop: '6px' } }, 'Undo anytime: delete the rule in Custom Rules.'),
      h('div.row.wrap', { style: { marginTop: '10px' } }, buttons)));
}
