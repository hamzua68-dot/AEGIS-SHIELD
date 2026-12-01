import { api, h, logo } from '../lib/ui.js';
import { head, section } from './common.js';

const PERMS = {
  declarativeNetRequest: 'Lets Chrome block ad, tracker and malware requests using rules — Chrome does the blocking, Aegis never sees your traffic contents.',
  declarativeNetRequestFeedback: 'Lets Aegis know which rule blocked a request so statistics are accurate.',
  storage: 'Saves your settings, rules and statistics on this device.',
  unlimitedStorage: 'Filter lists are large (several MB); this avoids hitting Chrome’s small default storage quota.',
  scripting: 'Applies element hiding, the ad picker and bundled anti-ad scripts to pages.',
  tabs: 'Shows the current website in the popup and scans the tab you choose.',
  webNavigation: 'Detects pop-ups, malicious redirect chains and pages blocked as dangerous.',
  webRequest: 'Observes (never modifies) requests so the Scanner can show what a site loads and to count blocks.',
  alarms: 'Schedules filter-list updates and the end of a pause.',
  '<all_urls>': '“Read and change all your data on all websites” — required by every content blocker to hide ads on any site. Aegis keeps everything local.',
};

const LIMITS = [
  ['Rule limits', 'Chrome allows 30,000 dynamic rules per extension. Aegis compresses domain filters (EasyList’s ~45,000 domain filters fit in ~50 rules), so the recommended lists use about half; very large combinations (e.g. all AdGuard lists) are trimmed and the Filter Lists page tells you how much.'],
  ['Unsupported filter types', 'Procedural cosmetic filters (:has-text, :upward…), $redirect, $removeparam from lists, $csp, HTML filtering and raw JavaScript filters cannot be applied safely in Manifest V3 and are skipped (counted per list). uBlock Origin (MV2) supports more of these.'],
  ['YouTube', 'Ad data is removed from the player and a fallback skips/fast-forwards ads that slip through. YouTube changes often and sometimes inserts ads server-side into the video stream, which no extension can remove reliably. Expect occasional misses or anti-adblock prompts.'],
  ['Request timing', 'Element hiding and scriptlets are injected as early as Chrome allows, but on very fast pages a hidden element can flash briefly, and list-provided scriptlets can occasionally run after the page script they target.'],
  ['Statistics attribution', 'When installed from a packed .crx/Web Store, Chrome does not report which rule blocked a request; Aegis then classifies blocked requests by domain (another blocking extension’s blocks could be counted too). Unpacked installs use exact attribution.'],
  ['Sponsored search results', 'Covered for Google, Bing, DuckDuckGo, Amazon and Reddit with built-in rules; other sites rely on lists and Smart Detection.'],
  ['Cookies', 'Aegis can hide consent banners and strip tracker cookies, but cannot change Chrome’s own cookie settings.'],
  ['Smart Detection', 'Heuristic. It only acts on its own with strong evidence; everything else is a suggestion for you to review. It cannot see inside cross-origin frames.'],
];

export async function render(root) {
  const a = await api('getAbout');
  root.append(
    head('About', null),
    h('div.card.card-pad.row', { style: { gap: '18px' } }, logo(56), h('div', h('h2', 'Aegis Shield'), h('div.text-2', `Version ${a.version} · Manifest V3 · ${a.debugAttribution ? 'exact rule attribution (unpacked)' : 'domain-based attribution'}`),
      h('div.small.muted', 'Private, intelligent ad, tracker and malware blocker. No accounts, no telemetry, no ads.'))),
    section('Permissions and why they are needed'),
    h('div.card', h('table.tbl', h('tbody', [...a.permissions, '<all_urls>'].map((p) => h('tr', h('td', { style: { width: '240px' } }, h('code', p)), h('td.small.text-2', PERMS[p] || '')))))),
    section('Known limitations'),
    h('div.card', LIMITS.map(([t, s]) => h('div.feat', h('div.grow', h('div.t', t), h('div.s', s))))),
    section('Filter list credits'),
    h('div.card', h('table.tbl', h('tbody', a.catalog.map((l) => h('tr', h('td', h('a', { href: l.homepage, target: '_blank', rel: 'noreferrer' }, l.name)), h('td.small.muted', l.license)))))),
    h('p.small.muted', { style: { marginTop: '14px' } }, 'Lists are downloaded directly from their maintainers and are not redistributed by Aegis Shield. Thank you to the EasyList, uBlock Origin, AdGuard, Peter Lowe, abuse.ch/URLhaus and malware-filter communities.'),
  );
}
