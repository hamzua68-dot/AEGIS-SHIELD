// Website Scanner: combines what the page looks like (content script) with the
// requests the tab actually made (webRequest observation) and produces
// explained findings. Results are stored locally (last 30 scans).

import { baseDomain, matchesHostList } from '../shared/domains.js';
import { ESSENTIAL_HOSTS } from '../shared/constants.js';
import { evaluateRisk } from '../shared/smart-engine.js';
import * as Activity from './activity.js';
import * as Knowledge from './knowledge.js';
import * as Smart from './smart.js';
import * as Custom from './custom.js';
import * as S from './state.js';

const TRACKING_PATH = /\/(collect|pixel|track(ing)?|beacon|analytics|telemetry|events?|log|impression|metrics|stats|tr|p\.gif|b\.gif|1x1)\b/i;
const SUSPICIOUS_SCRIPT = /(ads?|advert|pop(under|up)?|track|analytic|pixel|fingerprint|tag|beacon|affiliate)[\w.-]*\.js/i;

export async function ensureContent(tabId) {
  try {
    const r = await chrome.tabs.sendMessage(tabId, { type: 'ping' }, { frameId: 0 });
    if (r?.ok) return true;
  } catch { /* not injected */ }
  try {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: false }, files: ['src/content/signals.js', 'src/content/content.js'] });
    return true;
  } catch { return false; }
}

export async function scanTab(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!/^https?:/.test(tab.url || '')) throw new Error('Only regular websites can be scanned.');
  if (!(await ensureContent(tabId))) throw new Error('This page cannot be scanned (Chrome blocks extensions here).');
  const page = await chrome.tabs.sendMessage(tabId, { type: 'scan' }, { frameId: 0 });
  const host = page.host;
  const idx = await Knowledge.getActive();
  const everything = await Knowledge.getEverything();
  const tdata = await Activity.tab(tabId);
  const requests = tdata.requests || [];
  const findings = [];
  let fid = 0;
  const add = (f) => findings.push({ id: 'f' + (++fid), status: 'open', ...f });

  // --- network: aggregate by host ---
  const byHost = new Map();
  for (const r of requests) {
    const e = byHost.get(r.h) || { host: r.h, total: 0, blocked: 0, cats: new Set(), types: new Set(), trackingLike: 0, tp: r.tp, scripts: new Set() };
    e.total++; if (r.b) e.blocked++;
    if (r.c) e.cats.add(r.c);
    e.types.add(r.t);
    if (r.q || TRACKING_PATH.test(r.p) || r.t === 'ping') e.trackingLike++;
    if (r.t === 'script') e.scripts.add(r.p.split('/').pop());
    byHost.set(r.h, e);
  }
  const blocked = { ad: 0, tracker: 0, threat: 0 };
  for (const r of requests) if (r.b && r.c) blocked[r.c] = (blocked[r.c] || 0) + 1;
  // also include counts recorded before the log window
  blocked.ad = Math.max(blocked.ad, tdata.ad || 0);
  blocked.tracker = Math.max(blocked.tracker, tdata.tracker || 0);
  blocked.threat = Math.max(blocked.threat, tdata.threat || 0);

  const trackerHosts = new Set();
  for (const e of byHost.values()) {
    if (!e.tp) continue;
    const active = idx.lookup(e.host);
    const known = active || everything.lookup(e.host);
    if (active && e.blocked) {
      if (active.cat === 'tracker') trackerHosts.add(baseDomain(e.host));
      if (active.cat === 'threat') add({ type: 'threat', classification: 'Dangerous host (blocked)', confidence: 'high', title: `Blocked requests to ${active.domain}`,
        explanation: `${active.domain} is listed as malicious by ${srcName(active.src)}. ${e.blocked} request(s) were stopped.`, action: 'none', host: e.host, evidence: 'network' });
      continue;
    }
    if (known && !e.blocked) {
      if (known.cat === 'tracker') trackerHosts.add(baseDomain(e.host));
      add({ type: known.cat === 'tracker' ? 'tracker' : known.cat === 'threat' ? 'threat' : 'ad-network',
        classification: known.cat === 'threat' ? 'Known dangerous host — not blocked' : `Known ${known.cat === 'tracker' ? 'tracker' : 'ad server'} — not blocked`,
        confidence: 'high', title: `${e.host} (${e.total} request${e.total > 1 ? 's' : ''})`,
        explanation: `Listed in ${srcName(known.src)}, which is not enabled in your current protection mode${active ? '' : ''}.`,
        action: 'block', rule: `||${known.domain}^$third-party`, host: e.host, evidence: 'network',
        risk: evaluateRisk({ type: 'network', domain: known.domain }, { pageHost: host }) });
      continue;
    }
    if (!known && !matchesHostList(e.host, ESSENTIAL_HOSTS) && e.trackingLike >= 2) {
      add({ type: 'tracker', classification: 'Possible tracker (unlisted)', confidence: e.trackingLike >= 5 ? 'medium' : 'low',
        title: `${e.host} sends tracking-style requests`, explanation: `${e.trackingLike} of ${e.total} requests look like beacons/pixels (tracking paths, user/session IDs in the URL, or ping requests). Not on any list you have.`,
        action: 'block', rule: `||${baseDomain(e.host)}^$third-party`, host: e.host, evidence: 'network',
        risk: evaluateRisk({ type: 'network', domain: baseDomain(e.host) }, { pageHost: host }) });
    }
    const susp = [...e.scripts].filter((s) => SUSPICIOUS_SCRIPT.test(s));
    if (!known && susp.length && !matchesHostList(e.host, ESSENTIAL_HOSTS)) {
      add({ type: 'script', classification: 'Suspicious third-party script', confidence: 'low', title: `${e.host}/${susp[0]}`,
        explanation: 'A third-party script whose name suggests ads, tracking or pop-ups. Not on any list; review before blocking.',
        action: 'block', rule: `||${e.host}^$script,third-party`, host: e.host, evidence: 'network',
        risk: evaluateRisk({ type: 'network', domain: e.host }, { pageHost: host, resourceTypes: ['script'] }) });
    }
  }

  // --- page elements ---
  const analysis = await Smart.analyse({ tabId, host, candidates: page.candidates, mode: 'scan' });
  let unblockedAds = 0;
  for (const d of analysis.decisions) {
    if (d.confidence === 'low' && d.kind === 'ad') continue;
    if (d.existing) continue; // already handled by a rule
    const isAd = d.kind === 'ad' || d.kind === 'fakeDownload';
    if (isAd) unblockedAds++;
    add({ type: d.kind === 'overlay' ? 'overlay' : isAd ? 'ad-element' : 'element', classification: d.kind === 'overlay' ? 'Intrusive overlay' : d.kind === 'fakeDownload' ? 'Fake download button' : 'Suspected ad — not blocked',
      confidence: d.confidence, title: d.description, explanation: d.reasons.join(' · '), reasons: d.reasons, signals: d.signals, score: d.score,
      action: 'hide', rule: d.rule, selector: d.selector, risk: d.risk, evidence: 'element', networkProposal: d.networkProposal, adHost: d.adHost, rejected: d.rejected });
  }
  if (tdata.suspiciousRedirect) {
    add({ type: 'redirect', classification: 'Suspicious redirect chain', confidence: tdata.suspiciousRedirect.level, title: tdata.suspiciousRedirect.domains.join(' → '),
      explanation: tdata.suspiciousRedirect.reason + '. Chains like this are common in malvertising.', action: 'none', evidence: 'navigation' });
  }
  for (const m of page.autoplay || []) {
    add({ type: 'behavior', classification: 'Autoplaying media', confidence: 'medium', title: m, explanation: 'Media started playing without you interacting with the page.', action: 'none', evidence: 'element' });
  }

  const scan = {
    id: 'scan' + Date.now().toString(36), ts: Date.now(), host, url: tdata.url,
    summary: {
      adsDetected: blocked.ad + (page.hiddenCount || 0) + unblockedAds,
      trackersIdentified: trackerHosts.size,
      requestsBlocked: blocked.ad + blocked.tracker + blocked.threat,
      blockedBy: blocked,
      elementsHidden: page.hiddenCount || 0,
      unblockedSuspected: unblockedAds,
      recommendations: findings.filter((f) => f.action !== 'none').length,
      thirdPartyHosts: [...byHost.values()].filter((e) => e.tp).length,
      requestsObserved: requests.length,
      popups: tdata.popups || 0,
    },
    findings,
    note: requests.length === 0 ? 'No network activity was recorded for this tab yet — reload the page and scan again for a complete network picture.' : null,
  };
  const scans = await S.get('scans', []);
  scans.unshift(scan);
  if (scans.length > 30) scans.length = 30;
  await S.set('scans', scans);
  return scan;
}

function srcName(src) {
  const names = { builtin: 'Aegis built-in lists' };
  return names[src] || src;
}

/** Apply an action to a finding: block | hide | site | report | ignore | undo */
export async function findingAction(scanId, findingId, action, payload = {}) {
  const scans = await S.get('scans', []);
  const scan = scans.find((s) => s.id === scanId);
  const f = scan?.findings.find((x) => x.id === findingId);
  if (!f) throw new Error('Finding not found');
  let result = null;
  if (action === 'block' || action === 'hide' || action === 'site') {
    let rule = payload.rule || f.rule;
    if (action === 'site' && f.evidence === 'network') rule = `||${f.host}^$domain=${scan.host}`;
    if (action === 'block' && f.evidence === 'element' && f.networkProposal) rule = f.networkProposal.rule;
    result = await Smart.approveRule({ rule, host: scan.host, reason: `From Website Scanner: ${f.classification}`, confidence: f.confidence, signals: f.signals || [], source: 'scanner', adHosts: f.adHost ? [f.adHost] : [] });
    f.status = 'applied';
    f.ruleIds = result.added.map((r) => r.id);
  } else if (action === 'report') {
    await Smart.addSuggestion({ host: scan.host, kind: f.evidence === 'network' ? 'network' : 'cosmetic', rule: f.rule, selector: f.selector,
      confidence: f.confidence, score: f.score || 0.5, reasons: f.reasons || [f.explanation], signals: f.signals || [], risk: f.risk || { level: 'medium', notes: [] },
      description: f.title, source: 'scanner' });
    f.status = 'reported';
  } else if (action === 'ignore') {
    f.status = 'ignored';
  } else if (action === 'undo') {
    if (f.ruleIds?.length) await Custom.deleteRules(f.ruleIds);
    f.status = 'open';
    f.ruleIds = [];
  }
  await S.set('scans', scans);
  return { finding: f, result };
}
