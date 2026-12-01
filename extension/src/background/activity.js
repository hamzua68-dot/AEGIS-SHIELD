// Per-tab activity (in memory + session storage) and long-term statistics
// (local storage). Counts only what actually happened:
//  - network blocks come from Chrome reporting a request blocked by our rules
//  - hidden elements are counted by the content script on the real page
// Request URLs are kept only for the open tab (session storage, cleared when
// the browser closes) so the Website Scanner can explain them. They are never
// written to persistent storage.

import { baseDomain, hostOf, isThirdParty } from '../shared/domains.js';
import * as S from './state.js';

const MAX_REQ = 400;
const tabs = new Map();
let restored = false;
let saveTimer = null;
let statsDirty = null;
let statsTimer = null;

export const today = () => new Date().toISOString().slice(0, 10);

async function restore() {
  if (restored) return;
  restored = true;
  try {
    const r = await chrome.storage.session.get('tabs');
    for (const [k, v] of Object.entries(r.tabs || {})) if (!tabs.has(Number(k))) tabs.set(Number(k), v);
  } catch { /* ignore */ }
}

function persistSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    chrome.storage.session.set({ tabs: Object.fromEntries(tabs) }).catch(() => {});
  }, 1500);
}

function newTab(url) {
  return { url: url ? safeOrigin(url) : '', host: hostOf(url || ''), started: Date.now(), ad: 0, tracker: 0, threat: 0,
    hidden: 0, popups: 0, smartHidden: 0, cleaned: 0, requests: [], redirectChain: [] };
}

function safeOrigin(url) { try { const u = new URL(url); return u.origin + u.pathname.slice(0, 120); } catch { return ''; } }

export async function tab(tabId) {
  await restore();
  let t = tabs.get(tabId);
  if (!t) { t = newTab(''); tabs.set(tabId, t); }
  return t;
}

export async function resetTab(tabId, url) {
  await restore();
  const prev = tabs.get(tabId);
  const t = newTab(url);
  if (prev && prev.redirectChain) t.redirectChain = prev.redirectChain; // kept by threats module
  tabs.set(tabId, t);
  persistSoon();
  updateBadge(tabId);
}

export function dropTab(tabId) { tabs.delete(tabId); persistSoon(); }

/** Record a request observed for the tab (allowed or blocked). */
export async function recordRequest(tabId, { url, type, blocked, category }) {
  if (tabId < 0) return;
  const t = await tab(tabId);
  const h = hostOf(url);
  if (!t.host && type === 'main_frame') t.host = h;
  let path = '';
  try { const u = new URL(url); path = (u.pathname + (u.search ? '?…' : '')).slice(0, 100); } catch { /* ignore */ }
  t.requests.push({ h, p: path, t: type, b: blocked ? 1 : 0, c: category || null, tp: isThirdParty(h, t.host) ? 1 : 0, q: /[?&](uid|cid|user|id|sid|fp|visitor|session|_ga|tid)=/i.test(url) ? 1 : 0 });
  if (t.requests.length > MAX_REQ) t.requests.splice(0, t.requests.length - MAX_REQ);
  persistSoon();
}

/** A request blocked by our rules. category: ad|tracker|threat */
export async function recordBlock(tabId, category, url, type) {
  if (category === 'clean') { if (tabId >= 0) (await tab(tabId)).cleaned++; addStat('cleaned', 1, null); return; }
  if (category === 'cookie') { addStat('cookies', 1, null); return; }
  if (tabId >= 0) {
    const t = await tab(tabId);
    t[category] = (t[category] || 0) + 1;
    await recordRequest(tabId, { url, type, blocked: true, category });
    updateBadge(tabId);
    addStat(category, 1, t.host);
  } else addStat(category, 1, null);
}

export async function recordHidden(tabId, n, smart = false) {
  if (tabId < 0 || n <= 0) return;
  const t = await tab(tabId);
  t.hidden += n;
  if (smart) t.smartHidden += n;
  persistSoon();
  addStat('hidden', n, t.host);
}

export async function recordPopup(tabId) {
  if (tabId >= 0) { const t = await tab(tabId); t.popups++; persistSoon(); addStat('popups', 1, t.host); }
  else addStat('popups', 1, null);
}

const badgeTimers = new Map();
export function updateBadge(tabId) {
  clearTimeout(badgeTimers.get(tabId));
  badgeTimers.set(tabId, setTimeout(async () => {
    badgeTimers.delete(tabId);
    const settings = await S.getSettings();
    const t = tabs.get(tabId);
    const n = t ? t.ad + t.tracker + t.threat : 0;
    const text = settings.badge && S.isActive(settings) && n > 0 ? (n > 999 ? '999+' : String(n)) : '';
    try {
      await chrome.action.setBadgeText({ tabId, text });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: t?.threat ? '#e11d48' : '#0e7490' });
    } catch { /* tab closed */ }
  }, 400));
}

// ---------- long-term statistics ----------

function emptyStats() {
  return { since: Date.now(), totals: { ad: 0, tracker: 0, threat: 0, hidden: 0, popups: 0, cleaned: 0, cookies: 0 }, daily: {}, sites: {} };
}

export async function getStats() {
  const s = await S.get('stats', emptyStats());
  if (statsDirty) mergeInto(s, statsDirty);
  return s;
}

function addStat(key, n, host) {
  if (!statsDirty) statsDirty = { totals: {}, day: {}, sites: {} };
  statsDirty.totals[key] = (statsDirty.totals[key] || 0) + n;
  statsDirty.day[key] = (statsDirty.day[key] || 0) + n;
  if (host) {
    const site = baseDomain(host);
    const e = statsDirty.sites[site] || (statsDirty.sites[site] = {});
    e[key] = (e[key] || 0) + n;
  }
  clearTimeout(statsTimer);
  statsTimer = setTimeout(flushStats, 2000);
}

function mergeInto(s, d) {
  const day = today();
  for (const [k, v] of Object.entries(d.totals)) s.totals[k] = (s.totals[k] || 0) + v;
  const dd = s.daily[day] || (s.daily[day] = {});
  for (const [k, v] of Object.entries(d.day)) dd[k] = (dd[k] || 0) + v;
  for (const [site, e] of Object.entries(d.sites)) {
    const se = s.sites[site] || (s.sites[site] = {});
    for (const [k, v] of Object.entries(e)) se[k] = (se[k] || 0) + v;
    se.last = Date.now();
  }
}

export async function flushStats() {
  if (!statsDirty) return;
  const d = statsDirty;
  statsDirty = null;
  const s = structuredClone(await S.get('stats', emptyStats()));
  mergeInto(s, d);
  const settings = await S.getSettings();
  if (!settings.keepSiteStats) s.sites = {};
  // retention: 90 days of daily data, top 300 sites
  const days = Object.keys(s.daily).sort();
  for (const k of days.slice(0, Math.max(0, days.length - 90))) delete s.daily[k];
  const sites = Object.entries(s.sites);
  if (sites.length > 300) {
    sites.sort((a, b) => (b[1].last || 0) - (a[1].last || 0));
    s.sites = Object.fromEntries(sites.slice(0, 300));
  }
  await S.set('stats', s);
}

export async function resetStats() { statsDirty = null; await S.set('stats', emptyStats()); }

export function snapshot(tabId) {
  const t = tabs.get(tabId);
  return t ? { ...t, requests: undefined, requestCount: t.requests.length } : null;
}

export async function tabRequests(tabId) { return (await tab(tabId)).requests; }
