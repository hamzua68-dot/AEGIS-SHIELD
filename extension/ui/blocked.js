import { api, h, icon, applyTheme } from './lib/ui.js';

const q = new URLSearchParams(location.search);
const url = q.get('u') || '';
const cat = q.get('c');
const domain = q.get('d') || '';
const src = q.get('s') || '';
const box = document.getElementById('box');

api('getSettings').then((r) => applyTheme(r.settings.theme)).catch(() => {});

const titles = { threat: 'This site is known to be dangerous', ad: 'This page belongs to an ad network', tracker: 'This page belongs to a tracker' };
const desc = {
  threat: 'Aegis Shield blocked this page because it appears on a list of sites that distribute malware, run scams or steal passwords. Visiting it could harm your device or accounts.',
  ad: 'This address is on an advertising block list. It is often reached through pop-ups or misleading redirects.',
  tracker: 'This address is on a tracking block list.',
};
let safeUrl = '';
try { const u = new URL(url); if (u.protocol === 'http:' || u.protocol === 'https:') safeUrl = u.href; } catch { /* invalid */ }

box.append(
  h('div.orb', icon('alert')),
  h('h1', titles[cat] || 'Page blocked'),
  h('p.text-2', desc[cat] || 'Aegis Shield blocked this page.'),
  h('div.url', safeUrl || '(invalid address)'),
  h('div.small.muted', `Matched ${domain || 'a blocked domain'}${src ? ` in ${src === 'builtin' ? 'Aegis built-in protection' : src}` : ''}.`),
  h('div.actions',
    h('button.btn.primary', { onclick: () => (history.length > 2 ? history.go(-2) : window.close()) }, 'Go back to safety'),
    safeUrl ? h('button.btn.ghost', { onclick: async (e) => {
      if (cat === 'threat' && !confirm('This site is flagged as dangerous. Open it anyway? It will be allowed until you restart the browser.')) return;
      e.target.disabled = true;
      await chrome.runtime.sendMessage({ type: 'blocked:proceed', url: safeUrl });
      location.replace(safeUrl);
    } }, 'Proceed anyway (not recommended)') : null),
  h('p.tiny.muted', { style: { marginTop: '22px' } }, 'If you believe this is a mistake, you can report it to the list maintainer. Aegis did not send this address anywhere.'),
);
