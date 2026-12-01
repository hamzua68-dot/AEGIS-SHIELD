// Scriptlets: small, BUNDLED functions that neutralise ad/anti-adblock code
// inside the page's own JavaScript world. Filter lists can only *name* one of
// these functions and pass string arguments — no list can supply code.
// Also manages the always-on MAIN-world scripts (YouTube, pop-up guard,
// notification-prompt guard) through chrome.scripting.registerContentScripts.

import * as S from './state.js';

/**
 * Injected with chrome.scripting.executeScript({world:'MAIN', func: runScriptlets, args:[entries]}).
 * Must be fully self-contained (it is serialised).
 */
export function runScriptlets(entries) {
  if (window.__aegisSl) return;
  window.__aegisSl = true;
  const toRe = (s) => {
    if (!s) return /^/;
    const m = s.match(/^\/(.+)\/([gimsu]*)$/);
    if (m) { try { return new RegExp(m[1], m[2]); } catch { return /(?!)/; } }
    return new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  };
  const resolveChain = (chain, cb) => {
    // wait for the owner object to exist, then define a trap on the last property
    const parts = chain.split('.');
    let owner = window;
    for (let i = 0; i < parts.length - 1; i++) {
      const p = parts[i];
      if (owner[p] === undefined) {
        let val;
        try {
          const o = owner;
          Object.defineProperty(o, p, { configurable: true, get: () => val, set: (v) => { val = v; if (v && typeof v === 'object') resolveChain(parts.slice(i + 1).join('.'), (ow, last) => cb(ow, last)); } });
        } catch { /* non-configurable */ }
        return;
      }
      owner = owner[p];
      if (!owner || (typeof owner !== 'object' && typeof owner !== 'function')) return;
    }
    cb(owner, parts[parts.length - 1]);
  };
  const abortErr = () => { throw new ReferenceError('Aegis: blocked'); };
  const constants = { 'undefined': undefined, 'false': false, 'true': true, 'null': null, 'noopFunc': function () {}, 'trueFunc': () => true,
    'falseFunc': () => false, 'emptyObj': {}, 'emptyArr': [], '': '', '0': 0, '1': 1, 'emptyStr': '', 'noopPromise': () => Promise.resolve() };

  const impl = {
    'set-constant': (chain, value) => {
      let v;
      if (Object.prototype.hasOwnProperty.call(constants, value)) v = constants[value];
      else if (/^-?\d+$/.test(value) && Math.abs(+value) < 0x7fff) v = +value;
      else return;
      resolveChain(chain, (o, p) => { try { Object.defineProperty(o, p, { configurable: false, get: () => v, set: () => {} }); } catch { /* */ } });
    },
    'abort-on-property-read': (chain) => resolveChain(chain, (o, p) => { try { Object.defineProperty(o, p, { configurable: false, get: abortErr, set: () => {} }); } catch { /* */ } }),
    'abort-on-property-write': (chain) => resolveChain(chain, (o, p) => { try { Object.defineProperty(o, p, { configurable: false, get: () => undefined, set: abortErr }); } catch { /* */ } }),
    'abort-current-script': (chain, needle) => {
      const re = toRe(needle);
      resolveChain(chain, (o, p) => {
        const orig = Object.getOwnPropertyDescriptor(o, p);
        let value = orig && 'value' in orig ? orig.value : undefined;
        const check = () => {
          const s = document.currentScript;
          if (s && (!needle || re.test(s.src || s.textContent || ''))) abortErr();
        };
        try {
          Object.defineProperty(o, p, { configurable: true, get() { check(); return orig?.get ? orig.get.call(this) : value; }, set(v) { check(); if (orig?.set) orig.set.call(this, v); else value = v; } });
        } catch { /* */ }
      });
    },
    'prevent-addEventListener': (type, needle) => {
      const tre = toRe(type), nre = toRe(needle);
      const orig = EventTarget.prototype.addEventListener;
      EventTarget.prototype.addEventListener = function (t, fn, ...rest) {
        try { if ((!type || tre.test(t)) && (!needle || nre.test(String(fn)))) return undefined; } catch { /* */ }
        return orig.call(this, t, fn, ...rest);
      };
    },
    'prevent-setTimeout': (needle, delay) => {
      const nre = toRe(needle);
      const orig = window.setTimeout;
      window.setTimeout = function (fn, ms, ...rest) {
        try {
          if ((!needle || nre.test(String(fn))) && (!delay || String(ms) === String(delay))) return 0;
        } catch { /* */ }
        return orig.call(this, fn, ms, ...rest);
      };
    },
    'prevent-setInterval': (needle, delay) => {
      const nre = toRe(needle);
      const orig = window.setInterval;
      window.setInterval = function (fn, ms, ...rest) {
        try { if ((!needle || nre.test(String(fn))) && (!delay || String(ms) === String(delay))) return 0; } catch { /* */ }
        return orig.call(this, fn, ms, ...rest);
      };
    },
    'prevent-window-open': (needle) => {
      const nre = toRe(needle);
      const orig = window.open;
      window.open = function (url, ...rest) {
        if (!needle || nre.test(String(url))) { window.postMessage({ __aegis: 'popup-blocked' }, '*'); return null; }
        return orig.call(this, url, ...rest);
      };
    },
    'json-prune': (paths) => {
      const list = String(paths || '').split(/\s+/).filter(Boolean);
      if (!list.length) return;
      const prune = (obj) => {
        for (const path of list) {
          const parts = path.split('.');
          let o = obj;
          for (let i = 0; i < parts.length - 1 && o; i++) o = o[parts[i]];
          if (o && typeof o === 'object') delete o[parts[parts.length - 1]];
        }
        return obj;
      };
      const parse = JSON.parse;
      JSON.parse = function (...args) { const r = parse.apply(this, args); try { return r && typeof r === 'object' ? prune(r) : r; } catch { return r; } };
    },
    'remove-attr': (attrs, selector) => {
      const names = String(attrs || '').split('|').filter(Boolean);
      const sel = selector || names.map((a) => `[${a}]`).join(',');
      const run = () => { try { document.querySelectorAll(sel).forEach((el) => names.forEach((a) => el.removeAttribute(a))); } catch { /* */ } };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true }); else run();
      new MutationObserver(run).observe(document.documentElement, { childList: true, subtree: true });
    },
  };

  for (const [name, args] of entries) {
    try { impl[name] && impl[name](...args); } catch { /* never break the page */ }
  }
}

// ---------- always-on MAIN-world scripts ----------

const MAIN_SCRIPTS = [
  { id: 'aegis-youtube', feature: 'youtube', js: ['src/content/main/youtube.js'],
    matches: ['*://*.youtube.com/*', '*://youtube.com/*', '*://*.youtube-nocookie.com/*'], allFrames: true },
  { id: 'aegis-popup-guard', feature: 'popupGuard', js: ['src/content/main/popup-guard.js'], matches: ['<all_urls>'], allFrames: true },
  { id: 'aegis-notifications', feature: 'notificationPrompts', js: ['src/content/main/notifications.js'], matches: ['<all_urls>'], allFrames: false },
  { id: 'aegis-autoplay', feature: 'stopAutoplay', js: ['src/content/main/autoplay.js'], matches: ['<all_urls>'], allFrames: true },
];

let regQueue = Promise.resolve();
export function syncMainWorldScripts() {
  regQueue = regQueue.then(doSync).catch((e) => console.warn('[aegis] script registration', e));
  return regQueue;
}

async function doSync() {
  const settings = await S.getSettings();
  const features = S.featuresFor(settings);
  const active = S.isActive(settings);
  const sites = await S.getSites();
  const exclude = [];
  for (const [h, e] of Object.entries(sites)) {
    if (e.disabled && (!e.until || e.until > Date.now())) exclude.push(`*://${h}/*`, `*://*.${h}/*`);
  }
  const want = MAIN_SCRIPTS.filter((s) => active && features[s.feature]).map((s) => ({
    id: s.id, js: s.js, matches: s.matches, excludeMatches: exclude, allFrames: s.allFrames, runAt: 'document_start', world: 'MAIN', persistAcrossSessions: true,
    ...(s.matches.includes('<all_urls>') ? { matchOriginAsFallback: true } : {}),
  }));
  const existing = await chrome.scripting.getRegisteredContentScripts();
  const ids = existing.map((s) => s.id).filter((id) => id.startsWith('aegis-'));
  if (ids.length) await chrome.scripting.unregisterContentScripts({ ids });
  if (want.length) await chrome.scripting.registerContentScripts(want);
}
