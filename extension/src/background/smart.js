// Smart Detection + Find Missing Filters + local learning.
//
// Pipeline for each candidate element reported by a content script:
//   detect (content) -> score (smart-engine) -> check existing coverage ->
//   search cached lists -> propose rule -> evaluate risk -> auto-apply only
//   when confidence is high AND the mode allows it -> otherwise ask the user.
// Learning is local: signal weights move slightly with every approve/reject,
// rejected rules are never proposed again, and third-party hosts seen in
// approved ads on several different sites become "discovered patterns".

import { scoreCandidate, evaluateRisk, learn, DEFAULT_WEIGHTS } from '../shared/smart-engine.js';
import { baseDomain, matchesHostList } from '../shared/domains.js';
import { ESSENTIAL_HOSTS } from '../shared/constants.js';
import * as Knowledge from './knowledge.js';
import * as Cosmetic from './cosmetic.js';
import * as Custom from './custom.js';
import * as Activity from './activity.js';
import * as S from './state.js';

const MAX_SUGGESTIONS = 300;

export async function getLearning() {
  const l = await S.get('learning', null);
  if (l) return l;
  const salt = crypto.getRandomValues(new Uint32Array(2)).join('-');
  const fresh = { weights: { ...DEFAULT_WEIGHTS }, rejected: [], hostSites: {}, salt, approvedCount: 0, rejectedCount: 0 };
  await S.set('learning', fresh);
  return fresh;
}

async function siteHash(host, salt) {
  const data = new TextEncoder().encode(salt + '|' + baseDomain(host));
  const d = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(d).slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function getSuggestions() { return S.get('suggestions', []); }
async function saveSuggestions(list) {
  if (list.length > MAX_SUGGESTIONS) {
    // drop oldest resolved first
    list.sort((a, b) => (a.status === 'pending' ? -1 : 0) - (b.status === 'pending' ? -1 : 0) || b.ts - a.ts);
    list.length = MAX_SUGGESTIONS;
  }
  await S.set('suggestions', list);
}

function cosmeticRule(host, selector) { return `${host}##${selector}`; }

function describe(c) {
  if (c.kind === 'overlay') return `${c.overlayType || 'Page'} overlay (${Math.round(c.coverage * 100)}% of the screen)`;
  if (c.kind === 'fakeDownload') return `Fake “${c.text || 'download'}” button`;
  const what = c.tag === 'iframe' ? 'Embedded frame' : c.tag === 'ins' ? 'Ad slot' : 'Page element';
  return `${what}${c.w && c.h ? ` ${c.w}×${c.h}` : ''}${c.iframeHosts?.[0] ? ` from ${c.iframeHosts[0]}` : ''}`;
}

/**
 * Analyse candidates. mode: 'auto' (background detection), 'scan', 'report'.
 * Returns {decisions:[...], hide:[selectors]}
 */
export async function analyse({ tabId, host, candidates, mode = 'auto' }) {
  const settings = await S.getSettings();
  const features = S.featuresFor(settings);
  const idx = await Knowledge.getActive();
  const cos = await Cosmetic.getIndex();
  const learning = await getLearning();
  const sugg = await getSuggestions();
  const rejected = new Set(learning.rejected.map((r) => r.rule));
  const decisions = [];
  const hide = [];
  let changed = false;

  for (const c of candidates.slice(0, 40)) {
    const s = scoreCandidate(c, { lookup: (h) => idx.lookup(h), weights: learning.weights, pageHost: host });
    const rule = c.selector ? cosmeticRule(host, c.selector) : null;
    const existing = c.selector ? cos.hasSelector(host, c.selector) : null;
    const risk = evaluateRisk({ type: 'cosmetic', selector: c.selector, host, matchCount: c.matchCount }, c);
    const d = {
      key: c.key, selector: c.selector, rule, kind: c.kind, description: describe(c), ...s, risk, existing,
      networkProposal: null, rejected: rule ? rejected.has(rule) : false,
    };
    // network proposal: unknown third-party frame host inside a likely ad
    const unknownHosts = (c.iframeHosts || []).filter((h) => !idx.lookup(h) && baseDomain(h) !== baseDomain(host) && !matchesHostList(h, ESSENTIAL_HOSTS));
    if (unknownHosts.length && s.confidence !== 'low') {
      const dom = baseDomain(unknownHosts[0]);
      const nr = `||${dom}^$third-party`;
      d.networkProposal = { rule: nr, domain: dom, risk: evaluateRisk({ type: 'network', domain: dom }, { pageHost: host, resourceTypes: ['sub_frame'] }), rejected: rejected.has(nr) };
    }
    decisions.push(d);
    if (mode !== 'auto' || d.rejected || !rule || s.confidence === 'low' || existing) continue;

    // Auto-apply policy
    const strongEvidence = s.signals.some((k) => ['knownAdHost', 'adMarkup', 'adClickLink', 'fakeDownload', 'clickOverlay'].includes(k));
    const overlayAllowed = c.kind !== 'overlay' || c.clickOverlay ||
      (c.overlayType === 'cookie' ? features.cookieNotices : features.annoyances);
    let auto = false;
    if (settings.smartDetection && s.confidence === 'high' && risk.level === 'low' && overlayAllowed) {
      if (features.smartAuto === 'high') auto = true;
      else if (features.smartAuto === 'known' && strongEvidence && c.kind !== 'overlay') auto = true;
    }
    if (auto) { hide.push(c.selector); d.autoHidden = true; }

    // Record suggestion (pending review) for medium/high not auto-hidden, or auto ones for transparency.
    if (!settings.smartDetection) continue;
    const dup = sugg.find((x) => x.rule === rule);
    if (dup) { dup.seen = (dup.seen || 1) + 1; dup.lastSeen = Date.now(); changed = true; continue; }
    sugg.unshift({
      id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ts: Date.now(), host, kind: 'cosmetic',
      rule, selector: c.selector, confidence: s.confidence, score: s.score, reasons: s.reasons, signals: s.signals,
      risk, description: d.description, status: auto ? 'auto' : 'pending', source: 'smart', matchCount: c.matchCount,
      networkProposal: d.networkProposal, adHost: s.adHost, tested: false, seen: 1,
    });
    changed = true;
  }
  if (changed) await saveSuggestions(sugg);
  if (hide.length && tabId >= 0) Activity.recordHidden(tabId, hide.length, true);
  return { decisions, hide };
}

/**
 * Find Missing Filters for one element (Report a Missed Ad / scanner).
 * Checks active rules, searches every cached trusted list, proposes a rule.
 */
export async function findMissing({ host, candidate }) {
  const [res] = (await analyse({ tabId: -1, host, candidates: [candidate], mode: 'report' })).decisions;
  const tokens = [...(candidate.classes || []).map((c) => '.' + c), ...(candidate.id ? ['#' + candidate.id] : []), ...(candidate.ancestorTokens || [])];
  const listMatches = await Cosmetic.searchAllLists(host, tokens);
  // network knowledge across all cached lists
  const everything = await Knowledge.getEverything();
  const active = await Knowledge.getActive();
  const hostFindings = (candidate.hosts || []).slice(0, 12).map((h) => {
    const a = active.lookup(h);
    const e = everything.lookup(h);
    return { host: h, activeRule: a ? { domain: a.domain, cat: a.cat, source: a.src } : null, availableRule: !a && e ? { domain: e.domain, cat: e.cat, source: e.src } : null, thirdParty: baseDomain(h) !== baseDomain(host) };
  });
  return { analysis: res, listMatches, hostFindings };
}

/** Save a rule produced by Smart Detection / report flow (user approved). */
export async function approveRule({ rule, host, suggestionId, reason, confidence, signals, tested, source = 'smart', adHosts = [] }) {
  const r = await Custom.addRules(rule, { source, reason: reason || 'Approved from Smart Detection', confidence, suggestionId, tested });
  if (r.errors.length) throw new Error(r.errors[0].error);
  const learning = await getLearning();
  if (signals?.length) learning.weights = learn(learning.weights, signals, +1);
  learning.approvedCount++;
  // pattern discovery: same ad host approved across different sites
  for (const h of adHosts) {
    const d = baseDomain(h);
    if (!d || matchesHostList(d, ESSENTIAL_HOSTS) || baseDomain(host) === d) continue;
    const hs = await siteHash(host, learning.salt);
    const arr = learning.hostSites[d] || (learning.hostSites[d] = []);
    if (!arr.includes(hs)) arr.push(hs);
    if (arr.length > 20) arr.splice(0, arr.length - 20);
  }
  await S.set('learning', learning);
  if (suggestionId) await setSuggestionStatus(suggestionId, 'approved', { ruleIds: r.added.map((x) => x.id) });
  await discoverPatterns();
  return r;
}

export async function rejectSuggestion(id) {
  const sugg = await getSuggestions();
  const s = sugg.find((x) => x.id === id);
  if (!s) return;
  const learning = await getLearning();
  learning.weights = learn(learning.weights, s.signals || [], -1);
  learning.rejected.unshift({ rule: s.rule, ts: Date.now() });
  if (learning.rejected.length > 500) learning.rejected.length = 500;
  learning.rejectedCount++;
  await S.set('learning', learning);
  s.status = 'rejected';
  s.resolvedAt = Date.now();
  await saveSuggestions(sugg);
}

export async function setSuggestionStatus(id, status, extra = {}) {
  const sugg = await getSuggestions();
  const s = sugg.find((x) => x.id === id);
  if (!s) return;
  Object.assign(s, { status, resolvedAt: Date.now(), ...extra });
  await saveSuggestions(sugg);
}

export async function deleteSuggestion(id) {
  await saveSuggestions((await getSuggestions()).filter((s) => s.id !== id));
}

export async function addSuggestion(s) {
  const sugg = await getSuggestions();
  if (sugg.some((x) => x.rule === s.rule && x.status === 'pending')) return null;
  const entry = { id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ts: Date.now(), status: 'pending', seen: 1, ...s };
  sugg.unshift(entry);
  await saveSuggestions(sugg);
  return entry;
}

/** Hosts approved as ad sources on ≥2 different sites -> propose a global network rule. */
export async function discoverPatterns() {
  const learning = await getLearning();
  const idx = await Knowledge.getActive();
  const sugg = await getSuggestions();
  for (const [d, sites] of Object.entries(learning.hostSites)) {
    if (sites.length < 2) continue;
    if (idx.lookup(d)) continue;
    const rule = `||${d}^$third-party`;
    if (learning.rejected.some((r) => r.rule === rule) || sugg.some((s) => s.rule === rule)) continue;
    sugg.unshift({
      id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), ts: Date.now(), host: '*', kind: 'network',
      rule, domain: d, confidence: sites.length >= 3 ? 'high' : 'medium', score: sites.length >= 3 ? 0.8 : 0.6,
      reasons: [`You confirmed ads served from ${d} on ${sites.length} different websites`, 'Not covered by any of your enabled filter lists'],
      signals: [], risk: evaluateRisk({ type: 'network', domain: d }, {}), description: `New advertising pattern: ${d}`,
      status: 'pending', source: 'pattern', tested: false, seen: sites.length,
    });
  }
  await saveSuggestions(sugg);
}

export async function resetLearning() {
  await S.remove('learning');
  await getLearning();
}
