// Security protection: warning page for blocked dangerous sites, pop-up /
// pop-under closing, and malicious redirect-chain detection.

import { baseDomain, hostOf } from '../shared/domains.js';
import * as Knowledge from './knowledge.js';
import * as Activity from './activity.js';
import * as Network from './network.js';
import * as S from './state.js';

const BLOCK_PAGE = chrome.runtime.getURL('ui/blocked.html');

/** Main-frame navigation failed with ERR_BLOCKED_BY_CLIENT: show our warning page instead. */
export async function onMainFrameBlocked(details) {
  if (details.frameId !== 0 || details.error !== 'net::ERR_BLOCKED_BY_CLIENT') return;
  const host = hostOf(details.url);
  const idx = await Knowledge.getActive();
  const hit = idx.lookup(host);
  if (!hit) return; // blocked by another extension, not us
  const q = new URLSearchParams({ u: details.url, c: hit.cat, d: hit.domain, s: hit.src });
  await S.log('threat', `Blocked ${hit.cat === 'threat' ? 'dangerous site' : 'navigation to'} ${hit.domain}`, { source: hit.src });
  try { await chrome.tabs.update(details.tabId, { url: `${BLOCK_PAGE}?${q}` }); } catch { /* tab gone */ }
}

export async function proceed(url) {
  const host = hostOf(url);
  if (!host) throw new Error('Bad URL');
  await Network.allowThreatOnce(host);
  await S.log('threat', `You chose to open ${host} despite the warning (allowed until the browser restarts)`);
}

// ---------- pop-ups ----------
const pendingPopups = new Map(); // tabId -> {sourceTabId, ts}

export async function onCreatedNavigationTarget(d) {
  const settings = await S.getSettings();
  if (!S.isActive(settings) || !S.featuresFor(settings).popupGuard) return;
  const src = await Activity.tab(d.sourceTabId);
  const site = S.siteEntry(await S.getSites(), src.host);
  if (site?.disabled) return;
  if (await checkPopup(d.tabId, d.url, d.sourceTabId)) return;
  pendingPopups.set(d.tabId, { sourceTabId: d.sourceTabId, ts: Date.now() });
  setTimeout(() => pendingPopups.delete(d.tabId), 8000);
}

export async function onPopupCommitted(d) {
  if (d.frameId !== 0) return;
  const p = pendingPopups.get(d.tabId);
  if (!p) return;
  await checkPopup(d.tabId, d.url, p.sourceTabId);
}

async function checkPopup(tabId, url, sourceTabId) {
  const host = hostOf(url);
  if (!host || url.startsWith('about:')) return false;
  const idx = await Knowledge.getActive();
  const hit = idx.lookup(host);
  const isPopupDomain = await Knowledge.isPopupDomain(host);
  if ((hit && (hit.cat === 'ad' || hit.cat === 'threat')) || isPopupDomain) {
    pendingPopups.delete(tabId);
    try { await chrome.tabs.remove(tabId); } catch { return false; }
    await Activity.recordPopup(sourceTabId);
    await S.log('popup', `Closed a pop-up to ${host}`);
    return true;
  }
  return false;
}

// ---------- redirect chains ----------
export async function onCommitted(d) {
  if (d.frameId !== 0) return;
  const t = await Activity.tab(d.tabId);
  const q = d.transitionQualifiers || [];
  const isRedirect = q.includes('client_redirect') || q.includes('server_redirect');
  const host = hostOf(d.url);
  if (!host) return;
  const now = Date.now();
  if (!isRedirect || !t.redirectChain.length || now - t.redirectChain[t.redirectChain.length - 1].ts > 15000) {
    t.redirectChain = [{ host, ts: now }];
  } else {
    t.redirectChain.push({ host, ts: now, kind: q.includes('server_redirect') ? 'server' : 'client' });
    if (t.redirectChain.length > 12) t.redirectChain.shift();
  }
  t.suspiciousRedirect = analyseChain(t.redirectChain);
  if (t.suspiciousRedirect && !t.redirectLogged) {
    t.redirectLogged = true;
    await S.log('redirect', `Suspicious redirect chain: ${t.redirectChain.map((x) => x.host).join(' → ')}`);
  }
}

export function analyseChain(chain) {
  const domains = [...new Set(chain.map((c) => baseDomain(c.host)))];
  if (domains.length >= 4) return { level: 'medium', domains, reason: `Bounced through ${domains.length} different sites automatically` };
  if (domains.length >= 3 && chain.some((c) => c.kind === 'client')) return { level: 'low', domains, reason: 'Automatic script redirects across several sites' };
  return null;
}
