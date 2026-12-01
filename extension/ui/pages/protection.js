import { api, h, icon, switchEl, guarded, toast } from '../lib/ui.js';
import { head, section, notice } from './common.js';
import { refreshNav } from '../dashboard.js';

const STRENGTH = { standard: 2, advanced: 3, maximum: 4, custom: 0 };
const FEATURE_HELP = {
  networkAds: 'Stops ad servers from loading. The biggest speed and data saver.',
  cosmetic: 'Removes empty ad boxes and ad containers left on the page.',
  youtube: 'Removes ad data from YouTube’s player and skips any that slip through.',
  trackers: 'Blocks analytics and advertising trackers that follow you across sites.',
  trackersStrict: 'Also blocks tag managers, session recorders, fingerprinting and beacons. May affect some site features.',
  urlCleaning: 'Removes utm_*, fbclid, gclid and similar tracking tags from pages you open.',
  trackerCookies: 'Removes cookies from requests to known trackers so they cannot recognise you.',
  threats: 'Blocks known malware, phishing and cryptomining sites and shows a warning page.',
  popupGuard: 'Closes pop-unders and blocks pop-ups opened without clicking a button or link.',
  cookieNotices: 'Hides cookie banners. Hiding a banner does not accept cookies.',
  annoyances: 'Hides newsletter overlays, push-notification prompts and similar pop-ups.',
  notificationPrompts: 'Websites can’t ask for notification permission unless you click something.',
  stopAutoplay: 'Videos that start playing with sound before you interact are paused.',
  smartAuto: 'When Smart Detection is very sure something is an ad, it hides it right away.',
};

export async function render(root) {
  const { settings, modes, featureInfo } = await api('getSettings');
  const features = settings.mode === 'custom' ? { ...modes.standard.features, ...settings.custom.features } : modes[settings.mode].features;

  const modeCards = Object.entries(modes).map(([id, m]) => h('button.mode' + (settings.mode === id ? '.sel' : ''), {
    'aria-pressed': String(settings.mode === id),
    onclick: async () => { await guarded(() => api('setMode', id), `${m.label} Protection enabled`); root.replaceChildren(); await render(root); refreshNav(); },
  },
  h('h3', m.label, settings.mode === id ? h('span.chip.accent', 'Active') : id === 'standard' ? h('span.chip', 'Recommended') : null),
  h('div.tag', m.tagline),
  STRENGTH[id] ? h('div.meter', [1, 2, 3, 4].map((i) => h('i' + (i <= STRENGTH[id] ? '.on' : '')))) : h('div.meter', [1, 2, 3, 4].map(() => h('i'))),
  h('p', m.description),
  h('p.tiny.muted', id === 'custom' ? 'Your own selection of switches and lists.' : `${m.lists.length} filter lists`)));

  const groups = {};
  for (const [k, info] of Object.entries(featureInfo)) (groups[info.group] ||= []).push([k, info]);

  root.append(
    head('Protection', 'Choose how strong your protection is. You can switch at any time — nothing needs restarting.'),
    h('div.mode-grid', modeCards),
    settings.mode === 'maximum' ? h('div', { style: { marginTop: '14px' } }, h('div.notice.warn', icon('alert'), h('div', h('b', 'Maximum Protection may break some websites. '), 'If a site misbehaves, open the extension on that site and choose “Site broken?” — you can relax protection just there.'))) : null,
    section('What is switched on', settings.mode !== 'custom' ? h('span.small.muted', 'Changing a switch moves you to Custom Protection') : null),
    ...Object.entries(groups).map(([g, items]) => h('div', { style: { marginBottom: '14px' } },
      h('div.label', { style: { margin: '0 0 8px 4px' } }, g),
      h('div.card', items.map(([k, info]) => {
        const val = features[k];
        const isOn = k === 'smartAuto' ? val !== 'off' : !!val;
        return h('div.feat',
          h('div.grow', h('div.t', info.label), h('div.s', FEATURE_HELP[k] || '')),
          k === 'smartAuto' ? h('select', { style: { width: '220px' }, onchange: async (e) => { await guarded(() => api('setFeature', k, e.target.value), 'Saved'); root.replaceChildren(); await render(root); refreshNav(); } },
            [['off', 'Never — always ask me'], ['known', 'Only with known-ad-network evidence'], ['high', 'Any high-confidence ad']].map(([v, l]) => h('option', { value: v, selected: val === v }, l)))
            : switchEl(isOn, async (on) => {
              if (k === 'threats' && !on && !confirm('Turn off malware & phishing protection? Dangerous sites will no longer be blocked.')) { root.replaceChildren(); await render(root); return; }
              await guarded(() => api('setFeature', k, on));
              toast(`${info.label}: ${on ? 'on' : 'off'}`);
              root.replaceChildren(); await render(root); refreshNav();
            }, { label: info.label }));
      })))),
  );
}
