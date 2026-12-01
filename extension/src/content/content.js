// Aegis Shield — content script (isolated world).
// Responsibilities: report class/id tokens for generic cosmetic filters,
// count elements actually hidden, run Smart Detection on the live page,
// YouTube ad fallback, and answer scanner requests. Designed to be cheap:
// targeted MutationObserver batches, idle-time work, hard caps everywhere.
(() => {
  if (window.__aegisContent) return;
  window.__aegisContent = true;
  const S = globalThis.AegisSignals;
  const TOP = window === window.top;
  const send = (m) => chrome.runtime.sendMessage(m).catch(() => null);
  const idle = (fn, timeout = 1500) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout }) : setTimeout(fn, 200));

  let init = null;
  const applied = new Set();
  const counted = new WeakSet();
  const done = new WeakSet();
  const sentOverlays = new WeakSet();
  const seenTokens = new Set();
  let pendingTokens = new Set();
  let addedRoots = [];
  let smartRuns = 0;

  // ---------- messages (scanner/picker work even if protection is off here) ----------
  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg.type === 'ping') { reply({ ok: true, active: !!init?.active }); return; }
    if (msg.type === 'scan' && TOP) {
      const doneScan = new Set();
      const candidates = [...S.collect(document, doneScan), ...S.findOverlays(), ...S.findFakeDownloads(document)];
      reply({ host: location.hostname, candidates, hiddenCount: countAllHidden(), autoplay: autoplaying() });
      return;
    }
  });

  window.addEventListener('message', (e) => {
    if (e.source === window && e.data && e.data.__aegis === 'popup-blocked') send({ type: 'cs:popup-blocked', url: location.href });
  });

  // ---------- token survey for generic cosmetic filters ----------
  function survey(root) {
    const add = (el) => {
      if (el.id && typeof el.id === 'string') addTok('#' + el.id);
      if (el.classList) for (const c of el.classList) addTok('.' + c);
    };
    if (root.nodeType === 1) add(root);
    const list = root.querySelectorAll ? root.querySelectorAll('[id],[class]') : [];
    for (let i = 0; i < list.length && i < 20000; i++) add(list[i]);
    if (pendingTokens.size) flushTokensSoon();
  }
  function addTok(t) { if (!seenTokens.has(t)) { seenTokens.add(t); pendingTokens.add(t); } }

  let tokTimer = null;
  function flushTokensSoon() {
    if (tokTimer) return;
    tokTimer = setTimeout(async () => {
      tokTimer = null;
      const tokens = [...pendingTokens];
      pendingTokens = new Set();
      if (!tokens.length) return;
      const r = await send({ type: 'cs:tokens', url: location.href, tokens });
      if (r?.selectors?.length) { r.selectors.forEach((s) => applied.add(s)); countSoon(); }
    }, 120);
  }

  // ---------- counting hidden elements (top frame) ----------
  const validSel = new Map();
  function matches(sel) {
    if (validSel.get(sel) === false) return [];
    try { const r = document.querySelectorAll(sel); validSel.set(sel, true); return r; } catch { validSel.set(sel, false); return []; }
  }
  function countAllHidden() {
    let n = 0;
    for (const sel of applied) for (const el of matches(sel)) { n++; if (n > 5000) return n; }
    return n;
  }
  let countTimer = null;
  function countSoon() {
    if (!TOP || countTimer) return;
    countTimer = setTimeout(() => idle(() => {
      countTimer = null;
      let delta = 0;
      // chunked joined query, falls back to per-selector on invalid chunk
      const sels = [...applied];
      for (let i = 0; i < sels.length; i += 40) {
        const chunk = sels.slice(i, i + 40).filter((s) => validSel.get(s) !== false);
        let els;
        try { els = document.querySelectorAll(chunk.join(',')); } catch { els = chunk.flatMap((s) => [...matches(s)]); }
        for (const el of els) if (!counted.has(el)) { counted.add(el); delta++; }
      }
      if (delta) send({ type: 'cs:hidden', n: delta });
    }), 800);
  }

  // ---------- Smart Detection ----------
  async function smartPass(roots) {
    if (!init.smart || !TOP || smartRuns > 25) return;
    smartRuns++;
    let cands = [];
    for (const r of roots) { if (r === document || r.isConnected) cands.push(...S.collect(r, done)); if (cands.length > 30) break; }
    for (const o of S.findOverlays()) {
      const el = document.querySelector(o.selector || ':not(*)');
      if (el && sentOverlays.has(el)) continue;
      if (el) sentOverlays.add(el);
      cands.push(o);
    }
    if (roots.includes(document)) cands.push(...S.findFakeDownloads(document));
    if (!cands.length) return;
    const r = await send({ type: 'cs:candidates', url: location.href, candidates: cands.slice(0, 40) });
    if (r?.hide?.length) setTimeout(unlockScroll, 300);
  }

  function unlockScroll() {
    const h = document.documentElement, b = document.body;
    if (!b) return;
    const locked = [h, b].some((e) => getComputedStyle(e).overflowY === 'hidden');
    if (!locked) return;
    // only unlock if nothing visible is still covering the page
    if (S.findOverlays().length) return;
    const st = document.createElement('style');
    st.setAttribute('data-aegis-ui', '');
    st.textContent = 'html,body{overflow:auto!important}';
    (document.head || h).appendChild(st);
  }

  // ---------- YouTube fallback (when network/JSON filtering misses an ad) ----------
  function youtubeHelper() {
    let wasMuted = null;
    setInterval(() => {
      const player = document.querySelector('.html5-video-player');
      if (!player) return;
      const video = player.querySelector('video');
      if (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting')) {
        const skip = player.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button-container button');
        if (skip) skip.click();
        if (video) {
          if (wasMuted === null) wasMuted = video.muted;
          video.muted = true;
          if (isFinite(video.duration) && video.duration > 0 && video.currentTime < video.duration - 0.3) video.currentTime = video.duration - 0.1;
        }
      } else if (wasMuted !== null && video) {
        video.muted = wasMuted;
        wasMuted = null;
      }
    }, 300);
  }

  function autoplaying() {
    return [...document.querySelectorAll('video,audio')].filter((m) => !m.paused && !m.muted && S.lastAction() === 0).map((m) => `${m.tagName.toLowerCase()} ${m.currentSrc ? S.hostOf(m.currentSrc) : ''}`.trim()).slice(0, 5);
  }

  // ---------- boot ----------
  (async () => {
    init = await send({ type: 'cs:init', url: location.href, top: TOP });
    if (!init || !init.active) return;
    if (init.cosmetic) init.selectors?.forEach((s) => applied.add(s));

    if (init.features.youtube && /(^|\.)youtube\.com$/.test(location.hostname) && TOP) youtubeHelper();
    if (!init.cosmetic) return;

    const start = () => {
      survey(document);
      countSoon();
      setTimeout(() => idle(() => smartPass([document])), 1200);
      const mo = new MutationObserver((muts) => {
        for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) { survey(n); if (addedRoots.length < 200) addedRoots.push(n); }
        if (addedRoots.length) scheduleSmart();
        countSoon();
      });
      mo.observe(document.documentElement, { childList: true, subtree: true });
      // attribute changes that add classes (common for lazy ad slots)
      const amo = new MutationObserver((muts) => {
        for (const m of muts) {
          const el = m.target;
          if (el.nodeType !== 1) continue;
          if (el.id && typeof el.id === 'string') addTok('#' + el.id);
          if (el.classList) for (const c of el.classList) addTok('.' + c);
        }
        if (pendingTokens.size) flushTokensSoon();
      });
      amo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'id'], subtree: true });
    };
    let smartTimer = null;
    function scheduleSmart() {
      if (smartTimer) return;
      smartTimer = setTimeout(() => idle(() => {
        smartTimer = null;
        const roots = addedRoots.filter((r) => r.isConnected);
        addedRoots = [];
        if (roots.length) smartPass(roots);
      }), 2500);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
  })();
})();
