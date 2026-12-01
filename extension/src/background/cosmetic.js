// Cosmetic filtering: builds the element-hiding index from built-in filters,
// enabled lists and custom rules, and injects CSS into frames with
// chrome.scripting.insertCSS (origin USER — pages cannot override it).

import { CosmeticIndex } from '../shared/cosmetic-index.js';
import { parseFilterList } from '../shared/filter-parser.js';
import { BUILTIN_ADS, BUILTIN_COOKIES, BUILTIN_ANNOYANCES } from '../shared/builtin-filters.js';
import * as Lists from './lists.js';
import * as Custom from './custom.js';
import * as S from './state.js';

let index = null;
let indexSig = '';
let building = null;

const builtin = {
  ads: parseFilterList(BUILTIN_ADS, { category: 'ad' }),
  cookies: parseFilterList(BUILTIN_COOKIES, { category: 'annoyance' }),
  annoyances: parseFilterList(BUILTIN_ANNOYANCES, { category: 'annoyance' }),
};

export function invalidate() { index = null; indexSig = ''; }

export async function getIndex() {
  const settings = await S.getSettings();
  const features = S.featuresFor(settings);
  const lists = await Lists.activeLists(settings, features);
  const meta = await Lists.getMeta();
  const customRules = await Custom.getRules();
  const sig = JSON.stringify([features, lists.map((l) => l.id + (meta[l.id]?.lastUpdated || 0)), customRules.map((r) => r.id + r.enabled + r.raw)]);
  if (index && sig === indexSig) return index;
  if (building && building.sig === sig) return building.promise;
  const promise = (async () => {
    const idx = new CosmeticIndex();
    // custom rules first so their source is attributed to "custom"
    for (const c of await Custom.compiledActive()) idx.addLayer('custom', c.compiled);
    if (features.cosmetic) idx.addLayer('builtin', builtin.ads);
    if (features.cookieNotices) idx.addLayer('builtin-cookies', builtin.cookies);
    if (features.annoyances) idx.addLayer('builtin-annoyances', builtin.annoyances);
    for (const l of lists) {
      if (l.category === 'threat') continue;
      if ((l.category === 'ad' || l.category === 'tracker') && !features.cosmetic) continue;
      const c = await Lists.getCompiled(l.id);
      if (c) idx.addLayer(l.id, c);
    }
    index = idx; indexSig = sig; building = null;
    return idx;
  })();
  building = { sig, promise };
  return promise;
}

export function cssFor(selectors) {
  // One rule per selector: an invalid selector then only drops itself.
  return selectors.map((s) => s + '{display:none!important}').join('\n');
}

export async function inject(tabId, frameId, selectors) {
  if (!selectors.length) return;
  try {
    await chrome.scripting.insertCSS({ target: { tabId, frameIds: [frameId] }, css: cssFor(selectors), origin: 'USER' });
  } catch (e) { /* frame gone or restricted page */ }
}

export async function remove(tabId, frameId, selectors) {
  try { await chrome.scripting.removeCSS({ target: { tabId, frameIds: [frameId] }, css: cssFor(selectors), origin: 'USER' }); } catch { /* ignore */ }
}

/** Search every cached list (enabled or not) for cosmetic rules relevant to an element. */
export async function searchAllLists(host, tokens) {
  const results = [];
  const all = await Lists.allLists();
  const meta = await Lists.getMeta();
  for (const l of all) {
    const c = await Lists.getCompiled(l.id);
    if (!c) continue;
    const idx = new CosmeticIndex();
    idx.addLayer(l.id, c);
    for (const cand of idx.findCandidates(host, tokens)) results.push({ ...cand, listName: l.name, listId: l.id, cached: true, lastUpdated: meta[l.id]?.lastUpdated });
  }
  const b = new CosmeticIndex();
  b.addLayer('builtin', builtin.ads); b.addLayer('builtin-cookies', builtin.cookies); b.addLayer('builtin-annoyances', builtin.annoyances);
  for (const cand of b.findCandidates(host, tokens)) results.push({ ...cand, listName: 'Aegis built-in filters', listId: cand.source });
  return results.slice(0, 600);
}
