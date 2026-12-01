import { api, h, icon, fmt, dateTime, guarded, toast, confChip, riskChip } from '../lib/ui.js';
import { head, section, kpi, notice } from './common.js';

let selectedId = null;

export async function render(root, params) {
  const scans = await api('getScans');
  if (params?.get('scan')) selectedId = params.get('scan');
  const scan = scans.find((s) => s.id === selectedId) || scans[0];
  const tabs = (await chrome.tabs.query({})).filter((t) => /^https?:/.test(t.url || ''));
  const tabSel = h('select', { style: { width: '280px' }, 'aria-label': 'Tab to scan' }, tabs.map((t) => h('option', { value: t.id }, `${new URL(t.url).hostname} — ${t.title?.slice(0, 40) || ''}`)));
  const scanBtn = h('button.btn.primary', { disabled: !tabs.length, onclick: async () => {
    scanBtn.disabled = true; scanBtn.textContent = 'Scanning…';
    try { const r = await api('scanTab', Number(tabSel.value)); selectedId = r.id; toast('Scan complete'); } catch (e) { toast(e.message, { bad: true }); }
    root.replaceChildren(); render(root);
  } }, icon('scan'), 'Scan now');

  root.append(head('Website Scanner', 'Inspect any open website: what was blocked, what slipped through, and what you can do about it.', tabs.length ? tabSel : h('span.muted.small', 'Open a website in a tab to scan it'), scanBtn));
  if (!scan) { root.append(h('div.card', h('div.empty', icon('scan'), h('div', 'No scans yet. Pick a tab above, or use “Scan website” in the toolbar popup.')))); return; }

  const s = scan.summary;
  const open = scan.findings.filter((f) => f.status === 'open');
  const groups = [['Threats & security', (f) => f.type === 'threat' || f.type === 'redirect'], ['Unblocked ads & elements', (f) => f.evidence === 'element' && f.type !== 'behavior'],
    ['Trackers & network', (f) => (f.type === 'tracker' || f.type === 'ad-network' || f.type === 'script')], ['Behaviour', (f) => f.type === 'behavior']];

  root.append(
    h('div.spread', { style: { marginBottom: '12px' } }, h('div', h('h2', { style: { fontSize: '20px' } }, scan.host), h('div.small.muted', `Scanned ${dateTime(scan.ts)} · ${s.requestsObserved} requests observed · ${s.thirdPartyHosts} third-party hosts`)),
      scans.length > 1 ? h('select', { style: { width: '280px' }, onchange: (e) => { selectedId = e.target.value; root.replaceChildren(); render(root); } }, scans.map((x) => h('option', { value: x.id, selected: x.id === scan.id }, `${x.host} · ${dateTime(x.ts)}`))) : null),
    h('div.grid.g3',
      kpi('Advertising detected', fmt(s.adsDetected), `${s.blockedBy.ad} requests blocked + ${s.elementsHidden} elements hidden + ${s.unblockedSuspected} not yet blocked`),
      kpi('Trackers identified', fmt(s.trackersIdentified), 'Distinct known tracking hosts contacted or blocked'),
      kpi('Requests blocked', fmt(s.requestsBlocked), `${s.blockedBy.ad} ads · ${s.blockedBy.tracker} trackers · ${s.blockedBy.threat} threats (network)`)),
    h('div.grid.g3', { style: { marginTop: '14px' } },
      kpi('Elements hidden', fmt(s.elementsHidden), 'Page elements hidden by cosmetic filters (not network requests)'),
      kpi('Suspected ads not blocked', fmt(s.unblockedSuspected), 'Detected on the page but no rule covers them yet'),
      kpi('Recommendations', fmt(s.recommendations), 'Actions you can take below')),
    scan.note ? h('div', { style: { marginTop: '14px' } }, notice(icon('info'), scan.note)) : null,
  );

  for (const [title, pred] of groups) {
    const fs = scan.findings.filter(pred);
    if (!fs.length) continue;
    root.append(section(title, h('span.small.muted', `${fs.length} finding${fs.length > 1 ? 's' : ''}`)), h('div.card', fs.map((f) => finding(scan, f, root))));
  }
  if (!scan.findings.length) root.append(section('Findings'), h('div.card', h('div.empty', icon('shield'), h('div', 'Nothing suspicious found. Everything detected on this page is already handled.'))));
  if (open.length === 0 && scan.findings.length) root.append(h('div.small.muted', { style: { marginTop: '10px' } }, 'All findings handled.'));
  root.append(h('div', { style: { marginTop: '18px' } }, h('button.btn.sm.ghost', { onclick: async () => { if (confirm('Delete all scan history?')) { await api('clearScans'); selectedId = null; root.replaceChildren(); render(root); } } }, icon('trash'), 'Clear scan history')));
}

function finding(scan, f, root) {
  const act = async (action) => {
    await guarded(() => api('findingAction', scan.id, f.id, action));
    toast({ block: 'Blocked — rule saved', hide: 'Hidden — rule saved', site: 'Site rule saved', report: 'Sent to Smart Detection for review', ignore: 'Ignored', undo: 'Undone' }[action] + (['block', 'hide', 'site', 'undo'].includes(action) ? '. Reload the page to see the effect.' : ''));
    root.replaceChildren(); render(root);
  };
  const buttons = [];
  if (f.status === 'open') {
    if (f.action === 'block') { buttons.push(h('button.btn.sm.primary', { onclick: () => act('block') }, 'Block everywhere')); buttons.push(h('button.btn.sm', { onclick: () => act('site') }, `Block on ${scan.host} only`)); }
    if (f.action === 'hide') {
      buttons.push(h('button.btn.sm.primary', { onclick: () => act('hide') }, 'Hide element'));
      if (f.networkProposal) buttons.push(h('button.btn.sm', { onclick: () => act('block') }, `Block ${f.networkProposal.domain}`));
      buttons.push(h('button.btn.sm', { onclick: () => act('report') }, 'Send to review'));
    }
    if (f.action !== 'none') buttons.push(h('button.btn.sm.ghost', { onclick: () => act('ignore') }, 'Ignore'));
  } else if (f.status === 'applied') buttons.push(h('span.chip.good', 'Rule applied'), h('button.btn.sm', { onclick: () => act('undo') }, icon('undo'), 'Undo'));
  else buttons.push(h('span.chip', f.status));

  return h('div.list-item',
    h('div.grow',
      h('div.row.wrap', h('b', f.title), h('span.chip', f.classification), confChip(f.confidence), f.risk ? riskChip(f.risk.level) : null,
        h('span.chip', f.evidence === 'network' ? 'Network request' : f.evidence === 'navigation' ? 'Navigation' : 'Page element')),
      h('div.small.text-2', { style: { marginTop: '4px' } }, f.explanation),
      f.risk?.notes?.length ? h('div.small.muted', { style: { marginTop: '4px' } }, 'Compatibility: ' + f.risk.notes.join(' ')) : null,
      f.rule ? h('div', { style: { marginTop: '6px' } }, h('span.rule-code', f.rule)) : null,
      buttons.length ? h('div.row.wrap', { style: { marginTop: '10px' } }, buttons) : null));
}
