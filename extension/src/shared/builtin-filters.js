// Built-in cosmetic filters (standard filter syntax, parsed at startup).
// Hand-written and conservative: they work immediately after install, before
// any list downloads, and cover high-value targets (YouTube, search ads, CMPs).

export const BUILTIN_ADS = String.raw`
! --- Generic ad containers (only injected when the page contains the class/id) ---
##.adsbygoogle
##ins.adsbygoogle
##[id^="div-gpt-ad"]
##[id^="google_ads_iframe"]
##[id^="google_ads_frame"]
##iframe[id^="google_ads_iframe"]
##[data-google-query-id]
##[data-ad-slot]
##[data-ad-unit]
##[data-adunit]
##[data-ad-client]
##.ad-slot
##.ad-banner
##.ad-container
##.ad-wrapper
##.ad-unit
##.adunit
##.advert
##.advertisement
##.advertising
##.banner-ad
##.dfp-ad
##.gpt-ad
###ad-banner
###ad-container
##.taboola
##[id^="taboola-"]
##.trc_related_container
##.OUTBRAIN
##.ob-widget
##[id^="mgid_"]
##.mgid
##a[href^="https://ad.doubleclick.net/"]
##a[href*="googleadservices.com/pagead/aclk"]
##iframe[src*="doubleclick.net"]
##iframe[src*="googlesyndication.com"]
##iframe[src*="amazon-adsystem.com"]
##iframe[src*="adnxs.com"]
##[aria-label="Advertisement"]
##[aria-label="Sponsored"]
! --- YouTube ---
youtube.com##ytd-ad-slot-renderer
youtube.com##ytd-in-feed-ad-layout-renderer
youtube.com###masthead-ad
youtube.com##ytd-banner-promo-renderer
youtube.com##ytd-promoted-sparkles-web-renderer
youtube.com##ytd-promoted-video-renderer
youtube.com##ytd-display-ad-renderer
youtube.com##ytd-companion-slot-renderer
youtube.com##ytd-action-companion-ad-renderer
youtube.com###player-ads
youtube.com##.ytp-ad-overlay-container
youtube.com##.ytp-ad-image-overlay
youtube.com##.ytp-suggested-action-badge
youtube.com##ytd-rich-item-renderer:has(ytd-ad-slot-renderer)
youtube.com##ytd-rich-section-renderer:has(ytd-statement-banner-renderer)
youtube.com##ytd-search-pyv-renderer
youtube.com##ytd-player-legacy-desktop-watch-ads-renderer
youtube.com##ytm-promoted-sparkles-web-renderer
youtube.com##ad-slot-renderer
! --- Sponsored search results ---
google.*###tads
google.*###tadsb
google.*###bottomads
google.*##div[data-text-ad]
google.*##.commercial-unit-desktop-top
google.*##.commercial-unit-desktop-rhs
google.*##.cu-container
bing.com##li.b_ad
bing.com##.b_adBottom
bing.com##.b_adTop
duckduckgo.com##li[data-layout="ad"]
duckduckgo.com##.badge--ad
amazon.*##[data-component-type="sp-sponsored-result"]
amazon.*##.AdHolder
amazon.*##[cel_widget_id*="adplacements"]
reddit.com##shreddit-ad-post
reddit.com##shreddit-comments-page-ad
reddit.com##.promotedlink
`;

export const BUILTIN_COOKIES = String.raw`
! Known consent-management-platform containers. Hiding does NOT accept cookies.
###onetrust-banner-sdk
###onetrust-consent-sdk
###CybotCookiebotDialog
###CybotCookiebotDialogBodyUnderlay
##.qc-cmp2-container
###qc-cmp2-container
###didomi-host
##.fc-consent-root
###cookie-law-info-bar
##.cky-consent-container
##.cky-overlay
###cmplz-cookiebanner-container
##.cmplz-cookiebanner
###usercentrics-root
###usercentrics-cmp-ui
##.osano-cm-window
###truste-consent-track
##.truste_box_overlay
##[id^="sp_message_container_"]
###iubenda-cs-banner
##.cc-window.cc-banner
###cookie-notice
###moove_gdpr_cookie_info_bar
###BorlabsCookieBox
###cookiescript_injected
##.cookie-consent-banner-opt-out
`;

export const BUILTIN_ANNOYANCES = String.raw`
! Push-notification prompts and floating promo widgets
##.onesignal-slidedown-container
###onesignal-slidedown-container
###onesignal-bell-container
###webpushr-prompt-wrapper
##.pushcrew-chrome-style-notification
##.pe-prompt
##.ntfc-prompt
##.subscribe-popup
###subscribe-popup
##.newsletter-popup
###newsletter-popup
##.exit-intent-popup
`;
