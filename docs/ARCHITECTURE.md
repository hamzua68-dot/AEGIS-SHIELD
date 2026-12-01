# Architecture

## Design principles

1. **Chrome does the blocking.** Network filtering is entirely `declarativeNetRequest`. The extension never sits in the request path, so filtering doesn't slow pages down.
2. **Lists are data, never code.** Filters are parsed into JSON. Scriptlets are bundled functions that lists can only refer to by name. Raw-JS filters (`#%#code`) and CSS injection (`{}` in selectors) are rejected.
3. **Conservative conversion.** A filter with an option Aegis can't honour exactly is skipped (and counted), never widened into a broader rule.
4. **Evidence before action.** Smart Detection hides something on its own only when confidence is high, risk is low and the mode allows it. Everything else becomes a reviewable suggestion.
5. **Local-first.** All state is in `chrome.storage.local` or `chrome.storage.session`.

## Modules

```
                         ┌───────────────────── service worker (src/background) ─────────────────────┐
 popup / dashboard ──api──▶ sw.js (events + API) ─┬─ network.js   settings → DNR rulesets + dynamic rules
 (ui/)                    │                       ├─ lists.js     catalog, download, validate, compile, schedule
                          │                       ├─ cosmetic.js  CosmeticIndex build + insertCSS
                          │                       ├─ custom.js    user rules, temporary rules, undo history
                          │                       ├─ knowledge.js domain → ad/tracker/threat index
                          │                       ├─ smart.js     scoring, suggestions, Find Missing Filters, learning
                          │                       ├─ scanner.js   page + request analysis → findings/actions
                          │                       ├─ threats.js   warning page, pop-ups, redirect chains
                          │                       ├─ activity.js  per-tab activity, statistics, badge
                          │                       ├─ scriptlets.js bundled scriptlets + MAIN-world registration
                          │                       └─ state.js     storage helpers, settings, site entries
 content scripts ─msg────▶ cs:init / cs:tokens / cs:candidates / cs:hidden / picker:*
 (src/content)
   signals.js   feature extraction, selector generation, overlay & fake-download detection
   content.js   token survey, hidden-element counting, Smart Detection passes, YouTube fallback
   picker.js    Report-a-missed-ad UI (closed shadow DOM)
   main/*.js    MAIN-world: youtube (JSON pruning), popup-guard, notifications, autoplay

 src/shared (pure, unit-tested): filter-parser, dnr-builder, cosmetic-index, domains, smart-engine, catalog, constants
```

## Rule priorities

| Priority | Rules |
|---|---|
| 1 | list block |
| 2 | list `@@` allow |
| 3 | list `$important` block |
| 4 / 5 | custom block / custom allow |
| 5000 | site exception (`allowAllRequests` on the main frame) |
| 10000 | threat block (URLhaus, phishing, badware, built-in miners) → **still applies on allowed sites** |
| 15000 | "proceed anyway" session allow for one threat host |
| 20000 | global off / pause (`allowAllRequests`) |

## Dynamic rule ids and budget

The id ranges are: control rules 1–99, site rules 100–9,999, custom rules 10,000–99,999, list rules from 100,000. List rules are rebuilt only when the selected lists or their content change (tracked by a signature). The budget is Chrome's `MAX_NUMBER_OF_DYNAMIC_RULES` (30,000) minus a reserve of 1,500. Lists are processed in priority order with threat lists first. Domains are deduplicated across lists, conflicts (block vs. allow) are reported, regex rules are pre-checked with `isRegexSupported`, and if Chrome rejects a batch the bad rule is removed and the batch retried (it bisects when the error doesn't name a rule).

## Cosmetic pipeline

1. At `document_start` the content script sends `cs:init`. The worker injects host-specific selectors plus complex generic selectors with `insertCSS` (user origin).
2. The content script reports the class and id tokens it sees: the whole document first, then nodes added later and class/id attribute changes. The worker answers with the generic selectors keyed by those tokens and injects them.
3. The top frame counts the elements actually matched and reports the difference, which feeds the "hidden" statistics.

## Smart Detection pipeline

`signals.collect()` gathers candidates: iframes, standard ad markup, ad-click links, class/id names, and "Advertisement"-style labels in about 20 languages. Each candidate is climbed up to its ad-unit container (it stops at landmarks, at large areas or text, and never goes up to body). Overlays are found by sampling `elementsFromPoint`, and fake download buttons are also detected. `describe()` produces structural features and a stable selector. Selector generation prefers a stable id, then ad-like stable classes, then a few attributes, then iframe host, and finally an anchored structural path. Generated or hash-like class names are avoided.

The background scores each candidate with `smart-engine.scoreCandidate` (noisy-OR over the signals, using learned weights, multiplied by penalties). It then checks whether an existing rule already covers it, evaluates risk, and decides between auto-hide and suggestion according to the mode policy: `off`, `known` (needs evidence from a known ad network) or `high`.

## Statistics sources

- Unpacked install: `declarativeNetRequest.onRuleMatchedDebug` gives the exact rule, which maps to a ruleset or list category.
- Packed install: `webRequest.onErrorOccurred` with `net::ERR_BLOCKED_BY_CLIENT`, classified by the domain index.
- Hidden elements: counted on the page by the content script.
- Pop-ups: tabs closed by the pop-up guard, plus `window.open` calls blocked in the main world.
