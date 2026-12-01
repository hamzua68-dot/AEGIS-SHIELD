# Known limitations

These are documented rather than hidden. Each one comes either from Chrome's Manifest V3 platform or from a deliberate safety choice.

| Limitation | Why | What Aegis does instead |
|---|---|---|
| **30,000 dynamic rules** | A Chrome platform limit. | Compresses domain filters into `requestDomains` rules, removes duplicates across lists, and fills the budget in priority order (security first). The Filter Lists page reports how much was left out. Standard and Advanced fit completely; Maximum does not. |
| **No procedural cosmetic filters** (`:has-text`, `:upward`, `:xpath`, `:matches-css`, `:remove`, `:style`) | Implementing them means running list-controlled logic on every page. | Skipped and counted. Native CSS `:has()` is supported. Smart Detection covers many of the cases these filters exist for. |
| **No `$redirect`, `$removeparam` (from lists), `$csp`, `$replace`, HTML filtering** | Not expressible safely with DNR, or would need many "unsafe" rules (limit 5,000). | Skipped instead of converted to plain blocks, because plain blocking where a list asked for a redirect tends to break sites. A fixed set of 27 tracking parameters is removed by a bundled ruleset. |
| **Regex rules** | Chrome caps regex rules at 1,000 and limits how much memory each may use. | Each regex is pre-checked with `isRegexSupported`, and at most 400 come from lists. |
| **`$popup` filters** | DNR can't tell a pop-up apart from a normal navigation. | Pure-domain `$popup` filters feed the pop-up guard, which closes the opened tab. They are never turned into main-frame blocks. |
| **YouTube** | YouTube changes frequently, detects ad blockers, and sometimes stitches ads into the video stream on the server. | Player-data pruning, endpoint blocking, ad-renderer hiding, and a skip/fast-forward fallback. Server-side inserted ads can't be removed reliably by any extension. |
| **Script timing** | Scriptlets from lists are injected at `webNavigation.onCommitted`. | Built-in main-world scripts (YouTube, pop-up guard, notifications, autoplay) are registered for `document_start`, so they run first. List-provided scriptlets can occasionally lose the race. |
| **Brief flash of hidden content** | CSS is injected after a round trip to the worker. | Selectors for the specific host are injected at `document_start`; generic selectors follow within about 100 ms. |
| **Statistics in packed installs** | Chrome reports *which* rule matched only to unpacked extensions. | Blocked requests are classified by domain. A request blocked by another extension can be counted too. |
| **Cross-origin frames** | Content scripts can't inspect the content of other sites' frames from the parent page. | The frame's host, size and container are analysed instead. |
| **Cookie banners** | Hiding a banner is not the same as rejecting cookies. | Hidden only in Advanced and Maximum, and labelled clearly. Aegis can't change Chrome's own cookie settings. |
| **Pop-up guard** | It infers whether a `window.open` call was intended from the element you clicked. | A `window.open` to another site is allowed only when the click was on a link, button or other control. Rare legitimate pop-ups opened from plain page areas may be blocked; turn the guard off for that site in Protection → Custom, or add a site exception. |
| **Sponsored results** | Every site marks them differently. | Built-in rules for Google, Bing, DuckDuckGo, Amazon and Reddit; elsewhere, lists and Smart Detection. |
| **Find Missing Filters "search"** | Sending page details to an online search would leak your browsing. | Searches the lists cached on the device, and can download the remaining catalog lists in full and search them too. |
