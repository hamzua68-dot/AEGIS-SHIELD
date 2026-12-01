// Filter-list manager: download, validate, compile, store, schedule updates.

import { CATALOG, CATALOG_BY_ID } from '../shared/catalog.js';
import { MODES } from '../shared/constants.js';
import { parseFilterList } from '../shared/filter-parser.js';
import * as S from './state.js';

const MAX_LIST_BYTES = 25 * 1024 * 1024;
const CATEGORY_FEATURE = { ad: 'networkAds', tracker: 'trackers', threat: 'threats' };

export async function getMeta() { return S.get('lists', {}); }

export async function allLists() {
  const meta = await getMeta();
  const custom = Object.entries(meta).filter(([, m]) => m.custom).map(([id, m]) => ({ id, ...m.custom, isCustom: true }));
  return [...CATALOG, ...custom];
}

export async function listInfo(id) {
  if (CATALOG_BY_ID[id]) return CATALOG_BY_ID[id];
  const meta = await getMeta();
  return meta[id]?.custom ? { id, ...meta[id].custom, isCustom: true } : null;
}

/** Which lists the user has selected (mode preset or custom selection), ignoring feature switches. */
export async function selectedListIds(settings) {
  const meta = await getMeta();
  const base = settings.mode === 'custom' ? settings.custom.lists : MODES[settings.mode].lists;
  const customOn = Object.entries(meta).filter(([, m]) => m.custom && m.enabled).map(([id]) => id);
  return [...new Set([...base, ...customOn])];
}

/** Lists that actually contribute rules, after feature switches are applied. */
export async function activeLists(settings, features) {
  const ids = await selectedListIds(settings);
  const out = [];
  for (const id of ids) {
    const info = await listInfo(id);
    if (!info) continue;
    const f = CATEGORY_FEATURE[info.category];
    if (f && !features[f]) continue;
    if (info.category === 'annoyance' && !features.cookieNotices && !features.annoyances) continue;
    out.push(info);
  }
  // threat lists first so they take precedence in the rule budget
  const prio = (l) => (l.category === 'threat' ? -1 : (l.priority ?? 50));
  return out.sort((a, b) => prio(a) - prio(b));
}

export function validateListUrl(url) {
  let u;
  try { u = new URL(url); } catch { return 'That is not a valid URL.'; }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) return 'Filter lists must be served over HTTPS.';
  return null;
}

export async function addCustomList({ url, name, category }) {
  const err = validateListUrl(url);
  if (err) throw new Error(err);
  if (!['ad', 'tracker', 'threat', 'annoyance'].includes(category)) category = 'ad';
  const meta = await getMeta();
  if (Object.values(meta).some((m) => m.custom?.url === url) || CATALOG.some((l) => l.url === url)) throw new Error('This list is already added.');
  const id = 'custom-' + Math.random().toString(36).slice(2, 9);
  meta[id] = { enabled: true, status: 'never', custom: { name: name || new URL(url).hostname, url, category, description: 'Added by you. Third-party lists are not reviewed by Aegis.' } };
  await S.set('lists', meta);
  const r = await downloadList(id);
  if (!r.ok) {
    delete meta[id];
    await S.set('lists', meta);
    await S.remove('list:' + id);
    throw new Error(r.error);
  }
  return id;
}

export async function removeCustomList(id) {
  const meta = await getMeta();
  if (!meta[id]?.custom) throw new Error('Only lists you added can be removed.');
  delete meta[id];
  await S.set('lists', meta);
  await S.remove('list:' + id);
}

export async function setCustomListEnabled(id, on) {
  const meta = await getMeta();
  if (!meta[id]) return;
  meta[id].enabled = on;
  await S.set('lists', meta);
}

/**
 * Download + compile one list. Lists are treated purely as data:
 * - HTTPS only, size-capped, must parse as a filter list
 * - nothing inside a list is ever executed (scriptlets are names of
 *   functions bundled with the extension; raw JS filters are rejected)
 */
export async function downloadList(id) {
  const info = await listInfo(id);
  if (!info) return { ok: false, error: 'Unknown list' };
  const meta = await getMeta();
  const m = meta[id] || (meta[id] = { status: 'never' });
  m.status = 'updating';
  m.lastAttempt = Date.now();
  await S.set('lists', meta);
  const started = Date.now();
  try {
    const err = validateListUrl(info.url);
    if (err) throw new Error(err);
    const res = await fetch(info.url, { cache: 'no-cache', credentials: 'omit', redirect: 'follow' });
    if (!res.ok) throw new Error(`Server answered ${res.status}`);
    const ct = res.headers.get('content-type') || '';
    if (/html|javascript|json/i.test(ct)) throw new Error(`Unexpected content type ${ct}`);
    const len = Number(res.headers.get('content-length') || 0);
    if (len > MAX_LIST_BYTES) throw new Error('List is too large');
    const text = await res.text();
    if (text.length > MAX_LIST_BYTES) throw new Error('List is too large');
    if (/^\s*<(!doctype|html)/i.test(text)) throw new Error('Received a web page instead of a filter list');
    const compiled = parseFilterList(text, { category: info.category });
    const st = compiled.stats;
    const usable = st.network + st.cosmetic + st.scriptlets;
    if (usable < 5) throw new Error('This does not look like a filter list (no usable rules found)');
    await S.setRaw('list:' + id, compiled);
    const meta2 = await getMeta();
    Object.assign(meta2[id] || (meta2[id] = {}), {
      status: 'ok', error: null, lastUpdated: Date.now(), size: text.length, title: compiled.meta.title,
      version: compiled.meta.version, expiresHours: compiled.meta.expiresHours,
      counts: { network: st.network, cosmetic: st.cosmetic, scriptlets: st.scriptlets, unsupported: st.unsupported, invalid: st.invalid },
      parseMs: Date.now() - started,
    });
    await S.set('lists', meta2);
    await addUpdateLog({ id, ok: true, message: `${info.name}: ${usable.toLocaleString()} filters (${st.unsupported} unsupported skipped)` });
    return { ok: true };
  } catch (e) {
    const meta2 = await getMeta();
    Object.assign(meta2[id] || (meta2[id] = {}), { status: 'error', error: String(e.message || e) });
    await S.set('lists', meta2);
    await addUpdateLog({ id, ok: false, message: `${info.name}: ${e.message || e}` });
    return { ok: false, error: String(e.message || e) };
  }
}

export async function getCompiled(id) { return S.getRaw('list:' + id); }

async function addUpdateLog(entry) {
  const l = await S.get('updateLog', []);
  l.unshift({ ts: Date.now(), ...entry });
  if (l.length > 100) l.length = 100;
  await S.set('updateLog', l);
}

/** Lists that are selected but stale or never downloaded. */
export async function dueLists(settings, features, force = false) {
  const meta = await getMeta();
  const lists = await activeLists(settings, features);
  const now = Date.now();
  return lists.filter((l) => {
    const m = meta[l.id];
    if (force || !m || !m.lastUpdated) return true;
    if (m.status === 'error' && now - (m.lastAttempt || 0) < 30 * 60e3) return false; // back off 30 min
    const hours = Math.max(4, Math.min(settings.updateIntervalHours || 24, m.expiresHours || 24 * 7));
    return now - m.lastUpdated > hours * 3600e3;
  }).map((l) => l.id);
}
