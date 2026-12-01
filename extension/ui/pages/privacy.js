import { api, h, icon, switchEl, guarded, toast } from '../lib/ui.js';
import { head, section, notice } from './common.js';

const LEVELS = [
  { id: 'basic', label: 'Basic', desc: 'Known trackers blocked.', f: { trackers: true, trackersStrict: false, urlCleaning: false, trackerCookies: false } },
  { id: 'strong', label: 'Strong', desc: '+ tag managers, session recorders, fingerprinting scripts, beacons and tracking parameters.', f: { trackers: true, trackersStrict: true, urlCleaning: true, trackerCookies: false } },
  { id: 'strict', label: 'Strict', desc: '+ cookies stripped from every tracker request. A few sites may misbehave.', f: { trackers: true, trackersStrict: true, urlCleaning: true, trackerCookies: true } },
];

export async function render(root) {
  const { settings, modes } = await api('getSettings');
  const features = settings.mode === 'custom' ? { ...modes.standard.features, ...settings.custom.features } : modes[settings.mode].features;
  const level = features.trackerCookies ? 'strict' : features.trackersStrict || features.urlCleaning ? 'strong' : 'basic';
  const reload = () => { root.replaceChildren(); render(root); };

  root.append(
    head('Privacy', 'How strongly Aegis protects you from being tracked — and exactly what Aegis itself does with your data (nothing leaves your device).'),
    h('div.mode-grid', { style: { gridTemplateColumns: 'repeat(3, minmax(0,1fr))' } }, LEVELS.map((l) => h('button.mode' + (level === l.id ? '.sel' : ''), {
      onclick: async () => {
        for (const [k, v] of Object.entries(l.f)) await api('setFeature', k, v);
        toast(`Tracker protection: ${l.label}`); reload();
      },
    }, h('h3', l.label, level === l.id ? h('span.chip.accent', 'Active') : null), h('p', l.desc)))),
    h('div.small.muted', { style: { marginTop: '8px' } }, 'Choosing a level adjusts the matching switches (and moves you to Custom Protection if you were on a preset).'),

    section('Tracker protection details'),
    h('div.card',
      feat('Third-party cookies', 'Chrome controls third-party cookies itself (Settings → Privacy and security). Aegis additionally strips cookies from known trackers in Strict mode — it cannot change Chrome’s cookie settings.', null),
      feat('Hyperlink auditing & beacons', 'In Strong and Strict, third-party “ping” and sendBeacon requests are blocked.', features.trackersStrict),
      feat('Tracking parameters', 'utm_*, fbclid, gclid, msclkid and 20+ others are removed from page addresses before they load.', features.urlCleaning),
      feat('Fingerprinting scripts', 'Known fingerprinting libraries (FingerprintJS hosts and similar in EasyPrivacy) are blocked. Aegis does not alter browser APIs, which would make you more unique.', features.trackers)),

    section('What Aegis Shield does with your data'),
    h('div.card.card-pad', h('div.stack',
      line('No account, no ads, no telemetry', 'Aegis never sends analytics, crash reports or usage data anywhere.'),
      line('Everything stays on this device', 'Settings, statistics, custom rules, scan history and Smart Detection learning live in Chrome’s local extension storage.'),
      line('Only outgoing requests: filter-list downloads', 'Aegis downloads the lists you enable directly from their publishers (easylist.to, ublockorigin.github.io, pgl.yoyo.org, malware-filter.gitlab.io, filters.adtidy.org, secure.fanboy.co.nz). No information about you or your browsing is attached.'),
      line('Smart Detection runs locally', 'Page analysis happens inside your browser. No page content, form data or browsing history is uploaded or sent to any AI service. “Search more lists” downloads whole lists — it never sends what you are looking for.'),
      line('No remote code', 'Filter lists are parsed as data. The only scripts Aegis runs are bundled inside the extension and reviewed with it.'),
      line('Request details are temporary', 'To explain the Website Scanner, Aegis remembers recent request addresses for open tabs in session memory; they are discarded when the browser closes.'))),
    section('Per-site statistics'),
    h('div.card', feat('Keep per-website statistics', 'Shows which websites had the most ads/trackers on the Statistics page. Stored only on this device. Turning it off deletes the existing per-site data.', settings.keepSiteStats,
      async (on) => { await guarded(() => api('updateSettings', { keepSiteStats: on }), on ? 'Per-site statistics on' : 'Per-site statistics off and deleted'); })),
  );

  function feat(t, s, on, onChange) {
    return h('div.feat', h('div.grow', h('div.t', t), h('div.s', s)),
      on === null ? h('span.chip', 'Info') : onChange ? switchEl(on, onChange, { label: t }) : h('span.chip' + (on ? '.good' : ''), on ? 'On' : 'Off'));
  }
  function line(t, s) { return h('div.row', { style: { alignItems: 'flex-start' } }, h('span', { style: { color: 'var(--good)', marginTop: '2px' } }, icon('check')), h('div', h('b', t), h('div.small.text-2', s))); }
}
