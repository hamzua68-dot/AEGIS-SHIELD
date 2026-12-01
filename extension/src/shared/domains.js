// Domain helpers + a compact domain->category index. Pure module.

// Common multi-label public suffixes (subset of the PSL — enough for
// first/third-party heuristics; Chrome's own DNR engine uses the full PSL).
const MULTI_SUFFIX = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk', 'ltd.uk', 'plc.uk', 'net.uk',
  'com.au', 'net.au', 'org.au', 'edu.au', 'gov.au', 'co.nz', 'org.nz', 'net.nz',
  'co.jp', 'ne.jp', 'or.jp', 'ac.jp', 'go.jp', 'co.kr', 'or.kr', 'com.cn', 'net.cn', 'org.cn', 'gov.cn',
  'com.br', 'net.br', 'org.br', 'gov.br', 'com.mx', 'com.ar', 'com.co', 'com.tr', 'com.tw', 'com.hk', 'com.sg',
  'com.my', 'com.ph', 'com.vn', 'com.pk', 'com.eg', 'com.sa', 'com.ua', 'co.in', 'net.in', 'org.in', 'gov.in',
  'co.za', 'co.il', 'co.id', 'or.id', 'co.th', 'in.th', 'com.pl', 'com.ru', 'com.es', 'com.pt', 'co.at', 'or.at',
  'github.io', 'gitlab.io', 'blogspot.com', 'herokuapp.com', 'netlify.app', 'vercel.app', 'pages.dev', 'workers.dev',
  'web.app', 'firebaseapp.com', 'azurewebsites.net', 'cloudfront.net', 'appspot.com',
]);

export function baseDomain(host) {
  if (!host) return '';
  host = host.toLowerCase().replace(/\.$/, '');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) return host;
  const parts = host.split('.');
  if (parts.length <= 2) return host;
  const last2 = parts.slice(-2).join('.');
  if (MULTI_SUFFIX.has(last2)) return parts.slice(-3).join('.');
  return last2;
}

export function isThirdParty(reqHost, pageHost) {
  if (!reqHost || !pageHost) return false;
  return baseDomain(reqHost) !== baseDomain(pageHost);
}

export function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ''; }
}

export function suffixes(host) {
  const labels = host.split('.');
  const out = [];
  for (let i = 0; i < labels.length - 1; i++) out.push(labels.slice(i).join('.'));
  return out;
}

/** Map domain -> {cat, src}. Lookups walk parent domains. */
export class DomainIndex {
  constructor() { this.map = new Map(); }
  add(domain, cat, src) {
    const cur = this.map.get(domain);
    // threat beats tracker beats ad: keep the most severe classification
    const rank = { threat: 3, tracker: 2, ad: 1, annoyance: 0, custom: 1 };
    if (!cur || (rank[cat] ?? 0) > (rank[cur.cat] ?? 0)) this.map.set(domain, { cat, src });
  }
  addMany(domains, cat, src) { for (const d of domains) this.add(d, cat, src); }
  lookup(host) {
    if (!host) return null;
    for (const s of suffixes(host)) { const v = this.map.get(s); if (v) return { domain: s, ...v }; }
    return null;
  }
  get size() { return this.map.size; }
}

export function matchesHostList(host, list) {
  if (!host) return false;
  const sx = suffixes(host);
  return list.some((d) => sx.includes(d));
}
