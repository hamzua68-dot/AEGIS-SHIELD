// Trusted filter-list catalog. Lists are downloaded at runtime from their
// official publishers onto the user's machine (never redistributed by us),
// parsed as *data* and converted to declarativeNetRequest rules + CSS.
// Nothing in a list is ever executed as code.

export const CATALOG = [
  {
    id: 'easylist', name: 'EasyList', category: 'ad', priority: 1,
    url: 'https://easylist.to/easylist/easylist.txt',
    homepage: 'https://easylist.to/', license: 'GPLv3 / CC BY-SA 3.0',
    description: 'The primary international ad-blocking list.',
  },
  {
    id: 'easyprivacy', name: 'EasyPrivacy', category: 'tracker', priority: 2,
    url: 'https://easylist.to/easylist/easyprivacy.txt',
    homepage: 'https://easylist.to/', license: 'GPLv3 / CC BY-SA 3.0',
    description: 'Removes tracking scripts, pixels and analytics beacons.',
  },
  {
    id: 'peterlowe', name: "Peter Lowe's Ad and tracking server list", category: 'ad', priority: 3,
    url: 'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=0&mimetype=plaintext',
    homepage: 'https://pgl.yoyo.org/adservers/', license: 'McRae GPL (free for personal use)',
    description: 'A compact, conservative list of ad and tracking servers.',
  },
  {
    id: 'urlhaus', name: 'Online Malicious Domains (URLhaus)', category: 'threat', priority: 0,
    url: 'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains-online.txt',
    homepage: 'https://gitlab.com/malware-filter/urlhaus-filter', license: 'CC0 / MIT (abuse.ch URLhaus data)',
    description: 'Domains currently distributing malware, from abuse.ch URLhaus. Updated every 12 hours.',
  },
  {
    id: 'phishing', name: 'Phishing URL Blocklist', category: 'threat', priority: 0,
    url: 'https://malware-filter.gitlab.io/malware-filter/phishing-filter-domains.txt',
    homepage: 'https://gitlab.com/malware-filter/phishing-filter', license: 'CC0 / MIT (OpenPhish, IPThreat, PhishTank data)',
    description: 'Known phishing domains from several community and commercial feeds.',
  },
  {
    id: 'ubo-filters', name: 'uBlock filters', category: 'ad', priority: 4,
    url: 'https://ublockorigin.github.io/uAssets/filters/filters.txt',
    homepage: 'https://github.com/uBlockOrigin/uAssets', license: 'GPLv3',
    description: 'Fixes and extra filters maintained by the uBlock Origin team (includes anti-adblock and video-ad fixes).',
  },
  {
    id: 'ubo-privacy', name: 'uBlock filters – Privacy', category: 'tracker', priority: 5,
    url: 'https://ublockorigin.github.io/uAssets/filters/privacy.txt',
    homepage: 'https://github.com/uBlockOrigin/uAssets', license: 'GPLv3',
    description: 'Additional privacy filters from the uBlock Origin team.',
  },
  {
    id: 'ubo-badware', name: 'uBlock filters – Badware risks', category: 'threat', priority: 0,
    url: 'https://ublockorigin.github.io/uAssets/filters/badware.txt',
    homepage: 'https://github.com/uBlockOrigin/uAssets', license: 'GPLv3',
    description: 'Sites known to push fake downloads, scareware and deceptive installers.',
  },
  {
    id: 'easylist-cookie', name: 'EasyList Cookie List', category: 'annoyance', priority: 6,
    url: 'https://secure.fanboy.co.nz/fanboy-cookiemonster.txt',
    homepage: 'https://easylist.to/', license: 'GPLv3 / CC BY-SA 3.0',
    description: 'Hides cookie consent notices. Hiding a notice does not accept cookies.',
  },
  {
    id: 'fanboy-annoyance', name: "Fanboy's Annoyance List", category: 'annoyance', priority: 7,
    url: 'https://secure.fanboy.co.nz/fanboy-annoyance.txt',
    homepage: 'https://easylist.to/', license: 'GPLv3 / CC BY-SA 3.0',
    description: 'Social widgets, in-page pop-ups, newsletter boxes and other annoyances.',
  },
  {
    id: 'adguard-base', name: 'AdGuard Base filter', category: 'ad', priority: 8,
    url: 'https://filters.adtidy.org/extension/chromium/filters/2.txt',
    homepage: 'https://github.com/AdguardTeam/AdguardFilters', license: 'GPLv3',
    description: 'AdGuard’s main ad list. Large and overlaps heavily with EasyList.',
  },
  {
    id: 'adguard-tracking', name: 'AdGuard Tracking Protection', category: 'tracker', priority: 9,
    url: 'https://filters.adtidy.org/extension/chromium/filters/3.txt',
    homepage: 'https://github.com/AdguardTeam/AdguardFilters', license: 'GPLv3',
    description: 'Very large tracker list. Only part of it fits in Chrome’s rule limit alongside other lists.',
  },
  {
    id: 'adguard-annoyances', name: 'AdGuard Cookie Notices', category: 'annoyance', priority: 10,
    url: 'https://filters.adtidy.org/extension/chromium/filters/18.txt',
    homepage: 'https://github.com/AdguardTeam/AdguardFilters', license: 'GPLv3',
    description: 'AdGuard’s cookie-notice list.',
  },
];

export const CATALOG_BY_ID = Object.fromEntries(CATALOG.map((l) => [l.id, l]));
