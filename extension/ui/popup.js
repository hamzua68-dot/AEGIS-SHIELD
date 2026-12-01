import { api, h, fmt, icon, logo, applyTheme, toast, guarded } from './lib/ui.js';

const app = document.getElementById('app');
const qTab = Number(new URLSearchParams(location.search).get('tab')) || undefined; // used by automated tests
let state;
let scanResult = null;
let scanning = false;
const setApp = (...kids) => app.replaceChildren(...kids.filter((k) => k != null && k !== false));

const openDash = (hash) => { chrome.tabs.create({ url: chrome.runtime.getURL('ui/dashboard.html#' + hash) }); window.close(); };

async function load() {
  state = await api('getPopupState', qTab);
  applyTheme(state.theme);
  render();
}

function render() {
  const s = state;
  const t = s.tab || {};
  const today = s.today || {};
  const siteOff = s.site?.disabled;
  const on = s.active && !siteOff;
  const status = !s.enabled ? 'Protection is off' : s.paused ? 'Protection paused' : siteOff ? 'Off on this site' : 'You are protected';
  const statusChip = !s.enabled ? h('span.chip.bad', h('span.dot'), 'Off') : s.paused ? h('span.chip.warn', h('span.dot'), 'Paused') : h('span.chip.good', h('span.dot'), 'Active');

  const power = h('button.power' + (s.active ? '.on' : s.paused ? '.paused' : ''), {
    'aria-label': s.active ? 'Turn protection off' : 'Turn protection on', 'aria-pressed': String(s.active), title: s.active ? 'Turn protection off everywhere' : 'Turn protection on',
    onclick: async () => {
      if (s.active) { await api('setEnabled', false); toast('Protection turned off everywhere', { action: 'Undo', onAction: async () => { await api('setEnabled', true); load(); } }); }
      else await api('setEnabled', true);
      load();
    },
  }, icon(s.paused ? 'pause' : 'shield'));

  const pausedText = s.paused ? (s.pausedUntil === -1 ? 'until browser restart' : `until ${new Date(s.pausedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`) : '';

  setApp(
    h('header.top', logo(30), h('div.grow', h('div.name', 'Aegis Shield'), h('div.sub', 'Intelligent protection')), statusChip,
      h('button.btn.ghost.sm', { title: 'Settings', 'aria-label': 'Settings', onclick: () => openDash('settings') }, icon('gear'))),

    h('section.card.hero' + (on ? '.on' : ''),
      power,
      h('h1', status),
      h('div.site.ellipsis', s.isWeb ? s.host : 'No website in this tab'),
      s.paused ? h('div.small.muted', 'Paused ' + pausedText, ' · ', h('a', { href: '#', onclick: async (e) => { e.preventDefault(); await api('resume'); load(); } }, 'Resume now')) : null,
      h('div.chips',
        h('span.chip.accent', { title: 'Change protection mode', onclick: () => openDash('protection') }, icon('sliders'), `${s.modeLabel} Protection`),
        s.pendingSuggestions ? h('span.chip.warn', { onclick: () => openDash('smart') }, `${s.pendingSuggestions} to review`) : null)),

    ...s.alerts.map((a) => h('div.alert.' + a.level, { onclick: () => openDash(a.action) }, icon(a.level === 'warn' ? 'alert' : 'info'), h('span.grow', a.text), icon('ext'))),

    h('section.stats',
      stat(today.ad, 'Ads blocked today'), stat(today.tracker, 'Trackers blocked today'),
      stat((today.ad || 0) + (today.tracker || 0) + (today.threat || 0), 'Requests blocked today'), stat(today.hidden, 'Elements hidden today')),
    s.isWeb ? h('div.page-line', `On this page: ${fmt((t.ad || 0) + (t.tracker || 0) + (t.threat || 0))} requests blocked · ${fmt(t.hidden || 0)} elements hidden${t.popups ? ` · ${t.popups} pop-ups stopped` : ''}${t.threat ? ` · ${t.threat} threats` : ''}`) : null,

    s.isWeb ? siteCard() : null,
    scanResult ? scanCard() : null,

    h('footer.foot', h('a', { href: '#', onclick: (e) => { e.preventDefault(); openDash('overview'); } }, 'Open full dashboard →'), h('span', 'Local only · no tracking')),
  );
}

function stat(v, k) { return h('div.card.stat', h('div.v', fmt(v || 0)), h('div.k', k)); }

function siteCard() {
  const s = state;
  const siteOff = !!s.site?.disabled;
  const sw = h('label.switch', h('input', { type: 'checkbox', checked: !siteOff, disabled: !s.active, 'aria-label': 'Protection on this site',
    onchange: async (e) => {
      await guarded(() => api('setSite', s.host, { disabled: !e.target.checked }));
      toast(e.target.checked ? `Protection back on for ${s.host}` : `Protection off for ${s.host}. Malware blocking stays on. Reload to apply.`, { action: 'Reload', onAction: () => chrome.tabs.reload(s.tabId) });
      load();
    } }), h('span.track'));

  const pauseBtn = h('button.btn', { onclick: (e) => pauseMenu(e.currentTarget), disabled: !s.enabled }, icon(s.paused ? 'play' : 'pause'), s.paused ? 'Resume' : 'Pause');
  return h('section.card.site-card',
    h('div.spread', h('div.grow', h('div', { style: { fontWeight: 600 } }, 'Protection on this site'),
      h('div.small.muted.ellipsis', siteOff ? 'Disabled — ads and trackers are allowed here' : s.site?.noCosmetic ? 'Element hiding is off here' : s.site?.noNetwork ? 'Network blocking is off here' : 'Ads, trackers and threats are blocked')), sw),
    h('div.actions',
      h('button.btn', { disabled: scanning || !s.active, onclick: runScan }, scanning ? h('span.spin') : icon('scan'), scanning ? 'Scanning…' : 'Scan website'),
      h('button.btn', { disabled: !s.active || siteOff, onclick: report }, icon('target'), 'Report missed ad'),
      s.paused ? h('button.btn', { onclick: async () => { await api('resume'); load(); } }, icon('play'), 'Resume') : pauseBtn,
      h('button.btn', { onclick: () => openDash('exceptions?host=' + encodeURIComponent(s.host)) }, icon('wrench'), 'Site broken?')));
}

function pauseMenu(anchor) {
  document.querySelector('.menu')?.remove();
  const r = anchor.getBoundingClientRect();
  const pick = async (m) => { menu.remove(); await api('pause', m); load(); };
  const menu = h('div.menu', { style: { left: r.left + 'px', top: r.bottom + 6 + 'px' }, role: 'menu' },
    h('div.label', { style: { padding: '6px 10px' } }, 'Pause everywhere for'),
    h('button', { onclick: () => pick(5) }, '5 minutes'), h('button', { onclick: () => pick(30) }, '30 minutes'),
    h('button', { onclick: () => pick(60) }, '1 hour'), h('button', { onclick: () => pick('restart') }, 'Until browser restarts'));
  document.body.append(menu);
  setTimeout(() => document.addEventListener('click', (e) => { if (!menu.contains(e.target)) menu.remove(); }, { once: true }), 0);
}

async function runScan() {
  scanning = true; render();
  try { scanResult = await api('scanTab', state.tabId); } catch (e) { toast(e.message, { bad: true }); }
  scanning = false;
  await load();
}

function scanCard() {
  const r = scanResult.summary;
  return h('section.card.scan-res',
    h('div.spread', h('b', 'Scan results'), h('span.small.muted', state.host)),
    h('div.scan-grid',
      h('div', h('b', fmt(r.requestsBlocked)), h('span', 'requests blocked')),
      h('div', h('b', fmt(r.trackersIdentified)), h('span', 'trackers found')),
      h('div', h('b', fmt(r.elementsHidden)), h('span', 'elements hidden'))),
    h('div.small', r.unblockedSuspected ? `${r.unblockedSuspected} suspected ad${r.unblockedSuspected > 1 ? 's' : ''} not blocked yet · ` : 'No unblocked ads detected · ',
      `${r.recommendations} recommendation${r.recommendations === 1 ? '' : 's'}`),
    scanResult.note ? h('div.tiny.muted', { style: { marginTop: '6px' } }, scanResult.note) : null,
    h('button.btn.primary', { style: { width: '100%', marginTop: '10px' }, onclick: () => openDash('scanner?scan=' + scanResult.id) }, 'View full report'));
}

async function report() {
  await guarded(() => api('startPicker', state.tabId));
  window.close();
}

load().catch((e) => { app.replaceChildren(h('div.card.card-pad', h('b', 'Could not load'), h('div.muted.small', e.message))); });
