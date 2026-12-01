// Network filtering engine: turns settings + lists + custom rules + site
// exceptions into declarativeNetRequest static-ruleset toggles and dynamic rules.
// Chrome evaluates the rules natively; the extension never sees or delays
// requests, which is why MV3 blocking has essentially zero page-load cost.

import { PRIORITY, RULE_ID } from '../shared/constants.js';
import { buildListRules, buildCustomRules } from '../shared/dnr-builder.js';
import * as Lists from './lists.js';
import * as Custom from './custom.js';
import * as S from './state.js';

const DNR = chrome.declarativeNetRequest;
const RESERVE = 1500; // room kept for custom + site rules

let applying = Promise.resolve();

/** Serialise all rule updates — DNR calls must not interleave. */
export function applyAll(opts = {}) {
  applying = applying.then(() => doApply(opts)).catch((e) => console.error('[aegis] apply failed', e));
  return applying;
}

async function doApply({ rebuildLists = false } = {}) {
  const settings = await S.getSettings();
  const features = S.featuresFor(settings);
  const active = S.isActive(settings);

  // 1) Static rulesets
  const want = {
    ads: features.networkAds, trackers: features.trackers, trackers_strict: features.trackersStrict,
    threats: features.threats, youtube: features.youtube, url_cleaning: features.urlCleaning,
    tracker_cookies: features.trackerCookies,
  };
  const enabled = new Set(await DNR.getEnabledRulesets());
  const enableRulesetIds = [], disableRulesetIds = [];
  for (const [id, on] of Object.entries(want)) {
    const should = active && on;
    if (should && !enabled.has(id)) enableRulesetIds.push(id);
    if (!should && enabled.has(id)) disableRulesetIds.push(id);
  }
  if (enableRulesetIds.length || disableRulesetIds.length) await DNR.updateEnabledRulesets({ enableRulesetIds, disableRulesetIds });

  // 2) Dynamic rules
  const existing = await DNR.getDynamicRules();
  const byRange = (lo, hi) => existing.filter((r) => r.id >= lo && r.id <= hi);

  // Global off switch (also covers paused state)
  const ctl = [];
  if (!active) ctl.push({ id: RULE_ID.GLOBAL_OFF, priority: PRIORITY.GLOBAL_OFF, action: { type: 'allowAllRequests' }, condition: { resourceTypes: ['main_frame', 'sub_frame'] } });

  // Site exceptions
  const sites = await S.getSites();
  const siteRules = [];
  let sid = RULE_ID.SITE_START;
  const allowHosts = Object.entries(sites).filter(([, e]) => (e.disabled || e.noNetwork) && (!e.until || e.until > Date.now())).map(([h]) => h);
  for (let i = 0; i < allowHosts.length; i += 500) {
    siteRules.push({ id: sid++, priority: PRIORITY.SITE_ALLOW, action: { type: 'allowAllRequests' }, condition: { requestDomains: allowHosts.slice(i, i + 500), resourceTypes: ['main_frame'] } });
  }

  // Custom rules
  const customCompiled = await Custom.compiledActive();
  const custom = buildCustomRules(customCompiled, { startId: RULE_ID.CUSTOM_START, endId: RULE_ID.CUSTOM_END });

  await replaceRange(existing.filter((r) => r.id < RULE_ID.SITE_START), ctl);
  await replaceRange(byRange(RULE_ID.SITE_START, RULE_ID.SITE_END), siteRules);
  const customOk = await replaceRange(byRange(RULE_ID.CUSTOM_START, RULE_ID.CUSTOM_END), custom.rules);

  // List rules: rebuild only if list selection/content changed
  const lists = await Lists.activeLists(settings, features);
  const meta = await Lists.getMeta();
  const sig = lists.map((l) => l.id + ':' + (meta[l.id]?.lastUpdated || 0)).join(',');
  const prev = await S.get('listBuild', null);
  const haveListRules = existing.some((r) => r.id >= RULE_ID.LIST_START);
  let report = prev?.report || null;
  if (rebuildLists || !prev || prev.sig !== sig || (!haveListRules && lists.length)) {
    report = await rebuildListRules(lists, existing.filter((r) => r.id >= RULE_ID.LIST_START), siteRules.length + custom.rules.length + ctl.length, settings);
    await S.set('listBuild', { sig, report, at: Date.now() });
  }
  const ruleMeta = await S.get('ruleMeta', {});
  ruleMeta.custom = Object.fromEntries(custom.rules.map((r) => [r.id, r.action.type === 'block' ? 'ad' : 'allow']));
  ruleMeta.customOwner = Object.fromEntries(Object.entries(custom.meta).map(([id, m]) => [id, m.custom]));
  await S.set('ruleMeta', ruleMeta);
  return { report, customOk };
}

async function replaceRange(oldRules, newRules) {
  const same = oldRules.length === newRules.length && oldRules.every((r, i) => JSON.stringify(normalize(r)) === JSON.stringify(normalize(newRules[i])));
  if (same) return true;
  try {
    await DNR.updateDynamicRules({ removeRuleIds: oldRules.map((r) => r.id), addRules: newRules });
    return true;
  } catch (e) {
    console.warn('[aegis] rule update failed, adding valid rules one by one', e);
    await DNR.updateDynamicRules({ removeRuleIds: oldRules.map((r) => r.id) });
    let ok = true;
    for (const r of newRules) {
      try { await DNR.updateDynamicRules({ addRules: [r] }); } catch { ok = false; }
    }
    return ok;
  }
}

function normalize(r) {
  return { id: r.id, priority: r.priority, action: r.action, condition: r.condition };
}

async function rebuildListRules(lists, oldRules, reservedUsed, settings) {
  const max = DNR.MAX_NUMBER_OF_DYNAMIC_RULES || 30000;
  const budget = Math.max(1000, (settings.ruleBudget || max) - RESERVE - reservedUsed);
  const compiled = [];
  for (const l of lists) {
    const c = await Lists.getCompiled(l.id);
    if (c) compiled.push({ id: l.id, category: l.category === 'annoyance' ? 'ad' : l.category, compiled: c });
  }
  // Pre-check regex rules with Chrome's own RE2 validator.
  for (const l of compiled) {
    const keep = [];
    for (const r of l.compiled.net.rules) {
      if (r.re) {
        try {
          const res = await DNR.isRegexSupported({ regex: r.c.regexFilter, isCaseSensitive: !!r.c.isUrlFilterCaseSensitive });
          if (!res.isSupported) continue;
        } catch { continue; }
      }
      keep.push(r);
    }
    l.compiled.net.rules = keep;
  }
  const { rules, meta, report } = buildListRules(compiled, { startId: RULE_ID.LIST_START, budget, maxRegex: 400 });

  await DNR.updateDynamicRules({ removeRuleIds: oldRules.map((r) => r.id) });
  const invalid = await addInBatches(rules);
  report.invalid = invalid.length;
  report.invalidSamples = invalid.slice(0, 5);
  report.budget = budget;
  report.limit = max;
  report.at = Date.now();
  const ruleMeta = await S.get('ruleMeta', {});
  ruleMeta.lists = Object.fromEntries(rules.map((r) => [r.id, r.action.type === 'block' ? meta[r.id].category : 'allow']));
  ruleMeta.listOwner = Object.fromEntries(Object.entries(meta).map(([id, m]) => [id, m.list]));
  await S.set('ruleMeta', ruleMeta);
  return report;
}

/** Add rules in batches; if Chrome rejects a batch, drop the offending rule and retry. */
async function addInBatches(rules) {
  const invalid = [];
  const BATCH = 5000;
  for (let i = 0; i < rules.length; i += BATCH) {
    let batch = rules.slice(i, i + BATCH);
    for (let attempt = 0; attempt < 60 && batch.length; attempt++) {
      try { await DNR.updateDynamicRules({ addRules: batch }); batch = []; break; } catch (e) {
        const m = String(e.message || e).match(/id (\d+)/);
        if (!m) { // unknown failure: fall back to bisecting
          const half = Math.ceil(batch.length / 2);
          if (batch.length === 1) { invalid.push({ rule: batch[0], error: String(e.message) }); batch = []; break; }
          const a = batch.slice(0, half), b = batch.slice(half);
          invalid.push(...(await addInBatches(a)), ...(await addInBatches(b)));
          batch = [];
          break;
        }
        const bad = Number(m[1]);
        const idx = batch.findIndex((r) => r.id === bad);
        if (idx < 0) break;
        invalid.push({ rule: batch[idx], error: String(e.message) });
        batch.splice(idx, 1);
      }
    }
  }
  return invalid;
}

/** Temporary allow rule for a threat domain the user chose to visit anyway. */
export async function allowThreatOnce(host) {
  const rules = await DNR.getSessionRules();
  const id = Math.max(0, ...rules.map((r) => r.id)) + 1;
  await DNR.updateSessionRules({ addRules: [{ id, priority: PRIORITY.THREAT_PROCEED, action: { type: 'allow' }, condition: { requestDomains: [host], resourceTypes: ['main_frame', 'sub_frame'] } }] });
}

export async function ruleCounts() {
  const dyn = await DNR.getDynamicRules();
  const enabled = await DNR.getEnabledRulesets();
  let available = null;
  try { available = await DNR.getAvailableStaticRuleCount(); } catch { /* older Chrome */ }
  return {
    dynamic: dyn.length,
    dynamicLimit: DNR.MAX_NUMBER_OF_DYNAMIC_RULES || 30000,
    lists: dyn.filter((r) => r.id >= RULE_ID.LIST_START).length,
    custom: dyn.filter((r) => r.id >= RULE_ID.CUSTOM_START && r.id <= RULE_ID.CUSTOM_END).length,
    sites: dyn.filter((r) => r.id >= RULE_ID.SITE_START && r.id <= RULE_ID.SITE_END).length,
    domainsCovered: dyn.reduce((n, r) => n + (r.condition.requestDomains?.length || 1), 0),
    staticEnabled: enabled,
    staticAvailable: available,
  };
}
