// Shared constants for background + UI (ES module).

export const PRODUCT = 'Aegis Shield';

/** DNR priorities. Higher wins. See docs/ARCHITECTURE.md#priorities */
export const PRIORITY = {
  LIST_BLOCK: 1,
  LIST_ALLOW: 2,
  LIST_IMPORTANT: 3,
  CUSTOM_BLOCK: 4,
  CUSTOM_ALLOW: 5,
  SITE_ALLOW: 5000,
  THREAT_BLOCK: 10000,
  THREAT_PROCEED: 15000,
  GLOBAL_OFF: 20000,
};

/** Dynamic rule id ranges (ids are just labels; the count limit is separate). */
export const RULE_ID = {
  GLOBAL_OFF: 1,
  SITE_START: 100, SITE_END: 9999,
  CUSTOM_START: 10000, CUSTOM_END: 99999,
  LIST_START: 100000,
};

/** Static rulesets declared in manifest.json, with their categories. */
export const RULESETS = {
  ads: { category: 'ad', label: 'Core ad networks' },
  trackers: { category: 'tracker', label: 'Core trackers' },
  trackers_strict: { category: 'tracker', label: 'Strict trackers & tag managers' },
  threats: { category: 'threat', label: 'Cryptominers & malware hosts' },
  youtube: { category: 'ad', label: 'YouTube ad endpoints' },
  url_cleaning: { category: 'clean', label: 'Tracking-parameter removal' },
  tracker_cookies: { category: 'cookie', label: 'Strip tracker cookies' },
};

/**
 * Feature switches. A protection mode is just a preset of these.
 * Every key here is consumed somewhere in the engine.
 */
export const FEATURE_INFO = {
  networkAds:        { label: 'Block ad requests', group: 'Ads' },
  cosmetic:          { label: 'Hide ad placeholders on pages', group: 'Ads' },
  youtube:           { label: 'YouTube & video ad filtering', group: 'Ads' },
  trackers:          { label: 'Block known trackers', group: 'Privacy' },
  trackersStrict:    { label: 'Block tag managers, analytics & beacons (stricter)', group: 'Privacy' },
  urlCleaning:       { label: 'Remove tracking parameters from links', group: 'Privacy' },
  trackerCookies:    { label: 'Strip cookies from tracker requests', group: 'Privacy' },
  threats:           { label: 'Malware, phishing & cryptominer protection', group: 'Security' },
  popupGuard:        { label: 'Block pop-ups & pop-unders', group: 'Annoyances' },
  cookieNotices:     { label: 'Hide cookie consent pop-ups', group: 'Annoyances' },
  annoyances:        { label: 'Hide newsletter overlays & push prompts', group: 'Annoyances' },
  notificationPrompts:{ label: 'Silence website notification requests', group: 'Annoyances' },
  stopAutoplay:      { label: 'Stop videos that autoplay with sound', group: 'Annoyances' },
  smartAuto:         { label: 'Smart Detection auto-hides high-confidence ads', group: 'Smart' },
};

export const MODES = {
  standard: {
    label: 'Standard',
    tagline: 'Strong protection, maximum compatibility',
    description: 'Blocks ads, known trackers and dangerous sites using well-tested lists. Designed to never get in your way.',
    features: { networkAds: true, cosmetic: true, youtube: true, trackers: true, trackersStrict: false, urlCleaning: false,
      trackerCookies: false, threats: true, popupGuard: true, cookieNotices: false, annoyances: false,
      notificationPrompts: false, stopAutoplay: false, smartAuto: 'known' },
    lists: ['easylist', 'easyprivacy', 'peterlowe', 'urlhaus'],
  },
  advanced: {
    label: 'Advanced',
    tagline: 'More lists, stronger privacy, fewer annoyances',
    description: 'Adds uBlock filters, removes cookie banners and newsletter pop-ups, blocks tag managers and cleans tracking links. Rarely, a site may need an exception.',
    features: { networkAds: true, cosmetic: true, youtube: true, trackers: true, trackersStrict: true, urlCleaning: true,
      trackerCookies: false, threats: true, popupGuard: true, cookieNotices: true, annoyances: true,
      notificationPrompts: true, stopAutoplay: false, smartAuto: 'high' },
    lists: ['easylist', 'easyprivacy', 'peterlowe', 'urlhaus', 'ubo-filters', 'ubo-privacy', 'easylist-cookie'],
  },
  maximum: {
    label: 'Maximum',
    tagline: 'Strongest filtering — some sites may break',
    description: 'Everything in Advanced plus AdGuard lists, phishing protection, cookie stripping for trackers and autoplay blocking. Expect to add exceptions occasionally.',
    features: { networkAds: true, cosmetic: true, youtube: true, trackers: true, trackersStrict: true, urlCleaning: true,
      trackerCookies: true, threats: true, popupGuard: true, cookieNotices: true, annoyances: true,
      notificationPrompts: true, stopAutoplay: true, smartAuto: 'high' },
    lists: ['easylist', 'easyprivacy', 'peterlowe', 'urlhaus', 'phishing', 'ubo-filters', 'ubo-privacy', 'easylist-cookie',
      'adguard-base', 'adguard-tracking', 'adguard-annoyances'],
  },
  custom: {
    label: 'Custom',
    tagline: 'You choose every switch',
    description: 'Start from any preset and turn individual protections and filter lists on or off.',
    features: null, // taken from settings.custom.features
    lists: null,    // taken from per-list enabled flags
  },
};

export const DEFAULT_SETTINGS = {
  enabled: true,
  pausedUntil: 0,          // ms timestamp, -1 = until browser restart
  mode: 'standard',
  custom: { features: { ...MODES.standard.features }, lists: [...MODES.standard.lists] },
  theme: 'dark',           // dark | light | system
  badge: true,
  smartDetection: true,
  autoUpdate: true,
  updateIntervalHours: 24,
  keepSiteStats: true,
  notifyImportant: true,
  ruleBudget: 0,           // 0 = auto (use Chrome's limit minus headroom)
};

export const CATEGORY_LABEL = { ad: 'Ads', tracker: 'Trackers', threat: 'Threats', clean: 'Links cleaned', cookie: 'Cookies stripped' };

/** Hosts that are almost never ads and whose blocking breaks sites. Used for risk scoring. */
export const ESSENTIAL_HOSTS = [
  'googleapis.com', 'gstatic.com', 'cloudflare.com', 'cdnjs.cloudflare.com', 'jsdelivr.net', 'unpkg.com',
  'jquery.com', 'bootstrapcdn.com', 'cloudfront.net', 'akamaihd.net', 'akamaized.net', 'fastly.net', 'fastly.com',
  'recaptcha.net', 'hcaptcha.com', 'stripe.com', 'paypal.com', 'paypalobjects.com', 'braintreegateway.com',
  'ytimg.com', 'youtube.com', 'youtube-nocookie.com', 'googlevideo.com', 'vimeo.com', 'vimeocdn.com',
  'twimg.com', 'fbcdn.net', 'wp.com', 'wordpress.com', 'shopify.com', 'shopifycdn.com', 'github.com',
  'githubusercontent.com', 'microsoft.com', 'live.com', 'apple.com', 'icloud.com', 'gravatar.com',
  'typekit.net', 'fontawesome.com', 'auth0.com', 'okta.com', 'google.com', 'accounts.google.com',
];
