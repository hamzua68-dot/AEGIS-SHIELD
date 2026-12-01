// Unit tests for the pure engine modules. Run: node --test tests/unit  (or ./run-tests.sh)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parseFilterList, parseNetworkFilter, validateRuleLine, isSafeSelector } from '../../extension/src/shared/filter-parser.js';
import { buildListRules, buildCustomRules } from '../../extension/src/shared/dnr-builder.js';
import { CosmeticIndex, hostCandidates, selectorToken } from '../../extension/src/shared/cosmetic-index.js';
import { DomainIndex, baseDomain, isThirdParty } from '../../extension/src/shared/domains.js';
import { scoreCandidate, evaluateRisk, learn, DEFAULT_WEIGHTS } from '../../extension/src/shared/smart-engine.js';
import { BUILTIN_ADS, BUILTIN_COOKIES, BUILTIN_ANNOYANCES } from '../../extension/src/shared/builtin-filters.js';
import { CATALOG } from '../../extension/src/shared/catalog.js';
import { PRIORITY } from '../../extension/src/shared/constants.js';

const VALID_TYPES = new Set(['main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket', 'webtransport', 'webbundle', 'other']);
const COND_KEYS = new Set(['urlFilter', 'regexFilter', 'isUrlFilterCaseSensitive', 'initiatorDomains', 'excludedInitiatorDomains', 'requestDomains', 'excludedRequestDomains', 'resourceTypes', 'excludedResourceTypes', 'requestMethods', 'excludedRequestMethods', 'domainType', 'tabIds', 'excludedTabIds']);

/** Structural validation mirroring Chrome's DNR schema checks. */
function assertValidRule(r) {
  assert.ok(Number.isInteger(r.id) && r.id >= 1, 'id');
  assert.ok(Number.isInteger(r.priority) && r.priority >= 1, 'priority');
  assert.ok(['block', 'allow', 'allowAllRequests', 'upgradeScheme', 'redirect', 'modifyHeaders'].includes(r.action.type));
  for (const k of Object.keys(r.condition)) assert.ok(COND_KEYS.has(k), 'unknown condition key ' + k);
  const c = r.condition;
  if (c.urlFilter !== undefined) {
    assert.ok(c.urlFilter.length > 0, 'empty urlFilter');
    assert.ok(!c.urlFilter.startsWith('||*'), 'urlFilter starts with ||*');
    assert.ok(/^[\x20-\x7e]+$/.test(c.urlFilter), 'non-ascii urlFilter');
  }
  assert.ok(!(c.urlFilter && c.regexFilter), 'both urlFilter and regexFilter');
  for (const k of ['resourceTypes', 'excludedResourceTypes']) if (c[k]) { assert.ok(c[k].length > 0, k + ' empty'); for (const t of c[k]) assert.ok(VALID_TYPES.has(t), 'bad type ' + t); }
  assert.ok(!(c.resourceTypes && c.excludedResourceTypes), 'both resourceTypes and excludedResourceTypes');
  if (r.action.type === 'allowAllRequests') assert.ok(c.resourceTypes?.every((t) => t === 'main_frame' || t === 'sub_frame'), 'allowAllRequests types');
  for (const k of ['requestDomains', 'initiatorDomains', 'excludedInitiatorDomains', 'excludedRequestDomains']) if (c[k]) { assert.ok(c[k].length > 0); for (const d of c[k]) assert.equal(d, d.toLowerCase()); }
}

test('network: domain fast path and options', () => {
  assert.deepEqual(parseNetworkFilter('||ads.example.com^'), { kind: 'domain', domain: 'ads.example.com', thirdParty: false });
  assert.deepEqual(parseNetworkFilter('||ads.example.com^$third-party'), { kind: 'domain', domain: 'ads.example.com', thirdParty: true });
  const r = parseNetworkFilter('||example.com/ads/*.js$script,domain=news.com|~blog.news.com');
  assert.equal(r.kind, 'rule');
  assert.equal(r.cond.urlFilter, '||example.com/ads/*.js');
  assert.deepEqual(r.cond.resourceTypes, ['script']);
  assert.deepEqual(r.cond.initiatorDomains, ['news.com']);
  assert.deepEqual(r.cond.excludedInitiatorDomains, ['blog.news.com']);
  const a = parseNetworkFilter('@@||cdn.example.com^$script');
  assert.equal(a.allow, true);
  const d = parseNetworkFilter('@@||good.com^$document');
  assert.equal(d.docLevel, true);
  assert.deepEqual(d.cond.resourceTypes, ['main_frame', 'sub_frame']);
});

test('network: unsupported / dangerous filters are skipped, not broadened', () => {
  for (const f of ['||x.com^$redirect=noopjs', '||x.com^$csp=script-src', '||x.com^$removeparam=utm', '*$script', '$popup', 'ad', '||x.com^$replace=/a/b/']) {
    const r = parseNetworkFilter(f);
    assert.ok(r.kind === 'unsupported' || r.kind === 'invalid', f + ' -> ' + r.kind);
  }
  // popup with pure domain becomes a popup domain, never a main_frame block
  assert.deepEqual(parseNetworkFilter('||popads.net^$popup'), { kind: 'popupDomain', domain: 'popads.net' });
});

test('cosmetic + scriptlet parsing', () => {
  const c = parseFilterList([
    '##.ad-box', 'example.com,~shop.example.com##.promo', 'example.com#@#.ad-box', 'google.*###tads',
    'example.com##+js(aopr, adBlockDetected)', 'example.com#%#//scriptlet("set-constant", "ads", "false")',
    'example.com#%#window.foo=1', '##div:has-text(Ad)', '##body{background:red}', 'example.com#?#.x:upward(2)',
  ].join('\n'));
  assert.deepEqual(c.cos.generic, ['.ad-box']);
  assert.deepEqual(c.cos.specific, [['example.com', '.promo'], ['google.*', '#tads']]);
  assert.deepEqual(c.cos.exceptions, [['shop.example.com', '.promo'], ['example.com', '.ad-box']]);
  assert.deepEqual(c.sl, [[['example.com'], 'abort-on-property-read', ['adBlockDetected']], [['example.com'], 'set-constant', ['ads', 'false']]]);
  assert.equal(c.stats.unsupported, 4); // raw JS, procedural x2, css injection
});

test('hosts-file and plain-domain lists', () => {
  const c = parseFilterList('# Title: Test\n0.0.0.0 bad.example\n127.0.0.1 localhost\nevil.test\n1.2.3.4\n', { category: 'threat' });
  assert.deepEqual(c.net.domainsAll, ['bad.example', 'evil.test', '1.2.3.4']);
  assert.equal(c.meta.title, 'Test');
});

test('selector safety', () => {
  assert.ok(isSafeSelector('div.ad > a[href*="x"]'));
  assert.ok(isSafeSelector('div:has(> .sponsored)'));
  assert.ok(!isSafeSelector('a{}body'));
  assert.ok(!isSafeSelector('div:has-text(foo)'));
  assert.ok(!isSafeSelector('x /* y */'));
});

test('validateRuleLine explains rules in plain language', () => {
  assert.match(validateRuleLine('example.com##.banner').explain, /Hides elements matching “\.banner” on example\.com/);
  assert.match(validateRuleLine('||tracker.io^$third-party').explain, /tracker\.io/);
  assert.equal(validateRuleLine('||x.com^$redirect=noop.js').ok, false);
  assert.equal(validateRuleLine('##div:has-text(x)').ok, false);
});

test('DNR builder: compression, dedupe, budget, priorities, conflicts', () => {
  const a = parseFilterList('||a.com^\n||b.com^\n||c.com^$third-party\n/ads/banner.\n@@||ok.com^\n||x.com^$important', { category: 'ad' });
  const b = parseFilterList('||a.com^\n||ok.com^\n||mal.com^', { category: 'threat' });
  const { rules, report } = buildListRules([{ id: 'threat', category: 'threat', compiled: b }, { id: 'ads', category: 'ad', compiled: a }], { startId: 100000, budget: 100 });
  rules.forEach(assertValidRule);
  const threat = rules.find((r) => r.condition.requestDomains?.includes('mal.com'));
  assert.equal(threat.priority, PRIORITY.THREAT_BLOCK);
  assert.ok(threat.condition.resourceTypes.includes('main_frame'));
  assert.ok(rules.find((r) => r.action.type === 'allow' && r.condition.requestDomains?.includes('ok.com')));
  assert.ok(rules.find((r) => r.priority === PRIORITY.LIST_IMPORTANT));
  assert.ok(report.conflicts.some((c) => c.domain === 'ok.com'));
  const limited = buildListRules([{ id: 'ads', category: 'ad', compiled: a }], { startId: 1, budget: 2 });
  assert.equal(limited.rules.length, 2);
  assert.ok(limited.report.skippedForBudget > 0);
});

test('custom rules build into valid DNR rules', () => {
  const entries = ['||spy.io^', 'news.com##.x', '@@||cdn.io^$script', '||ads.io^$domain=news.com'].map((raw, i) => ({ ruleId: 'r' + i, compiled: parseFilterList(raw) }));
  const { rules } = buildCustomRules(entries, { startId: 10000, endId: 99999 });
  assert.equal(rules.length, 3);
  rules.forEach(assertValidRule);
});

test('cosmetic index: tokens, specific, exceptions, entities, generichide', () => {
  const idx = new CosmeticIndex();
  idx.addLayer('l', parseFilterList('##.ad-box\n##.ad-box > img\n##[id^="div-gpt"]\nexample.com##.promo\ngoogle.*###tads\nshop.example.com#@#.promo\nnews.com#@#.ad-box\n@@||nohide.com^$generichide'));
  assert.deepEqual(idx.selectorsForTokens('foo.com', ['.ad-box']).sort(), ['.ad-box', '.ad-box > img']);
  assert.deepEqual(idx.selectorsForTokens('news.com', ['.ad-box']), ['.ad-box > img']);
  assert.deepEqual(idx.selectorsForHost('www.example.com').specific, ['.promo']);
  assert.deepEqual(idx.selectorsForHost('shop.example.com').specific, []);
  assert.deepEqual(idx.selectorsForHost('www.google.co.uk').specific, ['#tads']);
  assert.deepEqual(idx.selectorsForHost('foo.com').generic, ['[id^="div-gpt"]']);
  assert.deepEqual(idx.selectorsForTokens('nohide.com', ['.ad-box']), []);
  assert.equal(selectorToken('a, .b'), null);
  assert.ok(hostCandidates('a.b.c.com').includes('c.com'));
});

test('built-in filters parse completely', () => {
  for (const t of [BUILTIN_ADS, BUILTIN_COOKIES, BUILTIN_ANNOYANCES]) {
    const c = parseFilterList(t);
    assert.equal(c.stats.unsupported, 0);
    assert.equal(c.stats.invalid, 0);
  }
});

test('domains: base domain, third-party, index lookups', () => {
  assert.equal(baseDomain('a.b.example.co.uk'), 'example.co.uk');
  assert.equal(baseDomain('www.example.com'), 'example.com');
  assert.ok(isThirdParty('ads.net', 'news.com'));
  assert.ok(!isThirdParty('cdn.news.com', 'www.news.com'));
  const idx = new DomainIndex();
  idx.add('doubleclick.net', 'ad', 'x');
  idx.add('doubleclick.net', 'tracker', 'y');
  assert.equal(idx.lookup('stats.g.doubleclick.net').cat, 'tracker');
  assert.equal(idx.lookup('example.com'), null);
});

test('smart engine: strong evidence is high, weak evidence stays low', () => {
  const lookup = (h) => (h.endsWith('doubleclick.net') ? { cat: 'ad', domain: 'doubleclick.net' } : null);
  const strong = scoreCandidate({ kind: 'ad', hosts: ['ad.doubleclick.net'], iframeHosts: ['ad.doubleclick.net'], adMarkup: true, w: 300, h: 250, iab: true, tokensStrong: [], tokensWeak: [] }, { lookup });
  assert.equal(strong.confidence, 'high');
  const weakOnly = scoreCandidate({ kind: 'ad', hosts: [], iframeHosts: [], tokensStrong: [], tokensWeak: ['banner'], w: 728, h: 90, iab: true }, { lookup });
  assert.equal(weakOnly.confidence, 'low');
  const sizeOnly = scoreCandidate({ kind: 'ad', hosts: [], iframeHosts: [], tokensStrong: [], tokensWeak: [], w: 300, h: 250, iab: true }, { lookup });
  assert.equal(sizeOnly.score, 0);
  const labelled = scoreCandidate({ kind: 'ad', hosts: [], iframeHosts: ['unknown-ads.example'], tokensStrong: ['sponsored-box'], tokensWeak: [], label: 'Sponsored', w: 300, h: 250, iab: true }, { lookup });
  assert.ok(['medium', 'high'].includes(labelled.confidence));
  const content = scoreCandidate({ kind: 'ad', hosts: [], iframeHosts: [], tokensStrong: ['sponsored-box'], tokensWeak: [], landmark: true, textLen: 5000, inputs: 2 }, { lookup });
  assert.equal(content.confidence, 'low');
  assert.ok(content.reasons.some((r) => r.startsWith('Caution')));
});

test('smart engine: risk evaluation and bounded learning', () => {
  assert.equal(evaluateRisk({ type: 'network', domain: 'cdnjs.cloudflare.com' }).level, 'high');
  assert.equal(evaluateRisk({ type: 'network', domain: 'cdn.news.com' }, { pageHost: 'www.news.com' }).level, 'high');
  assert.equal(evaluateRisk({ type: 'network', domain: 'unknown-ads.example' }, { pageHost: 'news.com' }).level, 'low');
  assert.equal(evaluateRisk({ type: 'cosmetic', selector: '.x', host: 'a.com', matchCount: 100 }).level, 'high');
  let w = { ...DEFAULT_WEIGHTS };
  for (let i = 0; i < 100; i++) w = learn(w, ['adLabel'], +1);
  assert.equal(w.adLabel, 1.5);
  for (let i = 0; i < 100; i++) w = learn(w, ['adLabel'], -1);
  assert.equal(w.adLabel, 0.5);
});

test('catalog: unique ids, https URLs', () => {
  assert.equal(new Set(CATALOG.map((l) => l.id)).size, CATALOG.length);
  for (const l of CATALOG) assert.match(l.url, /^https:\/\//);
});

test('static rulesets are valid DNR', () => {
  for (const f of ['ads', 'trackers', 'trackers_strict', 'threats', 'youtube', 'url_cleaning', 'tracker_cookies']) {
    const rules = JSON.parse(readFileSync(new URL(`../../extension/rules/${f}.json`, import.meta.url)));
    assert.ok(rules.length > 0, f);
    const ids = new Set();
    for (const r of rules) { assert.ok(!ids.has(r.id)); ids.add(r.id); for (const k of Object.keys(r.condition)) assert.ok(COND_KEYS.has(k)); assert.ok(!r.condition.regexFilter || r.condition.regexFilter.length < 200, 'long regex may exceed RE2 memory: ' + f); }
  }
});

// Real-world lists (downloaded into tests/fixtures/lists by tools/fetch-test-lists.sh).
const LISTS = new URL('../fixtures/lists/', import.meta.url);
for (const [file, category] of [['easylist.txt', 'ad'], ['easyprivacy.txt', 'tracker'], ['ubo.txt', 'ad'], ['peterlowe.txt', 'ad'], ['cookie.txt', 'annoyance'], ['urlhaus.txt', 'threat']]) {
  const p = new URL(file, LISTS);
  test(`real list ${file}: parses and converts to valid rules`, { skip: !existsSync(p) && 'list not downloaded' }, () => {
    const t0 = Date.now();
    const c = parseFilterList(readFileSync(p, 'utf8'), { category });
    const ms = Date.now() - t0;
    const st = c.stats;
    const usable = st.network + st.cosmetic + st.scriptlets;
    const { rules, report } = buildListRules([{ id: file, category, compiled: c }], { startId: 100000, budget: 30000 });
    rules.forEach(assertValidRule);
    console.log(`  ${file}: ${usable} usable / ${st.unsupported} unsupported / ${st.invalid} invalid; ${rules.length} DNR rules, ${report.skippedForBudget} over budget; parsed in ${ms}ms`);
    assert.ok(usable > 50);
    assert.ok(st.unsupported / (usable + st.unsupported) < 0.3, 'too much unsupported');
  });
}
