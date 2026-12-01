// In-memory cosmetic (element-hiding) index. Pure, unit-testable.
//
// Generic selectors that start with a class or id (".ad-box > img", "#ad_top")
// are only sent to a page when the page actually contains that class/id
// (the content script reports tokens it sees). This keeps injected CSS small
// — the same idea uBlock Origin uses for "lowly generic" filters.

const TOKEN_RE = /^(?:[a-z][a-z0-9-]*)?([.#])((?:\\.|[\w-])+)/i;

export function hostCandidates(host) {
  const labels = host.toLowerCase().split('.');
  const out = [];
  for (let i = 0; i < labels.length; i++) out.push(labels.slice(i).join('.'));
  // entity forms: "google.*" matches google.com, google.co.uk ...
  for (let i = 0; i < labels.length - 1; i++) out.push(labels.slice(i, labels.length - 1).join('.') + '.*');
  for (let i = 0; i < labels.length - 2; i++) out.push(labels.slice(i, labels.length - 2).join('.') + '.*');
  return [...new Set(out)];
}

export function selectorToken(sel) {
  if (hasTopLevelComma(sel)) return null;
  const m = sel.match(TOKEN_RE);
  if (!m) return null;
  return m[1] + m[2].replace(/\\(.)/g, '$1');
}

function hasTopLevelComma(sel) {
  let depth = 0, q = null;
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) return true;
  }
  return false;
}

export class CosmeticIndex {
  constructor() {
    this.tokenMap = new Map();      // token -> Set(selector)
    this.complexGeneric = new Set();
    this.specific = new Map();      // host|entity -> Map(selector -> source)
    this.exceptions = new Map();    // host -> Set(selector) ; '' = global
    this.genericHide = new Map();   // host -> 'generic'|'specific'|'all'
    this.scriptlets = new Map();    // host -> [[name,args,source]]
    this.genericSource = new Map(); // selector -> source
    this.size = 0;
  }

  /** layer: {id, cos, sl} */
  addLayer(id, compiled, { generic = true } = {}) {
    const cos = compiled.cos;
    if (generic) {
      for (const sel of cos.generic) {
        if (this.genericSource.has(sel)) continue;
        this.genericSource.set(sel, id);
        const t = selectorToken(sel);
        if (t) { let s = this.tokenMap.get(t); if (!s) this.tokenMap.set(t, (s = new Set())); s.add(sel); }
        else this.complexGeneric.add(sel);
        this.size++;
      }
    }
    for (const [host, sel] of cos.specific) {
      let m = this.specific.get(host);
      if (!m) this.specific.set(host, (m = new Map()));
      if (!m.has(sel)) { m.set(sel, id); this.size++; }
    }
    for (const [host, sel] of cos.exceptions) {
      let s = this.exceptions.get(host);
      if (!s) this.exceptions.set(host, (s = new Set()));
      s.add(sel);
    }
    for (const [host, scope] of cos.genericHideHosts || []) this.genericHide.set(host, scope);
    for (const [hosts, name, args] of compiled.sl || []) {
      for (const h of hosts) {
        let a = this.scriptlets.get(h);
        if (!a) this.scriptlets.set(h, (a = []));
        a.push([name, args, id]);
      }
    }
  }

  _exceptionsFor(host) {
    const out = new Set(this.exceptions.get('') || []);
    for (const h of hostCandidates(host)) for (const s of this.exceptions.get(h) || []) out.add(s);
    return out;
  }

  _hideScope(host) {
    for (const h of hostCandidates(host)) { const s = this.genericHide.get(h); if (s) return s; }
    return null;
  }

  /** CSS selectors to inject at document start for a host. */
  selectorsForHost(host) {
    const exc = this._exceptionsFor(host);
    const scope = this._hideScope(host);
    const specific = [];
    if (scope !== 'all' && scope !== 'specific') {
      for (const h of hostCandidates(host)) {
        const m = this.specific.get(h);
        if (m) for (const sel of m.keys()) if (!exc.has(sel)) specific.push(sel);
      }
    }
    const generic = [];
    if (!scope) for (const sel of this.complexGeneric) if (!exc.has(sel)) generic.push(sel);
    return { specific, generic, genericAllowed: !scope };
  }

  /** Generic selectors keyed by tokens the page contains. */
  selectorsForTokens(host, tokens) {
    if (this._hideScope(host)) return [];
    const exc = this._exceptionsFor(host);
    const out = [];
    for (const t of tokens) {
      const s = this.tokenMap.get(t);
      if (s) for (const sel of s) if (!exc.has(sel)) out.push(sel);
    }
    return out;
  }

  scriptletsForHost(host) {
    const out = [];
    for (const h of hostCandidates(host)) for (const e of this.scriptlets.get(h) || []) out.push(e);
    return out;
  }

  /** Find rules relevant to a page element (for Find Missing Filters). */
  findCandidates(host, tokens) {
    const out = [];
    for (const h of hostCandidates(host)) {
      const m = this.specific.get(h);
      if (m) for (const [sel, src] of m) out.push({ selector: sel, source: src, scope: h });
    }
    for (const t of tokens) {
      const s = this.tokenMap.get(t);
      if (s) for (const sel of s) out.push({ selector: sel, source: this.genericSource.get(sel), scope: '*' });
    }
    return out.slice(0, 400);
  }

  hasSelector(host, sel) {
    if (this.genericSource.has(sel)) return this.genericSource.get(sel);
    for (const h of hostCandidates(host)) { const m = this.specific.get(h); if (m && m.has(sel)) return m.get(sel); }
    return null;
  }
}
