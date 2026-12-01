import { api, h, icon, logo, applyTheme } from './lib/ui.js';

const PAGES = [
  { id: 'overview', label: 'Overview', icon: 'home' },
  { id: 'protection', label: 'Protection', icon: 'shield' },
  { id: 'smart', label: 'Smart Detection', icon: 'spark' },
  { id: 'scanner', label: 'Website Scanner', icon: 'scan' },
  { group: 'Filtering' },
  { id: 'lists', label: 'Filter Lists', icon: 'list' },
  { id: 'custom', label: 'Custom Rules', icon: 'code' },
  { id: 'privacy', label: 'Privacy', icon: 'lock' },
  { id: 'exceptions', label: 'Website Exceptions', icon: 'globe' },
  { group: 'Insights' },
  { id: 'stats', label: 'Statistics', icon: 'bars' },
  { id: 'updates', label: 'Update Center', icon: 'refresh' },
  { id: 'settings', label: 'Settings', icon: 'gear' },
  { id: 'about', label: 'About', icon: 'info' },
];

const side = document.getElementById('side');
const page = document.getElementById('page');
// Pages build their content with optional (null) sections; skip them instead of rendering "null".
const nativeAppend = Element.prototype.append;
page.append = (...kids) => nativeAppend.apply(page, kids.flat().filter((k) => k != null && k !== false));
let current = null;

function parseHash() {
  const raw = location.hash.slice(1) || 'overview';
  const [id, q] = raw.split('?');
  return { id: PAGES.some((p) => p.id === id) ? id : 'overview', params: new URLSearchParams(q || '') };
}

export async function refreshNav() {
  const { id } = parseHash();
  let ov = null;
  try { ov = await api('getOverview'); } catch { /* ignore */ }
  if (ov) applyTheme(ov.settings.theme);
  side.replaceChildren(
    h('div.brand', logo(32), h('div', h('b', 'Aegis Shield'), h('span', 'Intelligent protection'))),
    h('nav.nav', PAGES.map((p) => p.group ? h('div.nav-group.label', p.group)
      : h('a' + (p.id === id ? '.active' : ''), { href: '#' + p.id }, icon(p.icon), p.label,
        p.id === 'smart' && ov?.pending ? h('span.badge', String(ov.pending)) : null))),
    h('div.side-foot', ov ? h('div.status-pill', h('span.status-dot.' + (ov.active ? 'ok' : 'error')),
      h('div.grow', h('div', { style: { fontWeight: 600 } }, ov.active ? 'Protection active' : 'Protection off'), h('div.tiny.muted', ov.mode.label + ' mode'))) : null),
  );
}

async function route() {
  const { id, params } = parseHash();
  await refreshNav();
  if (current?.dispose) current.dispose();
  const mod = await import(`./pages/${id}.js`);
  page.replaceChildren();
  page.style.animation = 'none'; void page.offsetWidth; page.style.animation = '';
  current = mod;
  try { await mod.render(page, params); }
  catch (e) { page.append(h('div.card.card-pad', h('b', 'Something went wrong'), h('div.muted', e.message))); console.error(e); }
  document.title = `${PAGES.find((p) => p.id === id).label} · Aegis Shield`;
}

window.addEventListener('hashchange', route);
route();
