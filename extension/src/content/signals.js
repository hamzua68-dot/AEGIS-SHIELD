// Aegis Shield — page feature extraction (isolated world, classic script).
// Finds *candidate* ad / overlay elements and describes them structurally:
// sizes, class/id names, referenced hosts, and whether a short ad label like
// "Advertisement" is present. It never reads form values, and never sends
// page text — only booleans/lengths derived from it.
(() => {
  if (globalThis.AegisSignals) return;

  const STRONG_RE = /(advert|adsbygoogle|ads?lot|ad[-_]?unit|ad[-_]?slot|ad[-_]?container|ad[-_]?wrapper|ad[-_]?banner|ad[-_]?box|ad[-_]?zone|ad[-_]?space|ad[-_]?placement|ad[-_]?holder|sponsored|(^|[-_])dfp([-_]|$)|gpt[-_]ad|taboola|outbrain|(^|[-_])mgid|revcontent|doubleclick|googlead|adsense|prebid|ezoic[-_]ad|native[-_]ad|promoted[-_]?(post|content|link|tweet|listing))/i;
  const WEAK_TOKENS = new Set(['ad', 'ads', 'banner', 'promo', 'sponsor', 'commercial', 'billboard', 'leaderboard', 'skyscraper', 'mpu', 'rectangle']);
  const LABELS = new Set(['advertisement', 'advertisements', 'ad', 'ads', 'sponsored', 'sponsored content', 'sponsored links', 'promoted',
    'paid content', 'paid post', 'anzeige', 'werbung', 'publicité', 'publicidad', 'pubblicità', 'reklama', 'advertentie', 'annons',
    'mainos', 'реклама', '广告', '広告', '광고', 'iklan', 'quảng cáo', 'publicidade', 'reklam', 'advertising']);
  const IAB = [[300, 250], [728, 90], [160, 600], [320, 50], [970, 250], [300, 600], [336, 280], [468, 60], [970, 90], [320, 100], [250, 250], [200, 200], [120, 600], [300, 100], [300, 50]];
  const AD_ATTR_SEL = 'ins.adsbygoogle,[data-ad-slot],[data-ad-client],[data-google-query-id],[id^="div-gpt-ad"],[data-ad-unit],[data-adunit],[data-native-ad],[data-ad-placement]';
  const AD_LINK_SEL = 'a[href*="doubleclick.net"],a[href*="googleadservices.com"],a[href*="/aclk?"],a[href*="adclick"],a[href*="clickserve"],a[href*="/pagead/"]';
  const DOWNLOAD_TEXT = /^(free )?(download|download now|start download|direct download|fast download|play|play now|watch now|stream now|install|get it now|continue)$/i;
  const LANDMARK = 'main,nav,header,footer,article,[role="main"],[role="navigation"],[role="banner"],form';

  const MULTI = /\.(co|com|net|org|ac|gov|edu|or|ne)\.[a-z]{2}$/;
  const base = (h) => { const p = h.split('.'); return p.slice(MULTI.test(h) ? -3 : -2).join('.'); };
  const hostOf = (u) => { try { return new URL(u, location.href).hostname; } catch { return ''; } };

  function tokensOf(el) {
    const names = [];
    if (el.id && typeof el.id === 'string') names.push(el.id);
    if (el.classList) for (const c of el.classList) names.push(c);
    const strong = [], weak = [];
    for (const n of names) {
      if (STRONG_RE.test(n)) { strong.push(n); continue; }
      const parts = n.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase().split(/[^a-z0-9]+/);
      if (parts.some((p) => WEAK_TOKENS.has(p))) weak.push(n);
    }
    return { strong, weak };
  }

  function visible(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return null;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0 && !el.querySelector('a')) return null;
    return r;
  }

  function isStable(name) {
    if (!name || name.length > 48) return false;
    if (/\d{4,}/.test(name)) return false;
    if (/^(css|sc|jsx|emotion|styled|tw)-/.test(name)) return false;
    if (/(^|[-_])[a-zA-Z]*\d[a-zA-Z\d]{4,}$/.test(name) && /[a-z]/i.test(name)) return false; // hash-like
    if (/^_?[a-zA-Z0-9]{5,8}$/.test(name) && /\d/.test(name) && /[A-Z]/.test(name)) return false;
    if (/__[a-zA-Z0-9-]{5,}$/.test(name)) return false;
    return true;
  }

  const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s.replace(/[^\w-]/g, '\\$&'));
  function count(sel) { try { return document.querySelectorAll(sel).length; } catch { return 9999; } }

  /** Build a robust selector for el. Returns {selector, matchCount}. */
  function makeSelector(el) {
    const tag = el.tagName.toLowerCase();
    const tries = [];
    if (el.id && isStable(el.id)) tries.push('#' + esc(el.id));
    const stable = [...(el.classList || [])].filter(isStable);
    // prefer ad-looking classes first
    stable.sort((a, b) => (STRONG_RE.test(b) ? 1 : 0) - (STRONG_RE.test(a) ? 1 : 0));
    for (const c of stable.slice(0, 4)) tries.push(tag + '.' + esc(c));
    if (stable.length >= 2) tries.push(tag + '.' + esc(stable[0]) + '.' + esc(stable[1]));
    for (const a of ['data-ad-slot', 'data-ad-unit', 'data-adunit', 'data-ad-placement', 'data-testid', 'aria-label']) {
      const v = el.getAttribute(a);
      if (v && v.length < 60 && isStable(v.replace(/\s+/g, '-'))) tries.push(`${tag}[${a}="${v.replace(/"/g, '\\"')}"]`);
    }
    if (tag === 'iframe') {
      const h = hostOf(el.getAttribute('src') || '');
      if (h) tries.push(`iframe[src*="${h}"]`);
    }
    let best = null;
    for (const t of tries) {
      const n = count(t);
      if (n === 1) return { selector: t, matchCount: 1 };
      if (n > 1 && n <= 6 && (!best || n < best.matchCount)) best = { selector: t, matchCount: n };
    }
    if (best) return best;
    // structural fallback anchored on the nearest stable ancestor
    const path = [];
    let cur = el;
    for (let depth = 0; cur && cur !== document.body && depth < 4; depth++) {
      const p = cur.parentElement;
      if (!p) break;
      const t = cur.tagName.toLowerCase();
      const same = [...p.children].filter((x) => x.tagName === cur.tagName);
      path.unshift(same.length > 1 ? `${t}:nth-of-type(${same.indexOf(cur) + 1})` : t);
      const pid = p.id && isStable(p.id) ? '#' + esc(p.id) : null;
      const pc = [...(p.classList || [])].find(isStable);
      const anchor = pid || (pc ? p.tagName.toLowerCase() + '.' + esc(pc) : null);
      if (anchor) {
        const sel = anchor + ' > ' + path.join(' > ');
        const n = count(sel);
        if (n >= 1 && n <= 3) return { selector: sel, matchCount: n };
      }
      cur = p;
    }
    return tries.length ? { selector: tries[0], matchCount: count(tries[0]) } : null;
  }

  /** Climb to the element that represents the whole ad unit. */
  function container(el) {
    let cur = el;
    const r0 = el.getBoundingClientRect();
    const a0 = Math.max(1, r0.width * r0.height);
    const t0 = (el.textContent || '').length;
    for (let i = 0; i < 6; i++) {
      const p = cur.parentElement;
      if (!p || p === document.body || p === document.documentElement) break;
      if (p.matches(LANDMARK)) break;
      const r = p.getBoundingClientRect();
      if (r.width * r.height > a0 * 1.8 + 20000) break;
      if ((p.textContent || '').length > t0 + 120) break;
      cur = p;
    }
    return cur;
  }

  function hostsIn(el) {
    const out = new Set();
    const add = (u) => { const h = hostOf(u); if (h && base(h) !== base(location.hostname)) out.add(h); };
    if (el.tagName === 'IFRAME') add(el.getAttribute('src') || '');
    if (el.tagName === 'A') add(el.href);
    el.querySelectorAll('iframe[src],img[src],a[href],script[src],source[src]').forEach((n, i) => { if (i < 40) add(n.getAttribute('src') || n.href || ''); });
    return [...out].slice(0, 10);
  }

  function hasLabel(el) {
    if (/^(advertisement|sponsored|ad)$/i.test(el.getAttribute('aria-label') || '')) return el.getAttribute('aria-label');
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n, i = 0;
    while ((n = w.nextNode()) && i++ < 200) {
      const t = n.nodeValue.trim().toLowerCase();
      if (t.length && t.length < 25 && LABELS.has(t.replace(/[:·•|\s]+$/, ''))) return n.nodeValue.trim();
    }
    // ::before content labels are common too
    return null;
  }

  let lastUserAction = 0;
  addEventListener('pointerdown', () => { lastUserAction = Date.now(); }, true);
  addEventListener('keydown', () => { lastUserAction = Date.now(); }, true);

  /** Describe one element as a candidate (no page text leaves this function). */
  function describe(el, kind = 'ad', extra = {}) {
    const r = el.getBoundingClientRect();
    const vw = innerWidth, vh = innerHeight;
    const cs = getComputedStyle(el);
    const tk = tokensOf(el);
    // include tokens from the original hit and its descendants (first few)
    el.querySelectorAll('[id],[class]').forEach((d, i) => { if (i < 30) { const t = tokensOf(d); tk.strong.push(...t.strong); tk.weak.push(...t.weak); } });
    const iframeHosts = [...el.querySelectorAll('iframe[src]'), ...(el.tagName === 'IFRAME' ? [el] : [])].map((f) => hostOf(f.getAttribute('src') || '')).filter((h) => h && base(h) !== base(location.hostname));
    const sel = makeSelector(el);
    const w = Math.round(r.width), h = Math.round(r.height);
    const anc = [];
    let a = el;
    for (let i = 0; a && i < 5; i++, a = a.parentElement) { if (a.id) anc.push('#' + a.id); for (const c of a.classList || []) anc.push('.' + c); }
    return {
      key: sel ? sel.selector : el.tagName + ':' + w + 'x' + h,
      kind, tag: el.tagName.toLowerCase(), id: el.id || '', classes: [...(el.classList || [])].slice(0, 10),
      selector: sel?.selector || null, matchCount: sel?.matchCount ?? 0,
      tokensStrong: [...new Set(tk.strong)].slice(0, 6), tokensWeak: [...new Set(tk.weak)].slice(0, 6),
      adMarkup: el.matches(AD_ATTR_SEL) || !!el.querySelector(AD_ATTR_SEL),
      adClickLink: el.matches(AD_LINK_SEL) || !!el.querySelector(AD_LINK_SEL),
      label: kind === 'ad' ? hasLabel(el) : null,
      hosts: hostsIn(el), iframeHosts: [...new Set(iframeHosts)].slice(0, 5),
      w, h, iab: IAB.some(([iw, ih]) => Math.abs(iw - w) <= 6 && Math.abs(ih - h) <= 6),
      fixed: cs.position === 'fixed' || cs.position === 'sticky',
      coverage: Math.min(1, (Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0))) / (vw * vh)),
      textLen: (el.textContent || '').trim().length,
      inputs: el.querySelectorAll('input:not([type=hidden]),textarea,select').length,
      hasVideo: !!el.querySelector('video') || el.tagName === 'VIDEO',
      landmark: el.matches(LANDMARK) || !!el.closest('main > article p'),
      userOpened: Date.now() - lastUserAction < 1500,
      ancestorTokens: anc.slice(0, 20),
      ...extra,
    };
  }

  function overlayType(el) {
    const t = (el.textContent || '').slice(0, 3000).toLowerCase();
    if (/cookie|consent|gdpr|your privacy|privacy (settings|choices|preferences)/.test(t)) return 'cookie';
    if (el.querySelector('input[type=email]') || /newsletter|subscribe|sign up for|join our (mailing|email)/.test(t)) return 'newsletter';
    if (/(push )?notifications?/.test(t) && /(allow|enable|subscribe|turn on)/.test(t)) return 'push';
    return 'generic';
  }

  function findOverlays() {
    const out = [];
    const seen = new Set();
    const pts = [[0.5, 0.5], [0.5, 0.25], [0.5, 0.8], [0.15, 0.5]];
    for (const [px, py] of pts) {
      const stack = document.elementsFromPoint(innerWidth * px, innerHeight * py);
      if (!stack.length) continue;
      let cur = stack[0], fixed = null;
      for (let i = 0; cur && cur !== document.documentElement && i < 20; i++, cur = cur.parentElement) {
        const cs = getComputedStyle(cur);
        if (cs.position === 'fixed') fixed = cur;
      }
      if (!fixed || seen.has(fixed) || fixed === document.body) continue;
      seen.add(fixed);
      const r = fixed.getBoundingClientRect();
      const cov = (Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * (Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / (innerWidth * innerHeight);
      if (cov < 0.3) continue;
      const cs = getComputedStyle(fixed);
      const transparent = (+cs.opacity < 0.1) || ((cs.backgroundColor === 'rgba(0, 0, 0, 0)' || cs.backgroundColor === 'transparent') && (fixed.textContent || '').trim().length === 0 && !fixed.querySelector('img,video,canvas,svg'));
      const extLink = [...fixed.querySelectorAll('a[href]'), ...(fixed.tagName === 'A' ? [fixed] : [])].some((a) => { const h = hostOf(a.href); return h && base(h) !== base(location.hostname); });
      const clickOverlay = cov > 0.8 && transparent && extLink;
      if (!clickOverlay && fixed.querySelector('video') && cov > 0.9) continue; // fullscreen player
      out.push(describe(fixed, 'overlay', { overlayType: clickOverlay ? 'click' : overlayType(fixed), clickOverlay }));
    }
    return out;
  }

  function findFakeDownloads(root) {
    const out = [];
    root.querySelectorAll('a[href]').forEach((a, i) => {
      if (i > 3000 || out.length > 5) return;
      const t = (a.textContent || '').trim();
      if (!t || t.length > 30 || !DOWNLOAD_TEXT.test(t)) return;
      const h = hostOf(a.href);
      if (!h || base(h) === base(location.hostname)) return;
      if (!visible(a)) return;
      out.push(describe(a, 'fakeDownload', { text: t.toLowerCase() }));
    });
    return out;
  }

  /** Collect ad candidates under root (document or an added subtree). */
  function collect(root, done) {
    const els = new Set();
    const isRoot = (el) => el === document.body || el === document.documentElement;
    const consider = (el) => {
      if (!el || isRoot(el) || done.has(el) || el.closest('[data-aegis-ui]')) return;
      const c = container(el);
      if (isRoot(c) || done.has(c)) return;
      if (!visible(c)) return;
      done.add(el); done.add(c);
      els.add(c);
    };
    const q = (sel) => { try { return root.querySelectorAll(sel); } catch { return []; } };
    q('iframe').forEach((f) => { const r = f.getBoundingClientRect(); if (r.width >= 60 && r.height >= 40) consider(f); });
    q(AD_ATTR_SEL).forEach(consider);
    q(AD_LINK_SEL).forEach(consider);
    let n = 0;
    for (const el of q('[id],[class]')) {
      if (++n > 6000) break;
      const t = tokensOf(el);
      if (t.strong.length || t.weak.length) consider(el);
    }
    // ad labels
    const w = document.createTreeWalker(root === document ? document.body || document.documentElement : root, NodeFilter.SHOW_TEXT);
    let tn, k = 0;
    while ((tn = w.nextNode()) && k++ < 20000) {
      const v = tn.nodeValue;
      if (v.length > 30) continue;
      const t = v.trim().toLowerCase().replace(/[:·•|\s]+$/, '');
      if (t && LABELS.has(t) && tn.parentElement) {
        // the ad is the label's block-level container
        let p = tn.parentElement;
        if (!visible(p)) continue; // already hidden by a filter
        for (let i = 0; p && i < 3 && p.getBoundingClientRect().height < 40 && !isRoot(p.parentElement); i++) p = p.parentElement;
        if (p && !isRoot(p)) consider(p);
      }
    }
    const out = [];
    for (const el of els) { if (out.length >= 30) break; out.push(describe(el, el.tagName === 'A' && DOWNLOAD_TEXT.test((el.textContent || '').trim()) ? 'fakeDownload' : 'ad')); }
    return out;
  }

  globalThis.AegisSignals = { collect, findOverlays, findFakeDownloads, describe, makeSelector, container, visible, tokensOf, base, hostOf, lastAction: () => lastUserAction };
})();
