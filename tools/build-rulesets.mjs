// Generates extension/rules/*.json (static DNR rulesets bundled with the extension).
// These give immediate protection on install before any filter list downloads,
// and keep working if list downloads fail. Hand-curated from well-known
// ad/tracker infrastructure — kept small and conservative on purpose.
// Run:  node tools/build-rulesets.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'extension', 'rules');
mkdirSync(root, { recursive: true });

const ALL = ['main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket', 'other'];

export const AD_DOMAINS = `doubleclick.net googlesyndication.com googleadservices.com adservice.google.com googletagservices.com 2mdn.net
adnxs.com adnxs-simple.com adsrvr.org amazon-adsystem.com criteo.com criteo.net pubmatic.com rubiconproject.com openx.net
casalemedia.com indexww.com taboola.com outbrain.com outbrainimg.com revcontent.com mgid.com zergnet.com adroll.com bidswitch.net
3lift.com triplelift.com sharethrough.com 33across.com lijit.com sovrn.com gumgum.com teads.tv smartadserver.com adform.net
yieldmo.com spotxchange.com spotx.tv springserve.com contextweb.com advertising.com serving-sys.com flashtalking.com
innovid.com tremorhub.com adsafeprotected.com doubleverify.com moatads.com propellerads.com popads.net popcash.net adcash.com
exoclick.com exosrv.com juicyads.com trafficjunky.net hilltopads.net adsterra.com a-ads.com bidvertiser.com infolinks.com
buysellads.com carbonads.com carbonads.net adzerk.net kargo.com undertone.com adblade.com nativo.com ntv.io adition.com smaato.net
zedo.com servedbyadbutler.com clickadu.com adhese.com improvedigital.com 360yield.com emxdgt.com yieldlab.net stickyadstv.com
fwmrm.net media.net adsymptotic.com onclickads.net adskeeper.com ad-maven.com admaven.com richaudience.com seedtag.com
connatix.com primis.tech vidoomy.com aniview.com adkernel.com adtelligent.com sonobi.com rhythmone.com districtm.io
openwebmp.com yieldoptimizer.com adscale.de ligatus.com plista.com mediavine.com adthrive.com ezoic.net ezodn.com
admixer.net adriver.ru an.yandex.ru adfox.ru yieldbird.com adocean.pl pubmine.com adsco.re popmyads.com adtng.com
trafficstars.com tsyndicate.com realsrv.com adxpansion.com magsrv.com`.split(/\s+/).filter(Boolean);

export const TRACKER_DOMAINS = `google-analytics.com analytics.google.com scorecardresearch.com quantserve.com quantcount.com hotjar.com hotjar.io
mouseflow.com fullstory.com crazyegg.com clarity.ms chartbeat.com chartbeat.net heapanalytics.com krxd.net bluekai.com demdex.net
everesttech.net omtrdc.net 2o7.net imrworldwide.com exelator.com rlcdn.com bat.bing.com px.ads.linkedin.com analytics.tiktok.com
analytics.twitter.com ads-twitter.com ct.pinterest.com tr.snapchat.com siteimproveanalytics.com statcounter.com histats.com
mc.yandex.ru mc.yandex.com top-fwz1.mail.ru counter.yadro.ru hm.baidu.com cnzz.com bounceexchange.com bouncex.net permutive.com
permutive.app tapad.com id5-sync.com crwdcntrl.net agkn.com mathtag.com eyeota.net getclicky.com woopra.com gemius.pl
webtrendslive.com mookie1.com tynt.com dotomi.com adsymptotic.com trk.kissmetrics.io luckyorange.com luckyorange.net
inspectlet.com smartlook.com sessioncam.com contentsquare.net decibelinsight.net quantummetric.com glassboxdigital.io
hs-analytics.net hsadspixel.net snap.licdn.com cdn.mxpnl.com
`.split(/\s+/).filter(Boolean);

export const TRACKER_STRICT_DOMAINS = `googletagmanager.com mixpanel.com mxpnl.com segment.io api.segment.io cdn.segment.com amplitude.com
api.amplitude.com cdn.amplitude.com nr-data.net js-agent.newrelic.com tags.tiqcdn.com assets.adobedtm.com ensighten.com
addthis.com addthisedge.com sharethis.com onesignal.com cdn.onesignal.com pushengage.com pushcrew.com subscribers.com
webpushr.com pushowl.com fpjs.io fpcdn.io openfpcdn.io
clicktale.net`.split(/\s+/).filter(Boolean);

// Cryptominers + well-known malware/scam infrastructure. URLhaus/phishing lists
// add thousands more at runtime.
export const THREAT_DOMAINS = `coinhive.com coin-hive.com authedmine.com crypto-loot.com cryptoloot.pro coinimp.com webminepool.com jsecoin.com
minero.cc ppoi.org monerominer.rocks webmine.cz cryptonoter.com coinerra.com minemytraffic.com hashing.win
2giga.link coinpot.co coin-have.com freecontent.bid`.split(/\s+/).filter(Boolean);

const TRACKING_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id', 'utm_name',
  'fbclid', 'gclid', 'dclid', 'gbraid', 'wbraid', 'msclkid', 'mc_eid', '_hsenc', '_hsmi', 'igshid', 'yclid', 'twclid',
  'ttclid', 'oly_enc_id', 'oly_anon_id', 'vero_id', 'mkt_tok', '__s', 'ck_subscriber_id', 'srsltid'];

let id = 1;
const rule = (priority, action, condition) => ({ id: id++, priority, action, condition });

function write(name, rules) {
  writeFileSync(join(root, name + '.json'), JSON.stringify(rules, null, 1));
  console.log(name, rules.length, 'rules');
}

id = 1; write('ads', [rule(1, { type: 'block' }, { requestDomains: AD_DOMAINS, domainType: 'thirdParty' })]);
id = 1; write('trackers', [
  rule(1, { type: 'block' }, { requestDomains: TRACKER_DOMAINS, domainType: 'thirdParty' }),
  rule(1, { type: 'block' }, { urlFilter: '||connect.facebook.net^*/fbevents.js', domainType: 'thirdParty' }),
  rule(1, { type: 'block' }, { urlFilter: '||facebook.com/tr/', domainType: 'thirdParty' }),
  rule(1, { type: 'block' }, { urlFilter: '||facebook.com/tr?', domainType: 'thirdParty' }),
  rule(1, { type: 'block' }, { urlFilter: '||sc-static.net/scevent.min.js', domainType: 'thirdParty' }),
  rule(1, { type: 'block' }, { urlFilter: '||google.com/pagead/', domainType: 'thirdParty' }),
  rule(1, { type: 'block' }, { urlFilter: '||google.com/ads/', domainType: 'thirdParty' }),
]);
id = 1; write('trackers_strict', [
  rule(1, { type: 'block' }, { requestDomains: TRACKER_STRICT_DOMAINS, domainType: 'thirdParty' }),
  // hyperlink auditing (<a ping>) and sendBeacon to third parties
  rule(1, { type: 'block' }, { resourceTypes: ['ping'], domainType: 'thirdParty' }),
]);
id = 1; write('threats', [rule(10000, { type: 'block' }, { requestDomains: THREAT_DOMAINS, resourceTypes: ALL })]);
id = 1; write('youtube', [
  rule(1, { type: 'block' }, { urlFilter: '||youtube.com/api/stats/ads', resourceTypes: ['xmlhttprequest', 'ping', 'image', 'other'] }),
  rule(1, { type: 'block' }, { urlFilter: '||youtube.com/pagead/', resourceTypes: ['xmlhttprequest', 'ping', 'image', 'script', 'sub_frame', 'other'] }),
  rule(1, { type: 'block' }, { urlFilter: '||youtube.com/ptracking', resourceTypes: ['xmlhttprequest', 'ping', 'image', 'other'] }),
  rule(1, { type: 'block' }, { urlFilter: '||youtube.com/get_midroll_', resourceTypes: ['xmlhttprequest', 'other'] }),
  rule(1, { type: 'block' }, { urlFilter: '||youtube.com/api/stats/qoe?*adformat', resourceTypes: ['xmlhttprequest', 'ping', 'other'] }),
  rule(1, { type: 'block' }, { urlFilter: '||youtube.com/pcs/activeview', resourceTypes: ['xmlhttprequest', 'ping', 'image', 'other'] }),
  rule(1, { type: 'block' }, { urlFilter: '||doubleclick.net^', initiatorDomains: ['youtube.com'] }),
]);
// One urlFilter rule per parameter (a single combined regex exceeds Chrome's RE2 memory limit).
id = 1; write('url_cleaning', TRACKING_PARAMS.flatMap((p) => ['?', '&'].map((sep) => rule(1, { type: 'redirect', redirect: { transform: { queryTransform: { removeParams: [p] } } } }, { resourceTypes: ['main_frame'], urlFilter: sep + p + '=' }))));
id = 1; write('tracker_cookies', [
  rule(1, { type: 'modifyHeaders', requestHeaders: [{ header: 'cookie', operation: 'remove' }], responseHeaders: [{ header: 'set-cookie', operation: 'remove' }] },
    { requestDomains: [...TRACKER_DOMAINS, ...AD_DOMAINS], domainType: 'thirdParty' }),
]);

// Also export the domain sets for the background's classification index.
writeFileSync(join(root, '..', 'src', 'shared', 'bundled-domains.js'),
  '// AUTO-GENERATED by tools/build-rulesets.mjs — do not edit.\n' +
  `export const AD_DOMAINS = ${JSON.stringify(AD_DOMAINS)};\n` +
  `export const TRACKER_DOMAINS = ${JSON.stringify([...TRACKER_DOMAINS, ...TRACKER_STRICT_DOMAINS])};\n` +
  `export const THREAT_DOMAINS = ${JSON.stringify(THREAT_DOMAINS)};\n`);
console.log('bundled-domains.js written');
