// Smart Detection scoring + rule-risk evaluation. Pure module.
//
// The content script extracts *structural* features from candidate elements
// (sizes, class/id tokens, referenced hosts, a short ad-label match). No page
// text, form values or personal data are collected. The background combines
// these with domain knowledge from filter lists and locally-learned weights.

import { ESSENTIAL_HOSTS } from './constants.js';
import { baseDomain, matchesHostList } from './domains.js';

export const SIGNALS = {
  knownAdHost:   { w: 0.55, text: (c) => `Loads content from known ad network ${c._adHost}` },
  adClickLink:   { w: 0.50, text: () => 'Contains an ad-click tracking link' },
  adMarkup:      { w: 0.60, text: () => 'Uses standard ad-slot markup (e.g. data-ad-slot, adsbygoogle, div-gpt-ad)' },
  adLabel:       { w: 0.35, text: (c) => `Labelled “${c.label}”` },
  strongToken:   { w: 0.35, text: (c) => `Class/id names typical of ads: ${c.tokensStrong.slice(0, 3).join(', ')}` },
  weakToken:     { w: 0.18, text: (c) => `Class/id names that often indicate ads: ${c.tokensWeak.slice(0, 3).join(', ')}` },
  iabSize:       { w: 0.18, text: (c) => `Standard advertising size (${c.w}×${c.h})` },
  thirdPartyFrame:{ w: 0.12, text: (c) => `Third-party frame from ${c.iframeHosts[0]}` },
  trackerHost:   { w: 0.15, text: (c) => `References tracker ${c._trackerHost}` },
  fakeDownload:  { w: 0.60, text: () => '“Download/Play” button that leads to an ad network' },
  clickOverlay:  { w: 0.55, text: () => 'Invisible full-page layer that hijacks clicks' },
  newsletter:    { w: 0.55, text: () => 'Pop-up overlay asking for an email address' },
  cookieOverlay: { w: 0.50, text: () => 'Cookie-consent overlay' },
  pushPrompt:    { w: 0.50, text: () => 'Push-notification sign-up prompt' },
  genericOverlay:{ w: 0.35, text: () => 'Large overlay covering the page that appeared without you clicking' },
};

export const PENALTIES = {
  landmark:  { w: 0.50, text: 'It is a main page region (navigation, header, main content)' },
  forms:     { w: 0.40, text: 'Contains form fields' },
  longText:  { w: 0.30, text: 'Contains a lot of text (likely real content)' },
  video:     { w: 0.25, text: 'Contains a first-party video player' },
  huge:      { w: 0.20, text: 'Very large in-page element' },
  userOpened:{ w: 0.60, text: 'Appeared right after you clicked (probably something you opened)' },
};

export const DEFAULT_WEIGHTS = Object.fromEntries(Object.keys(SIGNALS).map((k) => [k, 1]));

export function confidenceOf(score) {
  if (score >= 0.75) return 'high';
  if (score >= 0.45) return 'medium';
  return 'low';
}

/**
 * @param {object} c candidate features from content script
 * @param {{lookup:(host)=>({cat,domain}|null), weights?:object, pageHost:string}} ctx
 */
export function scoreCandidate(c, ctx) {
  const weights = ctx.weights || DEFAULT_WEIGHTS;
  const fired = [];
  const fire = (k) => fired.push(k);
  c.tokensStrong = c.tokensStrong || []; c.tokensWeak = c.tokensWeak || [];
  c.iframeHosts = c.iframeHosts || []; c.hosts = c.hosts || [];

  for (const h of c.hosts) {
    const r = ctx.lookup(h);
    if (r && (r.cat === 'ad' || r.cat === 'threat') && !c._adHost) c._adHost = r.domain;
    if (r && r.cat === 'tracker' && !c._trackerHost) c._trackerHost = r.domain;
  }

  if (c.kind === 'fakeDownload') { if (c._adHost) fire('fakeDownload'); }
  else if (c.kind === 'overlay') {
    if (c.clickOverlay) fire('clickOverlay');
    else if (c.overlayType === 'newsletter') fire('newsletter');
    else if (c.overlayType === 'cookie') fire('cookieOverlay');
    else if (c.overlayType === 'push') fire('pushPrompt');
    else fire('genericOverlay');
    if (c._adHost) fire('knownAdHost');
  } else {
    if (c._adHost) fire('knownAdHost');
    if (c.adClickLink) fire('adClickLink');
    if (c.adMarkup) fire('adMarkup');
    if (c.label) fire('adLabel');
    if (c.tokensStrong.length) fire('strongToken');
    else if (c.tokensWeak.length) fire('weakToken');
    // size alone is never enough: only counts alongside another ad signal
    if (c.iab && fired.length) fire('iabSize');
    if (c.iframeHosts.length && !c._adHost && fired.length) fire('thirdPartyFrame');
    if (c._trackerHost && fired.length) fire('trackerHost');
  }

  // Noisy-OR combination: 1 - Π(1 - w_i)
  let p = 1;
  for (const k of fired) p *= 1 - Math.min(0.95, SIGNALS[k].w * (weights[k] ?? 1));
  let score = 1 - p;

  const pen = [];
  if (c.landmark) pen.push('landmark');
  if (c.inputs > 0 && c.kind !== 'overlay') pen.push('forms');
  if (c.textLen > 600) pen.push('longText');
  if (c.hasVideo && !c._adHost) pen.push('video');
  if (c.kind === 'ad' && c.coverage > 0.6) pen.push('huge');
  if (c.userOpened) pen.push('userOpened');
  for (const k of pen) score *= 1 - PENALTIES[k].w;

  score = Math.max(0, Math.min(1, score));
  return {
    score: Math.round(score * 100) / 100,
    confidence: confidenceOf(score),
    signals: fired,
    penalties: pen,
    reasons: [...fired.map((k) => SIGNALS[k].text(c)), ...pen.map((k) => 'Caution: ' + PENALTIES[k].text)],
    adHost: c._adHost || null,
    trackerHost: c._trackerHost || null,
  };
}

/** Evaluate how likely a proposed rule is to break the site. */
export function evaluateRisk(rule, ctx = {}) {
  const notes = [];
  let level = 0; // 0 low, 1 medium, 2 high
  if (rule.type === 'cosmetic') {
    const n = rule.matchCount ?? 1;
    if (n > 40) { level = 2; notes.push(`Matches ${n} elements on this page — probably too broad.`); }
    else if (n > 8) { level = Math.max(level, 1); notes.push(`Matches ${n} elements on this page.`); }
    if (!rule.host) { level = Math.max(level, 1); notes.push('Applies to every website.'); }
    if (ctx.landmark) { level = 2; notes.push('Hides a main region of the page.'); }
    if (ctx.inputs) { level = Math.max(level, 1); notes.push('Hides form fields.'); }
    if (ctx.textLen > 600) { level = Math.max(level, 1); notes.push('Hides a lot of text.'); }
    if (/:nth-|>\s*\w+\s*>/.test(rule.selector || '')) { level = Math.max(level, 1); notes.push('Depends on page structure; may stop working or hide the wrong thing after a site update.'); }
    if (!notes.length) notes.push('Only hides this element; page scripts keep working.');
  } else if (rule.type === 'network') {
    const h = rule.domain;
    if (matchesHostList(h, ESSENTIAL_HOSTS)) { level = 2; notes.push(`${h} hosts essential site resources (CDN, login, payments or video).`); }
    if (ctx.pageHost && baseDomain(h) === baseDomain(ctx.pageHost)) { level = 2; notes.push('Belongs to the website itself — blocking may break it.'); }
    if (ctx.resourceTypes?.includes('script') && level < 2) { level = Math.max(level, 1); notes.push('Blocks scripts; a site that depends on them may misbehave.'); }
    if (!notes.length) notes.push('Third-party host; blocking it does not affect the site’s own files.');
  }
  return { level: ['low', 'medium', 'high'][level], notes };
}

/** Learning: nudge signal weights after approve(+1) / reject(-1). Bounded. */
export function learn(weights, signals, delta) {
  const w = { ...DEFAULT_WEIGHTS, ...weights };
  for (const k of signals) {
    if (!(k in w)) continue;
    w[k] = Math.max(0.5, Math.min(1.5, Math.round((w[k] + delta * 0.05) * 100) / 100));
  }
  return w;
}
