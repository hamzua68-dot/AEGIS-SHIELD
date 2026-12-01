// Filter-list parser: Adblock Plus / uBlock Origin / AdGuard syntax + hosts files.
// Pure module (no chrome.* APIs) so it can be unit-tested in Node.
//
// Output ("compiled list") is plain JSON that the background stores and later
// converts into declarativeNetRequest rules (see dnr-builder.js) and CSS.
// The parser is deliberately conservative: any filter using an option we
// cannot honour exactly is SKIPPED (counted as unsupported) rather than
// converted into a broader rule that could break websites.

const TYPE_MAP = {
  script: ['script'], image: ['image'], stylesheet: ['stylesheet'], css: ['stylesheet'],
  object: ['object'], 'object-subrequest': ['object'], xmlhttprequest: ['xmlhttprequest'], xhr: ['xmlhttprequest'],
  subdocument: ['sub_frame'], frame: ['sub_frame'], ping: ['ping'], beacon: ['ping'], websocket: ['websocket'],
  media: ['media'], font: ['font'], other: ['other'], webrtc: null, // webrtc cannot be filtered by DNR
};
export const ALL_SUBRESOURCE_TYPES = ['sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest',
  'ping', 'csp_report', 'media', 'websocket', 'webtransport', 'webbundle', 'other'];
export const ALL_TYPES = ['main_frame', ...ALL_SUBRESOURCE_TYPES];

// Options that only change behaviour in ways we can't replicate -> skip filter.
const UNSUPPORTED_OPTS = new Set(['csp', 'redirect', 'redirect-rule', 'rewrite', 'removeparam', 'queryprune', 'header',
  'permissions', 'replace', 'cookie', 'stealth', 'network', 'app', 'jsonprune', 'hls', 'uritransform', 'urlskip',
  'empty', 'mp4', 'to', 'strict1p', 'strict3p', 'ipaddress', 'badfilter', 'inline-script', 'inline-font', 'genericblock',
  'content', 'extension', 'urlblock', 'jsinject', 'referrerpolicy', 'xmlprune', 'reason', 'sitekey', 'rewrite']);

const SCRIPTLET_ALIASES = {
  'set': 'set-constant', 'set-constant': 'set-constant',
  'aopr': 'abort-on-property-read', 'abort-on-property-read': 'abort-on-property-read',
  'aopw': 'abort-on-property-write', 'abort-on-property-write': 'abort-on-property-write',
  'acs': 'abort-current-script', 'acis': 'abort-current-script', 'abort-current-script': 'abort-current-script',
  'abort-current-inline-script': 'abort-current-script',
  'aeld': 'prevent-addEventListener', 'addEventListener-defuser': 'prevent-addEventListener',
  'prevent-addEventListener': 'prevent-addEventListener',
  'nostif': 'prevent-setTimeout', 'no-setTimeout-if': 'prevent-setTimeout', 'prevent-setTimeout': 'prevent-setTimeout',
  'nosiif': 'prevent-setInterval', 'no-setInterval-if': 'prevent-setInterval', 'prevent-setInterval': 'prevent-setInterval',
  'nowoif': 'prevent-window-open', 'no-window-open-if': 'prevent-window-open', 'window.open-defuser': 'prevent-window-open',
  'prevent-window-open': 'prevent-window-open',
  'json-prune': 'json-prune',
  'ra': 'remove-attr', 'remove-attr': 'remove-attr',
};
export const SUPPORTED_SCRIPTLETS = [...new Set(Object.values(SCRIPTLET_ALIASES))];

const PROCEDURAL_RE = /:(?:-abp-[a-z-]+|has-text|xpath|matches-css(?:-before|-after)?|upward|remove|remove-attr|remove-class|style|watch-attr|min-text-length|others|matches-attr|matches-path|matches-prop|matches-media|if|if-not|contains|nth-ancestor|spath)\(/;
const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9][a-z0-9-]{0,61}$/;
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const HOSTS_SKIP = new Set(['localhost', 'localhost.localdomain', 'local', 'broadcasthost', '0.0.0.0', '127.0.0.1', 'ip6-localhost', 'ip6-loopback']);

export function isValidDomain(d) {
  return typeof d === 'string' && d.length <= 253 && (DOMAIN_RE.test(d) || IPV4_RE.test(d));
}

/** Validate a CSS selector string for safety (not syntax — that needs a DOM). */
export function isSafeSelector(sel) {
  if (!sel || sel.length > 1500) return false;
  if (/[{}]/.test(sel) || sel.includes('/*') || sel.startsWith('^') || sel.startsWith('+js')) return false;
  if (/@import|url\(|expression\(|javascript:/i.test(sel)) return false;
  return !PROCEDURAL_RE.test(sel);
}

function parseDomainList(str, sep) {
  const include = [], exclude = [];
  let unsupported = false;
  for (let raw of str.split(sep)) {
    raw = raw.trim().toLowerCase();
    if (!raw) continue;
    const neg = raw.startsWith('~');
    const d = neg ? raw.slice(1) : raw;
    if (d.startsWith('/')) { unsupported = true; continue; } // regex domains
    const ok = isValidDomain(d) || /^[a-z0-9.-]+\.\*$/.test(d); // entities like google.*
    if (!ok) { unsupported = true; continue; }
    (neg ? exclude : include).push(d);
  }
  return { include, exclude, unsupported };
}

function splitScriptletArgs(s) {
  const out = [];
  let cur = '', quote = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && i + 1 < s.length) { cur += s[i + 1]; i++; continue; }
    if (quote) { if (c === quote) quote = null; else cur += c; continue; }
    if ((c === '"' || c === "'") && cur.trim() === '') { quote = c; cur = ''; continue; }
    if (c === ',') { out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim() !== '' || out.length) out.push(cur.trim());
  return out;
}

export function emptyCompiled() {
  return {
    meta: { title: '', expiresHours: 0, version: '' },
    net: { domainsAny: [], domains3p: [], domainsAll: [], allowDomains: [], popupDomains: [], rules: [] },
    cos: { generic: [], specific: [], exceptions: [], genericHideHosts: [] },
    sl: [],
    stats: { lines: 0, comments: 0, network: 0, cosmetic: 0, scriptlets: 0, unsupported: 0, invalid: 0 },
  };
}

/**
 * Parse one network filter. Returns {kind, ...} or {kind:'unsupported'|'invalid'}.
 * kind: 'domain' | 'rule' | 'cosmeticException' | 'popupDomain'
 */
export function parseNetworkFilter(line, { threat = false } = {}) {
  let allow = false;
  let s = line;
  if (s.startsWith('@@')) { allow = true; s = s.slice(2); }

  // Split pattern / options.
  let pattern = s, optStr = '';
  if (s.startsWith('/') && /\/\$[^/]*$/.test(s)) {
    const i = s.lastIndexOf('/$');
    pattern = s.slice(0, i + 1); optStr = s.slice(i + 2);
  } else if (!(s.startsWith('/') && s.endsWith('/'))) {
    const i = s.lastIndexOf('$');
    if (i >= 0) {
      const tail = s.slice(i + 1);
      if (/^~?[a-z0-9_-]+(=[^,]*)?(,~?[a-z0-9_-]+(=[^,]*)?)*$/i.test(tail)) { pattern = s.slice(0, i); optStr = tail; }
    }
  }

  const cond = {};
  const types = new Set();
  const notTypes = new Set();
  let important = false, docLevel = false, popup = false, thirdParty = null, cosmeticExc = null;
  let hasAll = false;

  if (optStr) {
    for (let opt of optStr.split(',')) {
      opt = opt.trim();
      if (!opt) continue;
      const eq = opt.indexOf('=');
      let name = (eq >= 0 ? opt.slice(0, eq) : opt).toLowerCase();
      const value = eq >= 0 ? opt.slice(eq + 1) : '';
      let neg = false;
      if (name.startsWith('~')) { neg = true; name = name.slice(1); }
      if (name.startsWith('_')) continue; // uBO noop option
      if (TYPE_MAP[name] !== undefined) {
        if (TYPE_MAP[name] === null) { if (!neg) return { kind: 'unsupported' }; continue; }
        for (const t of TYPE_MAP[name]) (neg ? notTypes : types).add(t);
        continue;
      }
      switch (name) {
        case 'third-party': case '3p': thirdParty = !neg; break;
        case 'first-party': case '1p': thirdParty = neg; break;
        case 'domain': case 'from': {
          const dl = parseDomainList(value, '|');
          const inc = dl.include.filter((d) => !d.endsWith('.*'));
          const exc = dl.exclude.filter((d) => !d.endsWith('.*'));
          if (dl.include.length && !inc.length) return { kind: 'unsupported' }; // only entities/regex
          if (inc.length) cond.initiatorDomains = inc;
          if (exc.length) cond.excludedInitiatorDomains = exc;
          break;
        }
        case 'denyallow': {
          const dl = parseDomainList(value, '|');
          if (dl.unsupported || !dl.include.length) return { kind: 'unsupported' };
          cond.excludedRequestDomains = dl.include;
          break;
        }
        case 'method': {
          const ms = value.toLowerCase().split('|').filter(Boolean);
          const inc = ms.filter((m) => !m.startsWith('~'));
          const exc = ms.filter((m) => m.startsWith('~')).map((m) => m.slice(1));
          if (inc.length) cond.requestMethods = inc;
          if (exc.length) cond.excludedRequestMethods = exc;
          break;
        }
        case 'match-case': cond.isUrlFilterCaseSensitive = true; break;
        case 'important': important = true; break;
        case 'all': hasAll = true; break;
        case 'document': case 'doc': docLevel = true; break;
        case 'popup': popup = true; break;
        case 'popunder': popup = true; break;
        case 'generichide': case 'ghide': cosmeticExc = 'generic'; break;
        case 'elemhide': case 'ehide': cosmeticExc = 'all'; break;
        case 'specifichide': case 'shide': cosmeticExc = 'specific'; break;
        default:
          return { kind: 'unsupported' };
      }
      if (UNSUPPORTED_OPTS.has(name)) return { kind: 'unsupported' };
    }
  }

  // Cosmetic exceptions expressed as network filters (@@||site^$generichide)
  if (cosmeticExc) {
    if (!allow) return { kind: 'unsupported' };
    const m = pattern.match(/^\|\|([a-z0-9.-]+)\^?$/i);
    if (!m) return { kind: 'unsupported' };
    return { kind: 'cosmeticException', host: m[1].toLowerCase(), scope: cosmeticExc };
  }

  // Popup filters: only honour pure-domain ones (used by popup guard, never as main_frame block).
  if (popup && !docLevel && !hasAll && types.size === 0) {
    const m = pattern.match(/^\|\|([a-z0-9.-]+)\^?$/i);
    if (!allow && m && isValidDomain(m[1].toLowerCase())) return { kind: 'popupDomain', domain: m[1].toLowerCase() };
    return { kind: 'unsupported' };
  }
  if (popup) { /* popup combined with other types: drop popup part */ }

  // Resource types
  let resourceTypes = null;
  if (hasAll || threat) resourceTypes = ALL_TYPES.slice();
  if (types.size) resourceTypes = [...new Set([...(resourceTypes || []), ...types])];
  if (docLevel) {
    if (allow) resourceTypes = ['main_frame', 'sub_frame'];
    else resourceTypes = [...new Set([...(resourceTypes || []), 'main_frame'])];
  }
  if (notTypes.size) {
    if (resourceTypes) resourceTypes = resourceTypes.filter((t) => !notTypes.has(t));
    else cond.excludedResourceTypes = [...notTypes];
    if (resourceTypes && !resourceTypes.length) return { kind: 'invalid' };
  }
  if (resourceTypes) cond.resourceTypes = resourceTypes;
  if (thirdParty === true) cond.domainType = 'thirdParty';
  else if (thirdParty === false) cond.domainType = 'firstParty';

  // Pattern
  const pureDomain = pattern.match(/^\|\|([a-z0-9.-]+)\^\|?$/i) || pattern.match(/^\|\|([a-z0-9.-]+)$/i);
  const onlyTp = Object.keys(cond).every((k) => k === 'domainType') && cond.domainType !== 'firstParty';
  if (pureDomain && isValidDomain(pureDomain[1].toLowerCase()) && !important) {
    const d = pureDomain[1].toLowerCase();
    if (onlyTp && !docLevel && !hasAll && !threat) {
      if (allow) return cond.domainType ? { kind: 'rule', allow, important, docLevel, cond: { requestDomains: [d], domainType: 'thirdParty' } } : { kind: 'allowDomain', domain: d };
      return { kind: 'domain', domain: d, thirdParty: cond.domainType === 'thirdParty' };
    }
    if (!allow && (hasAll || docLevel || threat) && Object.keys(cond).every((k) => k === 'resourceTypes')) {
      return { kind: 'domainAll', domain: d };
    }
    // fall through to a full rule using requestDomains (more efficient than urlFilter)
    const c = { ...cond, requestDomains: [d] };
    return { kind: 'rule', allow, important, docLevel, cond: c };
  }

  if (pattern.length > 1 && pattern.startsWith('/') && pattern.endsWith('/')) {
    const re = pattern.slice(1, -1);
    if (!re || re.length > 300) return { kind: 'unsupported' };
    // Reject JS-only syntax RE2 lacks; final check uses isRegexSupported() at runtime.
    if (/\(\?[=!<]|\\[1-9]/.test(re)) return { kind: 'unsupported' };
    return { kind: 'rule', allow, important, docLevel, cond: { ...cond, regexFilter: re }, regex: true };
  }

  let uf = pattern;
  if (uf === '*' || uf === '') uf = '';
  if (uf.startsWith('||*')) uf = uf.slice(2);
  // eslint-disable-next-line no-control-regex
  if (/[^\x20-\x7e]/.test(uf)) return { kind: 'unsupported' }; // would need punycode
  if (uf.indexOf('||', 1) > 0) return { kind: 'invalid' };
  if (uf.includes('|') && !/^(\|\|?)?[^|]*\|?$/.test(uf)) return { kind: 'invalid' };
  if (uf) {
    if (!uf.startsWith('||')) uf = uf.toLowerCase() === uf ? uf : uf; // keep case; DNR is case-insensitive by default
    cond.urlFilter = uf;
  } else {
    // Match-all pattern: only acceptable when strongly constrained.
    if (!cond.initiatorDomains && !cond.requestDomains) return { kind: 'unsupported' };
  }
  if (uf && uf.replace(/[|^*]/g, '').length < 3 && !cond.initiatorDomains) return { kind: 'unsupported' }; // too broad
  return { kind: 'rule', allow, important, docLevel, cond };
}

/** Parse a whole list. opts.category: 'ad'|'tracker'|'threat'|'annoyance'|'custom' */
export function parseFilterList(text, opts = {}) {
  const threat = opts.category === 'threat';
  const out = emptyCompiled();
  const st = out.stats;
  const seenDomains = new Set();
  const lines = text.split(/\r?\n/);
  const genericSet = new Set();

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line) continue;
    st.lines++;
    if (line.startsWith('!') || line.startsWith('[')) {
      st.comments++;
      const m = line.match(/^!\s*(Title|Expires|Version|Last modified)\s*:\s*(.+)$/i);
      if (m) {
        const k = m[1].toLowerCase();
        if (k === 'title') out.meta.title = m[2].trim();
        else if (k === 'version' || k === 'last modified') out.meta.version = m[2].trim();
        else if (k === 'expires') out.meta.expiresHours = parseExpires(m[2]);
      }
      continue;
    }
    // hosts-file style / comments
    if (/^#(?![#@?$%])/.test(line) || line.startsWith('# ')) {
      st.comments++;
      const m = line.match(/^#\s*(Title|Expires)\s*:\s*(.+)$/i);
      if (m) { if (m[1].toLowerCase() === 'title') out.meta.title = m[2].trim(); else out.meta.expiresHours = parseExpires(m[2]); }
      continue;
    }
    const hm = line.match(/^(?:0\.0\.0\.0|127\.0\.0\.1|::1?)\s+([^\s#]+)/);
    if (hm || /^[a-z0-9][a-z0-9.-]*\.[a-z0-9-]+$/i.test(line)) {
      const d = (hm ? hm[1] : line).toLowerCase();
      if (HOSTS_SKIP.has(d) || !isValidDomain(d)) { st.invalid++; continue; }
      if (seenDomains.has(d)) continue;
      seenDomains.add(d);
      (threat ? out.net.domainsAll : out.net.domainsAny).push(d);
      st.network++;
      continue;
    }

    // Cosmetic / scriptlet filters
    const cm = line.match(/^([^#\s]*?)(#@?[?$%]?#)(.*)$/);
    if (cm && !line.startsWith('||') && !line.startsWith('|') ) {
      handleCosmetic(out, cm[1], cm[2], cm[3], genericSet);
      continue;
    }
    if (cm && cm[2] && /^#@?[?$%]?#$/.test(cm[2]) && !cm[1].includes('/')) {
      handleCosmetic(out, cm[1], cm[2], cm[3], genericSet);
      continue;
    }
    if (line.includes('$$') || line.includes('#$?#')) { st.unsupported++; continue; }

    const r = parseNetworkFilter(line, { threat });
    switch (r.kind) {
      case 'domain':
        if (seenDomains.has(r.domain + (r.thirdParty ? '|3p' : ''))) break;
        seenDomains.add(r.domain + (r.thirdParty ? '|3p' : ''));
        (r.thirdParty ? out.net.domains3p : out.net.domainsAny).push(r.domain);
        st.network++; break;
      case 'domainAll':
        if (!seenDomains.has(r.domain + '|all')) { seenDomains.add(r.domain + '|all'); out.net.domainsAll.push(r.domain); }
        st.network++; break;
      case 'allowDomain': out.net.allowDomains.push(r.domain); st.network++; break;
      case 'popupDomain': out.net.popupDomains.push(r.domain); st.network++; break;
      case 'rule':
        out.net.rules.push({ a: r.allow ? (r.docLevel ? 'allowAllRequests' : 'allow') : 'block', i: r.important ? 1 : 0, c: r.cond, re: r.regex ? 1 : 0 });
        st.network++; break;
      case 'cosmeticException':
        out.cos.genericHideHosts.push([r.host, r.scope]); st.cosmetic++; break;
      case 'invalid': st.invalid++; break;
      default: st.unsupported++;
    }
  }
  return out;
}

function handleCosmetic(out, domainsStr, sep, body, genericSet) {
  const st = out.stats;
  const isException = sep.includes('@');
  const dl = parseDomainList(domainsStr, ',');
  if (dl.unsupported && !dl.include.length && !dl.exclude.length) { st.unsupported++; return; }

  // Scriptlets: uBO  ##+js(name, args)   AdGuard  #%#//scriptlet('name', 'arg')
  let sl = null;
  if (sep === '##' || sep === '#@#') {
    const m = body.match(/^\+js\((.*)\)$/);
    if (m) sl = splitScriptletArgs(m[1]);
  } else if (sep === '#%#' || sep === '#@%#') {
    const m = body.match(/^\/\/scriptlet\((.*)\)$/);
    if (m) sl = splitScriptletArgs(m[1]);
    else { st.unsupported++; return; } // raw JS injection: never supported
  }
  if (sl) {
    const name = SCRIPTLET_ALIASES[(sl[0] || '').replace(/\.js$/, '').replace(/^ubo-/, '')];
    if (!name || isException || !dl.include.length) { st.unsupported++; return; }
    const args = sl.slice(1).map(String).slice(0, 6);
    if (args.some((a) => a.length > 500)) { st.unsupported++; return; }
    out.sl.push([dl.include, name, args]);
    st.scriptlets++;
    return;
  }
  if (sep !== '##' && sep !== '#@#') { st.unsupported++; return; } // #?#, #$# etc.
  const sel = body.trim();
  if (!isSafeSelector(sel)) { st.unsupported++; return; }

  if (isException) {
    if (!dl.include.length) out.cos.exceptions.push(['', sel]);
    for (const d of dl.include) out.cos.exceptions.push([d, sel]);
  } else if (!dl.include.length) {
    if (!genericSet.has(sel)) { genericSet.add(sel); out.cos.generic.push(sel); }
    for (const d of dl.exclude) out.cos.exceptions.push([d, sel]);
  } else {
    for (const d of dl.include) out.cos.specific.push([d, sel]);
    for (const d of dl.exclude) out.cos.exceptions.push([d, sel]);
  }
  st.cosmetic++;
}

function parseExpires(v) {
  const m = String(v).match(/(\d+)\s*(day|hour|d|h)/i);
  if (!m) return 0;
  const n = parseInt(m[1], 10);
  return /^d/i.test(m[2]) ? n * 24 : n;
}

/**
 * Validate a single custom rule line typed by a user. Returns {ok, kind, error, explain}.
 */
export function validateRuleLine(line) {
  line = line.trim();
  if (!line || line.startsWith('!')) return { ok: true, kind: 'comment', explain: 'Comment (ignored).' };
  const c = parseFilterList(line, { category: 'custom' });
  const s = c.stats;
  if (s.unsupported || s.invalid) {
    return { ok: false, error: s.invalid ? 'This rule is not valid filter syntax.' : 'This rule uses syntax Aegis cannot apply safely in Chrome (e.g. procedural or redirect filters).' };
  }
  if (c.cos.generic.length) return { ok: true, kind: 'cosmetic', explain: `Hides elements matching “${c.cos.generic[0]}” on every website.` };
  if (c.cos.specific.length) return { ok: true, kind: 'cosmetic', explain: `Hides elements matching “${c.cos.specific[0][1]}” on ${[...new Set(c.cos.specific.map((x) => x[0]))].join(', ')}.` };
  if (c.cos.exceptions.length) return { ok: true, kind: 'cosmetic-exception', explain: `Stops hiding “${c.cos.exceptions[0][1]}”${c.cos.exceptions[0][0] ? ' on ' + c.cos.exceptions[0][0] : ''}.` };
  if (c.sl.length) return { ok: true, kind: 'scriptlet', explain: `Runs the built-in “${c.sl[0][1]}” protection on ${c.sl[0][0].join(', ')}.` };
  if (c.net.domainsAny.length) return { ok: true, kind: 'network', explain: `Blocks every request to ${c.net.domainsAny[0]} and its subdomains (except opening it directly).` };
  if (c.net.domains3p.length) return { ok: true, kind: 'network', explain: `Blocks requests to ${c.net.domains3p[0]} when it is loaded by other websites.` };
  if (c.net.allowDomains.length) return { ok: true, kind: 'network-allow', explain: `Never blocks requests to ${c.net.allowDomains[0]}.` };
  if (c.net.rules.length) {
    const r = c.net.rules[0];
    const what = r.c.urlFilter ? `URLs matching “${r.c.urlFilter}”` : r.c.regexFilter ? `URLs matching the pattern /${r.c.regexFilter}/` : `requests to ${(r.c.requestDomains || []).join(', ')}`;
    const where = r.c.initiatorDomains ? ` on ${r.c.initiatorDomains.join(', ')}` : '';
    const verb = r.a === 'block' ? 'Blocks' : r.a === 'allowAllRequests' ? 'Turns off blocking for pages at' : 'Allows';
    return { ok: true, kind: r.a === 'block' ? 'network' : 'network-allow', explain: `${verb} ${what}${where}.` };
  }
  if (c.net.popupDomains.length) return { ok: true, kind: 'popup', explain: `Closes pop-ups that open ${c.net.popupDomains[0]}.` };
  if (c.cos.genericHideHosts.length) return { ok: true, kind: 'cosmetic-exception', explain: `Turns off element hiding on ${c.cos.genericHideHosts[0][0]}.` };
  return { ok: false, error: 'Rule not recognised.' };
}
