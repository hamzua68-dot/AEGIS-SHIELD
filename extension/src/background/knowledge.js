// Domain knowledge: which hosts are ad / tracker / threat according to the
// bundled rulesets and the user's enabled lists. Used for statistics
// classification, Smart Detection and the Website Scanner.

import { AD_DOMAINS, TRACKER_DOMAINS, THREAT_DOMAINS } from '../shared/bundled-domains.js';
import { DomainIndex } from '../shared/domains.js';
import * as Lists from './lists.js';
import * as S from './state.js';

let active = null;      // DomainIndex for enabled lists
let activeSig = '';
let popupDomains = new Set();
let everything = null;  // index incl. disabled-but-cached lists (Find Missing Filters)

function addCompiled(idx, compiled, cat, src) {
  const n = compiled.net;
  idx.addMany(n.domainsAny, cat, src);
  idx.addMany(n.domains3p, cat, src);
  idx.addMany(n.domainsAll, cat, src);
  for (const r of n.rules) if (r.a === 'block' && r.c.requestDomains && !r.c.initiatorDomains) idx.addMany(r.c.requestDomains, cat, src);
}

export async function getActive() {
  const settings = await S.getSettings();
  const features = S.featuresFor(settings);
  const lists = await Lists.activeLists(settings, features);
  const meta = await Lists.getMeta();
  const sig = lists.map((l) => l.id + ':' + (meta[l.id]?.lastUpdated || 0)).join(',');
  if (active && sig === activeSig) return active;
  const idx = new DomainIndex();
  idx.addMany(AD_DOMAINS, 'ad', 'builtin');
  idx.addMany(TRACKER_DOMAINS, 'tracker', 'builtin');
  idx.addMany(THREAT_DOMAINS, 'threat', 'builtin');
  const pd = new Set();
  for (const l of lists) {
    const c = await Lists.getCompiled(l.id);
    if (!c) continue;
    addCompiled(idx, c, l.category === 'annoyance' ? 'ad' : l.category, l.id);
    for (const d of c.net.popupDomains) pd.add(d);
  }
  active = idx; activeSig = sig; popupDomains = pd;
  return idx;
}

export async function isPopupDomain(host) {
  await getActive();
  const labels = host.split('.');
  for (let i = 0; i < labels.length - 1; i++) if (popupDomains.has(labels.slice(i).join('.'))) return true;
  return false;
}

/** Index over every cached list (enabled or not) — built lazily, dropped after use. */
export async function getEverything() {
  if (everything) return everything;
  const idx = new DomainIndex();
  const all = await Lists.allLists();
  for (const l of all) {
    const c = await Lists.getCompiled(l.id);
    if (c) addCompiled(idx, c, l.category === 'annoyance' ? 'ad' : l.category, l.id);
  }
  idx.addMany(AD_DOMAINS, 'ad', 'builtin');
  idx.addMany(TRACKER_DOMAINS, 'tracker', 'builtin');
  idx.addMany(THREAT_DOMAINS, 'threat', 'builtin');
  everything = idx;
  setTimeout(() => { everything = null; }, 60_000);
  return idx;
}

export function invalidate() { active = null; everything = null; }
