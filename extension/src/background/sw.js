// Aegis Shield — background service worker (entry point).
// All event listeners are registered synchronously at top level, as MV3 requires.

import { MODES, RULESETS, DEFAULT_SETTINGS, FEATURE_INFO, RULE_ID } from '../shared/constants.js';
import { CATALOG } from '../shared/catalog.js';
import { hostOf, baseDomain } from '../shared/domains.js';
import { validateRuleLine } from '../shared/filter-parser.js';
import * as S from './state.js';
import * as Lists from './lists.js';
import * as Network from './network.js';
import * as Cosmetic from './cosmetic.js';
import * as Custom from './custom.js';
import * as Knowledge from './knowledge.js';
import * as Activity from './activity.js';
import * as Smart from './smart.js';
import * as Scanner from './scanner.js';
import * as Threats from './threats.js';
import { runScriptlets, syncMainWorldScripts } from './scriptlets.js';

const DNR = chrome.declarativeNetRequest;
const HAS_DEBUG = !!DNR.onRuleMatchedDebug;

// ---------------------------------------------------------------- lifecycle

chrome.runtime.onInstalled.addListener(async (details) => {
  const s = await S.getSettings();
  await S.set('settings', s); // persist defaults
  await refreshAll();
  setupAlarms();
  if (details.reason === 'install') {
    await S.log('info', 'Aegis Shield installed — Standard Protection is on.');
    chrome.tabs.create({ url: chrome.runtime.getURL('ui/dashboard.html#overview?welcome=1') });
  }
  updateLists(false);
});

chrome.runtime.onStartup.addListener(async () => {
  const s = await S.getSettings();
  if (s.pausedUntil === -1) await S.updateSettings({ pausedUntil: 0 });
  await Custom.purgeExpired();
  await refreshAll();
  setupAlarms();
  updateLists(false);
});

function setupAlarms() {
  chrome.alarms.create('update-lists', { periodInMinutes: 60, delayInMinutes: 5 });
  chrome.alarms.create('housekeeping', { periodInMinutes: 30, delayInMinutes: 30 });
}

chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name === 'update-lists') updateLists(false);
  else if (a.name === 'resume') { await S.updateSettings({ pausedUntil: 0 }); await refreshAll(); await S.log('info', 'Protection resumed after pause.'); }
  else if (a.name === 'housekeeping') {
    const n = await Custom.purgeExpired();
    const sites = await S.getSites();
    let changed = false;
    for (const [h, e] of Object.entries(sites)) if (e.until && e.until < Date.now()) { delete sites[h]; changed = true; }
    if (changed) await S.set('sites', sites);
    if (n || changed) await refreshAll();
    await Activity.flushStats();
  }
});

let updating = null;
async function updateLists(force, ids) {
  if (updating) return updating;
  updating = (async () => {
    const settings = await S.getSettings();
    if (!settings.autoUpdate && !force && !ids) return { updated: 0 };
    const due = ids || (await Lists.dueLists(settings, S.featuresFor(settings), force));
    let ok = 0;
    for (const id of due) if ((await Lists.downloadList(id)).ok) ok++;
    if (due.length) {
      Knowledge.invalidate(); Cosmetic.invalidate();
      await Network.applyAll({ rebuildLists: ok > 0 });
    }
    return { updated: ok, attempted: due.length };
  })().finally(() => { updating = null; });
  return updating;
}

/** Re-apply everything after any configuration change. */
async function refreshAll(opts = {}) {
  Knowledge.invalidate(); Cosmetic.invalidate();
  await Network.applyAll(opts);
  await syncMainWorldScripts();
  await updateIcon();
}

async function updateIcon() {
  const s = await S.getSettings();
  const on = S.isActive(s);
  const sizes = [16, 32, 48, 128];
  const path = Object.fromEntries(sizes.map((n) => [n, `icons/icon${on ? '' : '-off'}-${n}.png`]));
  try { await chrome.action.setIcon({ path }); } catch { /* ignore */ }
  await chrome.action.setTitle({ title: on ? 'Aegis Shield — protection on' : S.isPaused(s) ? 'Aegis Shield — paused' : 'Aegis Shield — protection off' });
}

// ---------------------------------------------------------------- requests

chrome.webRequest.onBeforeRequest.addListener((d) => {
  if (d.tabId >= 0 && d.frameId === 0) Activity.resetTab(d.tabId, d.url);
}, { urls: ['<all_urls>'], types: ['main_frame'] });

chrome.webRequest.onCompleted.addListener((d) => {
  if (d.tabId >= 0 && d.type !== 'main_frame') Activity.recordRequest(d.tabId, { url: d.url, type: d.type, blocked: false });
}, { urls: ['<all_urls>'] });

chrome.webRequest.onErrorOccurred.addListener(async (d) => {
  if (d.error !== 'net::ERR_BLOCKED_BY_CLIENT' || HAS_DEBUG) return;
  // Packed installs: Chrome does not expose which rule matched. Classify via our domain index.
  const settings = await S.getSettings();
  if (!S.isActive(settings)) return;
  const idx = await Knowledge.getActive();
  const hit = idx.lookup(hostOf(d.url));
  const cat = hit ? (hit.cat === 'annoyance' ? 'ad' : hit.cat) : 'ad';
  Activity.recordBlock(d.tabId, cat === 'custom' ? 'ad' : cat, d.url, d.type);
}, { urls: ['<all_urls>'] });

if (HAS_DEBUG) {
  // Unpacked installs: exact attribution of every match to the rule that caused it.
  DNR.onRuleMatchedDebug.addListener(async ({ request, rule }) => {
    let cat = null;
    if (rule.rulesetId === '_dynamic') {
      const meta = await S.get('ruleMeta', {});
      if (rule.ruleId >= RULE_ID.LIST_START) cat = meta.lists?.[rule.ruleId];
      else if (rule.ruleId >= RULE_ID.CUSTOM_START) cat = meta.custom?.[rule.ruleId];
      else cat = 'allow';
    } else if (rule.rulesetId === '_session') cat = 'allow';
    else cat = RULESETS[rule.rulesetId]?.category;
    if (!cat || cat === 'allow' || cat === 'annoyance') { if (cat === 'annoyance') Activity.recordBlock(request.tabId, 'ad', request.url, request.type); return; }
    Activity.recordBlock(request.tabId, cat, request.url, request.type);
  });
}

// ---------------------------------------------------------------- navigation

chrome.webNavigation.onErrorOccurred.addListener((d) => { Threats.onMainFrameBlocked(d); });
chrome.webNavigation.onCreatedNavigationTarget.addListener((d) => { Threats.onCreatedNavigationTarget(d); });
chrome.webNavigation.onCommitted.addListener(async (d) => {
  Threats.onCommitted(d);
  Threats.onPopupCommitted(d);
  // list-provided scriptlets (bundled functions, list supplies only names + string args)
  if (!/^https?:/.test(d.url)) return;
  const settings = await S.getSettings();
  if (!S.isActive(settings)) return;
  const host = hostOf(d.url);
  const site = S.siteEntry(await S.getSites(), host);
  if (site?.disabled || site?.noCosmetic) return;
  const idx = await Cosmetic.getIndex();
  const entries = idx.scriptletsForHost(host).map(([name, args]) => [name, args]);
  if (!entries.length) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId: d.tabId, frameIds: [d.frameId] }, world: 'MAIN', injectImmediately: true, func: runScriptlets, args: [entries] });
  } catch { /* frame not scriptable */ }
});

chrome.tabs.onRemoved.addListener((tabId) => Activity.dropTab(tabId));

// ---------------------------------------------------------------- messages

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handle(msg, sender).then(sendResponse, (e) => sendResponse({ error: String(e?.message || e) }));
  return true;
});

async function handle(msg, sender) {
  const tabId = sender.tab?.id ?? -1;
  const frameId = sender.frameId ?? 0;
  switch (msg.type) {
    case 'cs:init': return csInit(msg, tabId, frameId);
    case 'cs:tokens': {
      const host = hostOf(msg.url);
      const idx = await Cosmetic.getIndex();
      const sels = idx.selectorsForTokens(host, msg.tokens || []);
      await Cosmetic.inject(tabId, frameId, sels);
      return { selectors: frameId === 0 ? sels : [] };
    }
    case 'cs:hidden': Activity.recordHidden(tabId, msg.n | 0); return { ok: true };
    case 'cs:popup-blocked': Activity.recordPopup(tabId); S.log('popup', `Blocked a pop-up window on ${hostOf(msg.url || sender.url || '')}`); return { ok: true };
    case 'cs:candidates': {
      const host = hostOf(msg.url);
      const site = S.siteEntry(await S.getSites(), host);
      if (site?.disabled || site?.noCosmetic) return { hide: [] };
      const r = await Smart.analyse({ tabId, host, candidates: msg.candidates || [], mode: 'auto' });
      if (r.hide.length) await Cosmetic.inject(tabId, frameId, r.hide);
      return { hide: r.hide, decisions: r.decisions.map((d) => ({ key: d.key, confidence: d.confidence, autoHidden: !!d.autoHidden })) };
    }
    case 'picker:analyze': return Smart.findMissing({ host: hostOf(msg.url), candidate: msg.candidate });
    case 'picker:save': {
      const results = [];
      for (const rule of msg.rules) {
        results.push(await Smart.approveRule({ rule, host: hostOf(msg.url), reason: msg.reason || 'Reported missed ad', confidence: msg.confidence, signals: msg.signals || [], tested: !!msg.tested, source: 'report', adHosts: msg.adHosts || [] }));
      }
      await refreshAll();
      const ids = results.flatMap((r) => r.added.map((x) => x.id));
      if (msg.selector) await Cosmetic.inject(tabId, frameId, [msg.selector]);
      return { ok: true, ruleIds: ids };
    }
    case 'picker:undo': await Custom.deleteRules(msg.ruleIds || []); await refreshAll(); if (msg.selector) await Cosmetic.remove(tabId, frameId, [msg.selector]); return { ok: true };
    case 'picker:fetch-more': {
      const meta = await Lists.getMeta();
      const missing = CATALOG.filter((l) => !meta[l.id]?.lastUpdated && l.category !== 'threat').map((l) => l.id);
      for (const id of missing) await Lists.downloadList(id);
      return { fetched: missing.length };
    }
    case 'blocked:proceed': await Threats.proceed(msg.url); return { ok: true };
    case 'api': {
      const fn = API[msg.method];
      if (!fn) throw new Error('Unknown method ' + msg.method);
      return fn(...(msg.args || []));
    }
    case 'ping': return { ok: true };
    default: return null;
  }
}

async function csInit(msg, tabId, frameId) {
  const settings = await S.getSettings();
  const features = S.featuresFor(settings);
  const host = hostOf(msg.url);
  const site = S.siteEntry(await S.getSites(), host);
  const active = S.isActive(settings) && !site?.disabled;
  const cosmeticOn = active && !site?.noCosmetic;
  let selectors = [];
  if (cosmeticOn) {
    const idx = await Cosmetic.getIndex();
    const r = idx.selectorsForHost(host);
    selectors = [...r.specific, ...r.generic];
    await Cosmetic.inject(tabId, frameId, selectors);
  }
  return {
    active, cosmetic: cosmeticOn, host,
    smart: cosmeticOn && settings.smartDetection,
    features: { youtube: features.youtube, stopAutoplay: features.stopAutoplay, annoyances: features.annoyances, cookieNotices: features.cookieNotices },
    selectors: msg.top ? selectors : [],
  };
}

// ---------------------------------------------------------------- UI API

async function activeTab(tabId) {
  if (tabId) return chrome.tabs.get(tabId);
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return t;
}

async function setSite(host, patch) {
  host = String(host || '').toLowerCase().trim().replace(/^www\./, '');
  if (!host) throw new Error('Missing website');
  const sites = await S.getSites();
  const cur = sites[host] || { added: Date.now() };
  const next = { ...cur, ...patch };
  for (const k of Object.keys(next)) if (next[k] === false || next[k] == null) delete next[k];
  if (!next.disabled && !next.noCosmetic && !next.noNetwork) delete sites[host]; else sites[host] = next;
  await S.set('sites', sites);
  await refreshAll();
  return sites[host] || null;
}

const API = {
  async getPopupState(tabId) {
    const tab = await activeTab(tabId);
    const settings = await S.getSettings();
    const url = tab?.url || '';
    const host = /^https?:/.test(url) ? hostOf(url) : '';
    const site = S.siteEntry(await S.getSites(), host);
    const stats = await Activity.getStats();
    const meta = await Lists.getMeta();
    const lists = await Lists.activeLists(settings, S.featuresFor(settings));
    const failing = lists.filter((l) => meta[l.id]?.status === 'error');
    const neverLoaded = lists.filter((l) => !meta[l.id]?.lastUpdated);
    const pending = (await Smart.getSuggestions()).filter((s) => s.status === 'pending');
    await Activity.tab(tab?.id ?? -1);
    return {
      tabId: tab?.id, host, url: host ? new URL(url).origin : '', isWeb: !!host,
      enabled: settings.enabled, paused: S.isPaused(settings), pausedUntil: settings.pausedUntil, active: S.isActive(settings),
      mode: settings.mode, modeLabel: MODES[settings.mode].label, theme: settings.theme,
      site, tab: tab ? Activity.snapshot(tab.id) : null,
      today: stats.daily[Activity.today()] || {}, totals: stats.totals,
      alerts: [
        ...(failing.length ? [{ level: 'warn', text: `${failing.length} filter list${failing.length > 1 ? 's' : ''} failed to update`, action: 'lists' }] : []),
        ...(neverLoaded.length && updating ? [{ level: 'info', text: 'Downloading filter lists…', action: 'lists' }] : []),
        ...(pending.length ? [{ level: 'info', text: `${pending.length} Smart Detection suggestion${pending.length > 1 ? 's' : ''} to review`, action: 'smart' }] : []),
      ],
      pendingSuggestions: pending.filter((s) => s.host === host).length,
    };
  },
  async setEnabled(on) {
    await S.updateSettings({ enabled: !!on, pausedUntil: 0 });
    chrome.alarms.clear('resume');
    await refreshAll();
    await S.log('info', on ? 'Protection turned on.' : 'Protection turned off by you (malware protection is off too).');
    return true;
  },
  async pause(minutes) {
    const until = minutes === 'restart' ? -1 : Date.now() + minutes * 60e3;
    await S.updateSettings({ pausedUntil: until });
    if (until > 0) chrome.alarms.create('resume', { when: until });
    await refreshAll();
    await S.log('info', minutes === 'restart' ? 'Protection paused until the browser restarts.' : `Protection paused for ${minutes} minutes.`);
  },
  async resume() { await S.updateSettings({ pausedUntil: 0 }); chrome.alarms.clear('resume'); await refreshAll(); },

  async getSettings() { return { settings: await S.getSettings(), modes: MODES, featureInfo: FEATURE_INFO, defaults: DEFAULT_SETTINGS }; },
  async updateSettings(patch) {
    const allowed = ['theme', 'badge', 'smartDetection', 'autoUpdate', 'updateIntervalHours', 'keepSiteStats', 'notifyImportant', 'ruleBudget'];
    const clean = Object.fromEntries(Object.entries(patch).filter(([k]) => allowed.includes(k)));
    const s = await S.updateSettings(clean);
    if ('keepSiteStats' in clean && !clean.keepSiteStats) { const st = await Activity.getStats(); st.sites = {}; await S.set('stats', st); }
    if ('ruleBudget' in clean) await refreshAll({ rebuildLists: true });
    if ('badge' in clean) { const tabs = await chrome.tabs.query({}); tabs.forEach((t) => Activity.updateBadge(t.id)); }
    return s;
  },
  async setMode(mode) {
    if (!MODES[mode]) throw new Error('Unknown mode');
    const s = await S.getSettings();
    const patch = { mode };
    if (mode === 'custom' && s.mode !== 'custom') patch.custom = { features: { ...S.featuresFor(s) }, lists: await Lists.selectedListIds(s) };
    await S.updateSettings(patch);
    await refreshAll();
    await S.log('info', `Protection mode set to ${MODES[mode].label}.`);
    updateLists(false);
    return true;
  },
  async setFeature(key, value) {
    if (!(key in FEATURE_INFO)) throw new Error('Unknown feature');
    let s = await S.getSettings();
    if (s.mode !== 'custom') { await API.setMode('custom'); s = await S.getSettings(); }
    s.custom.features[key] = value;
    await S.set('settings', s);
    await refreshAll();
    updateLists(false);
    return s.custom.features;
  },

  // ---- sites / compatibility
  async getSites() { return S.getSites(); },
  async setSite(host, patch) { return setSite(host, patch); },
  async removeSite(host) { const sites = await S.getSites(); delete sites[host]; await S.set('sites', sites); await refreshAll(); },
  async troubleshoot(host) {
    const site = S.siteEntry(await S.getSites(), host);
    const custom = await Custom.rulesForHost(host);
    const sugg = (await Smart.getSuggestions()).filter((s) => s.host === host && (s.status === 'auto' || s.status === 'approved'));
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const reqs = tab && hostOf(tab.url || '') === host ? await Activity.tabRequests(tab.id) : [];
    const blockedHosts = {};
    for (const r of reqs) if (r.b) blockedHosts[r.h] = (blockedHosts[r.h] || 0) + 1;
    const report = [`Aegis Shield troubleshooting report for ${host}`, `Generated ${new Date().toISOString()}`, `Mode: ${(await S.getSettings()).mode}`,
      `Site exception: ${site ? JSON.stringify(site) : 'none'}`, `Custom rules for this site: ${custom.length}`, ...custom.map((r) => '  ' + r.raw),
      `Smart Detection auto-hidden here: ${sugg.filter((s) => s.status === 'auto').length}`, 'Blocked hosts on this page:',
      ...Object.entries(blockedHosts).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([h, n]) => `  ${h} (${n})`)].join('\n');
    return { site, customRules: custom, smartRules: sugg, blockedHosts, report };
  },
  async restoreDefaults(host) {
    const sites = await S.getSites();
    delete sites[host];
    await S.set('sites', sites);
    const custom = await Custom.rulesForHost(host);
    if (custom.length) await Custom.deleteRules(custom.map((r) => r.id));
    for (const s of (await Smart.getSuggestions()).filter((x) => x.host === host && x.status === 'auto')) await Smart.rejectSuggestion(s.id);
    await refreshAll();
    await S.log('info', `Restored default filtering on ${host} (removed ${custom.length} custom rule(s)).`);
    return { removedRules: custom.length };
  },

  // ---- statistics
  async getStats() { await Activity.flushStats(); return Activity.getStats(); },
  async resetStats() { await Activity.resetStats(); return true; },
  async getActivityLog() { return S.get('activityLog', []); },

  // ---- filter lists
  async getLists() {
    const settings = await S.getSettings();
    const features = S.featuresFor(settings);
    const all = await Lists.allLists();
    const meta = await Lists.getMeta();
    const selected = new Set(await Lists.selectedListIds(settings));
    const active = new Set((await Lists.activeLists(settings, features)).map((l) => l.id));
    const build = await S.get('listBuild', null);
    return {
      mode: settings.mode, recommended: MODES.standard.lists, updating: !!updating,
      lists: all.map((l) => ({ ...l, meta: meta[l.id] || { status: 'never' }, selected: selected.has(l.id), active: active.has(l.id),
        inUse: build?.report?.perList?.[l.id] || null })),
      report: build?.report || null, counts: await Network.ruleCounts(),
    };
  },
  async setListEnabled(id, on) {
    const info = await Lists.listInfo(id);
    if (!info) throw new Error('Unknown list');
    if (info.isCustom) { await Lists.setCustomListEnabled(id, on); }
    else {
      let s = await S.getSettings();
      if (s.mode !== 'custom') { await API.setMode('custom'); s = await S.getSettings(); }
      const set = new Set(s.custom.lists);
      on ? set.add(id) : set.delete(id);
      s.custom.lists = [...set];
      await S.set('settings', s);
    }
    await refreshAll();
    const meta = await Lists.getMeta();
    if (on && !meta[id]?.lastUpdated) await updateLists(true, [id]);
    return true;
  },
  async updateList(id) { return updateLists(true, [id]); },
  async updateAllLists() { return updateLists(true); },
  async addCustomList(spec) { const id = await Lists.addCustomList(spec); await refreshAll({ rebuildLists: true }); return id; },
  async removeCustomList(id) { await Lists.removeCustomList(id); await refreshAll({ rebuildLists: true }); return true; },
  async getUpdateLog() { return S.get('updateLog', []); },

  // ---- custom rules
  async getCustomRules() { return { rules: await Custom.getRules(), history: (await Custom.getHistory()).slice(0, 10) }; },
  async validateRule(line) { return validateRuleLine(line); },
  async addCustomRules(text, meta) { const r = await Custom.addRules(text, meta || { source: 'manual' }); if (r.added.length) await refreshAll(); return r; },
  async updateCustomRule(id, patch) { const r = await Custom.updateRule(id, patch); await refreshAll(); return r; },
  async deleteCustomRules(ids) { const n = await Custom.deleteRules(ids); await refreshAll(); return n; },
  async undoCustom() { const r = await Custom.undoLast(); await refreshAll(); return r; },
  async exportCustomRules() { return Custom.exportText(); },

  // ---- smart detection
  async getSmartState() {
    const settings = await S.getSettings();
    return { enabled: settings.smartDetection, autoPolicy: S.featuresFor(settings).smartAuto, suggestions: await Smart.getSuggestions(), learning: await Smart.getLearning(), updateLog: (await S.get('updateLog', [])).slice(0, 15) };
  },
  async approveSuggestion(id, editedRule, useNetwork) {
    const s = (await Smart.getSuggestions()).find((x) => x.id === id);
    if (!s) throw new Error('Suggestion not found');
    const rule = editedRule || (useNetwork && s.networkProposal ? s.networkProposal.rule : s.rule);
    const r = await Smart.approveRule({ rule, host: s.host, suggestionId: id, reason: `${s.description} — ${s.reasons?.[0] || ''}`, confidence: s.confidence, signals: s.signals, tested: s.tested, adHosts: s.adHost ? [s.adHost] : [] });
    await refreshAll();
    return r;
  },
  async rejectSuggestion(id) { await Smart.rejectSuggestion(id); await refreshAll(); return true; },
  async deleteSuggestion(id) { await Smart.deleteSuggestion(id); return true; },
  async clearResolvedSuggestions() { await S.set('suggestions', (await Smart.getSuggestions()).filter((s) => s.status === 'pending')); return true; },
  async resetLearning() { await Smart.resetLearning(); return true; },
  async setSmartEnabled(on) { await S.updateSettings({ smartDetection: !!on }); return true; },

  // ---- scanner / picker
  async scanTab(tabId) { const t = await activeTab(tabId); return Scanner.scanTab(t.id); },
  async getScans() { return S.get('scans', []); },
  async clearScans() { await S.set('scans', []); return true; },
  async findingAction(scanId, findingId, action, payload) { const r = await Scanner.findingAction(scanId, findingId, action, payload); await refreshAll(); return r; },
  async startPicker(tabId) {
    const t = await activeTab(tabId);
    if (!/^https?:/.test(t.url || '')) throw new Error('The picker works on regular websites only.');
    await Scanner.ensureContent(t.id);
    await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['src/content/picker.js'] });
    return true;
  },

  // ---- misc
  async getOverview() {
    const settings = await S.getSettings();
    const stats = await Activity.getStats();
    const counts = await Network.ruleCounts();
    const meta = await Lists.getMeta();
    const lists = await Lists.activeLists(settings, S.featuresFor(settings));
    const sugg = await Smart.getSuggestions();
    return {
      settings, mode: MODES[settings.mode], active: S.isActive(settings), stats, counts,
      lists: lists.map((l) => ({ id: l.id, name: l.name, status: meta[l.id]?.status || 'never', lastUpdated: meta[l.id]?.lastUpdated })),
      pending: sugg.filter((s) => s.status === 'pending').length, log: (await S.get('activityLog', [])).slice(0, 12),
      debugAttribution: HAS_DEBUG,
    };
  },
  async exportAll() {
    const keys = ['settings', 'sites', 'custom', 'learning'];
    const out = { format: 'aegis-backup-1', exported: new Date().toISOString() };
    for (const k of keys) out[k] = await S.get(k, null);
    const meta = await Lists.getMeta();
    out.customLists = Object.fromEntries(Object.entries(meta).filter(([, m]) => m.custom).map(([id, m]) => [id, { custom: m.custom, enabled: m.enabled }]));
    return out;
  },
  async importAll(data) {
    if (!data || data.format !== 'aegis-backup-1') throw new Error('This is not an Aegis Shield backup file.');
    if (data.settings) await S.set('settings', { ...DEFAULT_SETTINGS, ...data.settings });
    if (data.sites && typeof data.sites === 'object') await S.set('sites', data.sites);
    if (Array.isArray(data.custom)) {
      const ok = data.custom.filter((r) => r && typeof r.raw === 'string' && validateRuleLine(r.raw).ok);
      await S.set('custom', ok);
    }
    if (data.customLists) {
      const meta = await Lists.getMeta();
      for (const [id, m] of Object.entries(data.customLists)) if (!Lists.validateListUrl(m.custom?.url)) meta[id] = { status: 'never', ...m };
      await S.set('lists', meta);
    }
    await refreshAll({ rebuildLists: true });
    updateLists(false);
    return true;
  },
  async resetAll() {
    await chrome.storage.local.clear();
    await S.set('settings', structuredClone(DEFAULT_SETTINGS));
    await refreshAll({ rebuildLists: true });
    updateLists(true);
    return true;
  },
  async getAbout() {
    return { version: chrome.runtime.getManifest().version, catalog: CATALOG, debugAttribution: HAS_DEBUG, permissions: chrome.runtime.getManifest().permissions };
  },
};

// Test hook (used by the automated Chrome tests via DevTools; harmless otherwise).
globalThis.__aegis = { API, refreshAll, updateLists, handle, baseDomain };

// Record unexpected errors locally (shown nowhere else; used by the automated tests).
globalThis.__errs = [];
self.addEventListener('error', (e) => { globalThis.__errs.push(String(e.message)); });
self.addEventListener('unhandledrejection', (e) => { globalThis.__errs.push(String(e.reason?.message || e.reason)); });
