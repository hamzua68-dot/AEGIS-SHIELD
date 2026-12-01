// End-to-end tests in real Google Chrome with the unpacked extension.
// Serves controlled fixture pages locally and maps test hostnames to 127.0.0.1.
// Run: node tests/e2e/run.mjs [--headed] [--shots]
import { createServer } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve, dirname, join } from 'node:path';
import { launch, sleep } from './cdp.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const EXT = resolve(here, '../../extension');
const SITE = resolve(here, '../fixtures/site');
const SHOTS = resolve(here, '../../docs/screenshots');
const PORT = 8787;
const HEADED = process.argv.includes('--headed');
const TAKE_SHOTS = process.argv.includes('--shots');

const GIF = Buffer.from('R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64');
const hits = [];
const server = createServer((req, res) => {
  hits.push(req.headers.host + req.url);
  const host = (req.headers.host || '').split(':')[0];
  if (req.url.endsWith('.gif') || req.url.startsWith('/collect')) { res.writeHead(200, { 'content-type': 'image/gif' }); return res.end(GIF); }
  let file = null;
  if (host === 'news.test' && req.url.startsWith('/ads')) file = 'ads.html';
  else if (host === 'unknown-adnet.test') file = 'frame.html';
  else if (host.endsWith('youtube.com')) file = 'youtube.html';
  if (file) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(readFileSync(join(SITE, file), 'utf8').replaceAll('__PORT__', PORT)); }
  if (req.url === '/list.txt') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('[Adblock Plus 2.0]\n! Title: Local test list\n||custom-list-blocked.test^\nnews.test##.from-custom-list\n||another.test^\n||third.test^\n||fourth.test^\n'); }
  res.writeHead(200, { 'content-type': 'text/html' }); res.end('<html><body>ok ' + host + '</body></html>');
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
// youtube.com is HSTS-preloaded, so its fixture must be served over HTTPS (self-signed test cert).
const HTTPS_PORT = 8443;
const CERTS = resolve(here, '../fixtures/certs');
// Throwaway self-signed certificate, generated on first run (never committed).
if (!existsSync(join(CERTS, 'key.pem'))) {
  mkdirSync(CERTS, { recursive: true });
  const r = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(CERTS, 'key.pem'), '-out', join(CERTS, 'cert.pem'), '-days', '3650', '-subj', '/CN=aegis-test', '-addext', 'subjectAltName=DNS:www.youtube.com,DNS:news.test'], { env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
  if (r.status !== 0) throw new Error('openssl is needed to create the test certificate: ' + r.stderr);
}
const tls = createHttps({ key: readFileSync(join(CERTS, 'key.pem')), cert: readFileSync(join(CERTS, 'cert.pem')) }, (req, res) => server.emit('request', req, res));
await new Promise((r) => tls.listen(HTTPS_PORT, '127.0.0.1', r));

const MAP = ['news.test', 'cdn.news.test', 'unknown-adnet.test', 'ad.doubleclick.net', 'www.google-analytics.com', 'coinhive.com', 'popads.net', 'www.youtube.com', 'custom-list-blocked.test'];
const browser = await launch({ headless: !HEADED, extraArgs: ['--ignore-certificate-errors', `--host-resolver-rules=${MAP.map((h) => `MAP ${h} 127.0.0.1`).join(', ')}`] });

const results = [];
async function test(name, fn) {
  const t0 = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t0 }); console.log(`  ✔ ${name} (${Date.now() - t0}ms)`); }
  catch (e) { results.push({ name, ok: false, error: e.message }); console.log(`  ✖ ${name}\n      ${e.message}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const URL_ADS = `http://news.test:${PORT}/ads.html`;

let sw, extId;
try {
  extId = (await browser.send('Extensions.loadUnpacked', { path: EXT })).id;
  sw = await browser.attach((await browser.waitTarget((t) => t.type === 'service_worker' && t.url.includes(extId))).targetId);
  const api = (method, ...args) => sw.eval(`__aegis.API.${method}(...${JSON.stringify(args)})`);
  const swEval = (code) => sw.eval(code);

  console.log('Waiting for initial filter-list download (real network)…');
  for (let i = 0; i < 60; i++) {
    const ov = await api('getOverview');
    if (ov.lists.every((l) => l.status === 'ok' || l.status === 'error') && ov.counts.lists > 1000) break;
    await sleep(1000);
  }
  // close the welcome tab
  for (const t of await browser.targets()) if (t.type === 'page' && t.url.includes('welcome=1')) await browser.send('Target.closeTarget', { targetId: t.targetId });

  const page = await browser.newPage();
  const tabIdOf = async (pattern) => swEval(`chrome.tabs.query({url: ${JSON.stringify(pattern)}}).then(t => t[0]?.id)`);
  const inPage = (expr) => page.eval(expr);
  const isolated = async (tabId, fnSrc) => swEval(`chrome.scripting.executeScript({target:{tabId:${tabId}}, func: ${fnSrc}}).then(r => r[0].result)`);

  console.log('\nCore blocking (Standard mode)');
  await page.goto(URL_ADS, 3500);
  const tabId = await tabIdOf('*://news.test/*');

  await test('extension loads with Standard Protection active', async () => {
    const ov = await api('getOverview');
    assert(ov.active && ov.settings.mode === 'standard', 'not active/standard');
    assert(ov.counts.staticEnabled.includes('ads') && ov.counts.staticEnabled.includes('threats'), 'static rulesets not enabled');
  });
  await test('filter lists downloaded, compiled and installed as DNR rules', async () => {
    const d = await api('getLists');
    const used = d.lists.filter((l) => l.active);
    assert(used.length === 4, 'expected 4 active lists, got ' + used.length);
    for (const l of used) assert(l.meta.status === 'ok', `${l.id}: ${l.meta.status} ${l.meta.error || ''}`);
    assert(d.report.invalid === 0, 'invalid rules: ' + JSON.stringify(d.report.invalidSamples));
    assert(d.counts.lists > 5000, 'too few list rules: ' + d.counts.lists);
  });
  await test('ad request (doubleclick) is blocked at the network level', async () => {
    assert(await inPage(`document.getElementById('ad-img').dataset.state`) === 'blocked', 'ad image not blocked');
    assert(!hits.some((x) => x.startsWith('ad.doubleclick.net')), 'request reached the server');
  });
  await test('tracker request (google-analytics) is blocked', async () => {
    assert(await inPage(`document.getElementById('ga-img').dataset.state`) === 'blocked', 'tracker not blocked');
  });
  await test('first-party resource still loads (no over-blocking)', async () => {
    assert(await inPage(`document.getElementById('ok-img').dataset.state`) === 'loaded', 'legit image did not load');
  });
  await test('cosmetic filter hides generic ad slot', async () => {
    assert(await inPage(`getComputedStyle(document.getElementById('cos1')).display`) === 'none', 'adsbygoogle not hidden');
  });
  await test('cookie banner NOT hidden in Standard (compatibility first)', async () => {
    assert(await inPage(`getComputedStyle(document.getElementById('onetrust-banner-sdk')).display`) !== 'none', 'hidden in standard');
  });
  await test('dynamically inserted ad is hidden (MutationObserver + token survey)', async () => {
    await sleep(1500);
    assert(await inPage(`getComputedStyle(document.getElementById('dyn1')).display`) === 'none', 'dynamic ad visible');
  });
  await test('article content is never hidden', async () => {
    assert(await inPage(`getComputedStyle(document.getElementById('content')).display`) !== 'none', 'content hidden!');
  });
  await test('statistics count real blocks and hidden elements', async () => {
    await sleep(2500);
    const st = await api('getStats');
    assert(st.totals.ad >= 1, 'ad count ' + st.totals.ad);
    assert(st.totals.tracker >= 1, 'tracker count ' + st.totals.tracker);
    assert(st.totals.hidden >= 2, 'hidden count ' + st.totals.hidden);
    const ps = await api('getPopupState', tabId);
    assert(ps.tab.ad >= 1 && ps.tab.tracker >= 1, 'per-tab stats missing ' + JSON.stringify(ps.tab));
  });

  console.log('\nSmart Detection, scanner, missed-ad reporting');
  await test('Smart Detection proposes a rule for an unlisted ad (medium+ confidence, not auto-hidden)', async () => {
    const st = await api('getSmartState');
    const s = st.suggestions.find((x) => x.host === 'news.test' && /xq-partner-unit|smart1/.test(x.rule));
    assert(s, 'no suggestion; got ' + JSON.stringify(st.suggestions.map((x) => [x.rule, x.confidence, x.status])));
    assert(['medium', 'high'].includes(s.confidence), 'confidence ' + s.confidence);
    assert(s.status === 'pending', 'should wait for review, status ' + s.status);
    assert(s.reasons.length >= 2, 'no explanation');
    assert(await inPage(`getComputedStyle(document.getElementById('smart1')).display`) !== 'none', 'medium finding was auto-hidden');
  });
  await test('approving a suggestion saves a rule and hides the ad on next visit', async () => {
    const s = (await api('getSmartState')).suggestions.find((x) => x.host === 'news.test' && x.status === 'pending' && /xq-partner-unit|smart1/.test(x.rule));
    await api('approveSuggestion', s.id);
    await page.goto(URL_ADS, 3000);
    assert(await inPage(`getComputedStyle(document.getElementById('smart1')).display`) === 'none', 'approved rule not applied');
    const learning = (await api('getSmartState')).learning;
    assert(learning.approvedCount === 1, 'learning not updated');
  });
  await test('Website Scanner returns explained findings', async () => {
    const scan = await api('scanTab', tabId);
    assert(scan.summary.requestsBlocked >= 2, 'requestsBlocked ' + scan.summary.requestsBlocked);
    assert(scan.summary.elementsHidden >= 2, 'elementsHidden ' + scan.summary.elementsHidden);
    assert(scan.findings.every((f) => f.classification && f.confidence && f.explanation), 'finding missing fields');
    const scans = await api('getScans');
    assert(scans[0].id === scan.id, 'scan not stored');
  });
  await test('Find Missing Filters: analyses a picked element and checks existing lists', async () => {
    const cand = await isolated(tabId, `() => AegisSignals.describe(document.getElementById('custom1'), 'ad')`);
    const r = await sw.eval(`__aegis.handle({type:'picker:analyze', url:${JSON.stringify(URL_ADS)}, candidate:${JSON.stringify(cand)}}, {})`);
    assert(r.analysis && /^news.test##(#custom1|div.custom-promo)$/.test(r.analysis?.rule), 'proposed rule ' + r.analysis?.rule);
    assert(Array.isArray(r.listMatches) && Array.isArray(r.hostFindings), 'missing search results');
    assert(r.analysis.risk.level === 'low', 'risk ' + JSON.stringify(r.analysis.risk));
  });
  await test('Report a Missed Ad: picker injects into the page', async () => {
    await api('startPicker', tabId);
    assert(await isolated(tabId, `() => !!window.__aegisPicker`), 'picker not running');
    assert(await inPage(`!!document.querySelector('aegis-picker')`), 'picker UI missing');
    await inPage(`document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
    await sleep(200);
    assert(!(await inPage(`!!document.querySelector('aegis-picker')`)), 'picker did not close on Escape');
  });

  console.log('\nCustom rules, exceptions, recovery');
  await test('custom cosmetic rule applies after reload; undo removes it', async () => {
    const r = await api('addCustomRules', 'news.test##.custom-promo', { source: 'manual' });
    assert(r.added.length === 1, 'not added');
    await page.goto(URL_ADS, 2500);
    assert(await inPage(`getComputedStyle(document.getElementById('custom1')).display`) === 'none', 'custom rule not applied');
    await api('undoCustom');
    await page.goto(URL_ADS, 2500);
    assert(await inPage(`getComputedStyle(document.getElementById('custom1')).display`) !== 'none', 'undo did not work');
  });
  await test('invalid / unsafe custom rules are rejected with a reason', async () => {
    const r = await api('addCustomRules', '##div:has-text(Ad)\n||x.com^$redirect=noopjs\nexample.com#%#alert(1)', {});
    assert(r.added.length === 0 && r.errors.length === 3, JSON.stringify(r));
  });
  await test('temporary custom network rule blocks a domain', async () => {
    await api('addCustomRules', '||cdn.news.test^', { expiresAt: Date.now() + 3600e3 });
    await page.goto(URL_ADS, 2500);
    assert(await inPage(`document.getElementById('ok-img').dataset.state`) === 'blocked', 'custom network rule not applied');
    const { rules } = await api('getCustomRules');
    await api('deleteCustomRules', rules.filter((x) => x.raw === '||cdn.news.test^').map((x) => x.id));
  });
  await test('site exception disables blocking on that site only', async () => {
    await api('setSite', 'news.test', { disabled: true });
    await page.goto(URL_ADS, 2500);
    assert(await inPage(`document.getElementById('ad-img').dataset.state`) === 'loaded', 'ad still blocked on allowed site');
    assert(await inPage(`getComputedStyle(document.getElementById('cos1')).display`) !== 'none', 'cosmetic still applied');
  });
  await test('malware protection stays on for an allowed site', async () => {
    const blocked = await inPage(`fetch('http://coinhive.com:${PORT}/lib.js').then(() => 'loaded', () => 'blocked')`);
    assert(blocked === 'blocked', 'threat request not blocked on allowlisted site');
    await api('removeSite', 'news.test');
  });
  await test('cosmetic-only exception keeps network blocking', async () => {
    await api('setSite', 'news.test', { noCosmetic: true });
    await page.goto(URL_ADS, 2500);
    assert(await inPage(`document.getElementById('ad-img').dataset.state`) === 'blocked', 'network blocking off');
    assert(await inPage(`getComputedStyle(document.getElementById('cos1')).display`) !== 'none', 'cosmetic still on');
    await api('restoreDefaults', 'news.test');
  });
  await test('pause turns everything off, resume restores', async () => {
    await api('pause', 5);
    await page.goto(URL_ADS, 2500);
    assert(await inPage(`document.getElementById('ad-img').dataset.state`) === 'loaded', 'still blocking while paused');
    await api('resume');
    await page.goto(URL_ADS, 2500);
    assert(await inPage(`document.getElementById('ad-img').dataset.state`) === 'blocked', 'not blocking after resume');
  });

  console.log('\nSecurity, pop-ups, video');
  await test('dangerous site navigation shows the warning page', async () => {
    await page.goto(`http://coinhive.com:${PORT}/`, 2500);
    const url = await inPage('location.href');
    assert(url.startsWith(`chrome-extension://${extId}/ui/blocked.html`), 'not redirected: ' + url);
    assert(/dangerous/i.test(await inPage('document.body.innerText')), 'warning text missing');
  });
  await test('pop-under opened from a non-interactive click is blocked', async () => {
    await page.goto(URL_ADS, 2500);
    const before = (await api('getStats')).totals.popups || 0;
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 700, y: 1000 - 300, button: 'left', clickCount: 1 });
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 700, y: 700, button: 'left', clickCount: 1 });
    await sleep(2500);
    assert(await inPage('window.__popup === null'), 'window.open was not blocked');
    const after = (await api('getStats')).totals.popups || 0;
    assert(after > before, 'popup not counted');
    assert(!(await browser.targets()).some((t) => t.type === 'page' && t.url.includes('popads.net')), 'popup tab exists');
  });
  await test('YouTube ad data is pruned before the player reads it', async () => {
    await page.goto(`https://www.youtube.com:${HTTPS_PORT}/watch?v=x`, 2500);
    assert(await inPage('document.title') === 'CLEAN', 'title ' + (await inPage('document.title')));
  });

  console.log('\nModes and lists');
  await test('Advanced mode hides cookie banners and enables extra lists', async () => {
    await api('setMode', 'advanced');
    for (let i = 0; i < 40; i++) { const d = await api('getLists'); if (d.lists.filter((l) => l.active).every((l) => l.meta.status === 'ok' || l.meta.status === 'error') && !d.updating) break; await sleep(1000); }
    const d = await api('getLists');
    assert(d.lists.filter((l) => l.active).length === 7, 'advanced lists ' + d.lists.filter((l) => l.active).length);
    const en = (await api('getOverview')).counts.staticEnabled;
    assert(en.includes('trackers_strict') && en.includes('url_cleaning'), 'strict rulesets off: ' + en);
    await page.goto(URL_ADS, 3000);
    assert(await inPage(`getComputedStyle(document.getElementById('onetrust-banner-sdk')).display`) === 'none', 'cookie banner visible in advanced');
  });
  await test('tracking parameters are stripped (Advanced)', async () => {
    await page.goto(`${URL_ADS}?utm_source=x&id=5&fbclid=abc`, 2500);
    const url = await inPage('location.href');
    assert(!/utm_source|fbclid/.test(url) && /id=5/.test(url), 'url ' + url);
  });
  await test('custom filter list from a URL is downloaded, validated and applied', async () => {
    const id = await api('addCustomList', { url: `http://127.0.0.1:${PORT}/list.txt`, name: 'Local test list', category: 'ad' });
    const d = await api('getLists');
    const l = d.lists.find((x) => x.id === id);
    assert(l && l.meta.status === 'ok' && l.meta.counts.network === 4, JSON.stringify(l?.meta));
    const r = await inPage(`fetch('http://custom-list-blocked.test:${PORT}/x').then(() => 'loaded', () => 'blocked')`);
    assert(r === 'blocked', 'custom list rule not active');
    await api('removeCustomList', id);
  });
  await test('Maximum mode applies and stays within Chrome rule limits', async () => {
    await api('setMode', 'maximum');
    for (let i = 0; i < 90; i++) { const d = await api('getLists'); if (!d.updating && d.lists.filter((l) => l.active).every((l) => ['ok', 'error'].includes(l.meta.status))) break; await sleep(1000); }
    await sleep(3000);
    const d = await api('getLists');
    assert(d.counts.dynamic <= d.counts.dynamicLimit, 'over limit');
    assert(d.report.invalid === 0, 'invalid rules ' + JSON.stringify(d.report.invalidSamples));
    console.log(`      maximum: ${d.counts.dynamic} rules, ${d.counts.domainsCovered} domains, ${d.report.skippedForBudget} over budget, ${d.report.duplicates} duplicates`);
    await api('setMode', 'standard');
  });

  console.log('\nUI pages render without errors');
  const ui = await browser.newPage();
  await ui.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  const errors = [];
  browser.on((m) => { if (m.sessionId === ui.sessionId && m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
  if (TAKE_SHOTS) mkdirSync(SHOTS, { recursive: true });
  for (const p of ['overview', 'protection', 'smart', 'scanner', 'lists', 'custom', 'privacy', 'exceptions?host=news.test', 'stats', 'updates', 'settings', 'about']) {
    await test(`dashboard: ${p.split('?')[0]}`, async () => {
      await ui.goto(`chrome-extension://${extId}/ui/dashboard.html#${p}`, 1800);
      const txt = await ui.eval(`document.getElementById('page').innerText`);
      assert(txt.length > 100, 'page empty');
      assert(!/Something went wrong/.test(txt), 'page error: ' + txt.slice(0, 200));
      if (TAKE_SHOTS) writeFileSync(join(SHOTS, `dashboard-${p.split('?')[0]}.png`), await ui.screenshot());
    });
  }
  await test('popup renders with live stats (dark + light)', async () => {
    await ui.send('Emulation.setDeviceMetricsOverride', { width: 372, height: 640, deviceScaleFactor: 2, mobile: false });
    await ui.goto(`chrome-extension://${extId}/ui/popup.html?tab=${tabId}`, 1500);
    const txt = await ui.eval(`document.body.innerText`);
    assert(/You are protected/.test(txt) && /news\.test/.test(txt), 'popup text: ' + txt.slice(0, 200));
    if (TAKE_SHOTS) writeFileSync(join(SHOTS, 'popup-dark.png'), await ui.screenshot());
    await api('updateSettings', { theme: 'light' });
    await ui.goto(`chrome-extension://${extId}/ui/popup.html?tab=${tabId}`, 1500);
    assert(await ui.eval(`document.documentElement.dataset.theme`) === 'light', 'light theme not applied');
    if (TAKE_SHOTS) {
      writeFileSync(join(SHOTS, 'popup-light.png'), await ui.screenshot());
      await ui.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
      await ui.goto(`chrome-extension://${extId}/ui/dashboard.html#overview`, 1800);
      writeFileSync(join(SHOTS, 'dashboard-overview-light.png'), await ui.screenshot());
    }
    await api('updateSettings', { theme: 'dark' });
  });
  await test('no uncaught exceptions on UI pages', async () => { assert(!errors.length, errors.join('\n')); });
  await test('service worker has no uncaught errors', async () => {
    const e = await sw.eval(`globalThis.__errs`);
    assert(Array.isArray(e) && e.length === 0, 'errors: ' + JSON.stringify(e));
  });
} catch (e) {
  console.error('FATAL', e);
  results.push({ name: 'fatal', ok: false, error: e.message });
} finally {
  await browser.close();
  server.close(); tls.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
  writeFileSync(resolve(here, 'last-results.json'), JSON.stringify(results, null, 1));
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(), 2500);
}
