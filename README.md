# Aegis Shield

A private, intelligent ad, tracker and malware blocker for Chrome (Manifest V3).

Aegis Shield blocks ads and trackers with trusted community filter lists, which Chrome enforces natively. On top of that, **Smart Detection** looks at the live page to find ads that no list covers yet. It explains each finding, proposes a rule and checks how likely that rule is to break the site. It only acts on its own when the evidence is strong; everything else waits for your approval. All of this runs on your device. There is no account and no telemetry.

![Popup](docs/screenshots/popup-dark.png)

## Install (Developer Mode)

1. Open `chrome://extensions` in Chrome 121 or newer.
2. Turn on **Developer mode** (top-right switch).
3. Click **Load unpacked** and select the `extension/` folder.
4. Pin the shield icon from the puzzle-piece menu.

Standard Protection turns on right away. Built-in rules protect you immediately while the recommended filter lists (EasyList, EasyPrivacy, Peter Lowe's list, URLhaus) download in the background, which usually takes 5–10 seconds. A welcome page opens once.

> Installing it unpacked has one advantage: Chrome then reports exactly which rule blocked each request (`declarativeNetRequestFeedback` debug events), so the statistics are rule-accurate.

## What it does

| Area | What is implemented |
|---|---|
| **Network blocking** | `declarativeNetRequest` static rulesets (built-in) plus dynamic rules compiled from filter lists. Domain filters are compressed into `requestDomains` rules: EasyList's ~45k domain filters fit in about 50 Chrome rules. |
| **Cosmetic filtering** | Element hiding via `scripting.insertCSS` (user origin, so pages can't override it). Generic selectors are sent only when the page contains the matching class or id. A MutationObserver handles content loaded later and single-page apps. |
| **Scriptlets** | Bundled functions (set-constant, abort-on-property-read/write, abort-current-script, prevent-addEventListener/setTimeout/setInterval/window-open, json-prune, remove-attr). Lists can only *name* these functions and pass string arguments. |
| **YouTube** | Removes ad fields (`adPlacements`, `playerAds`, `adSlots`) from player data before the player reads it. Blocks ad and telemetry endpoints, hides ad renderers, and as a fallback clicks Skip or fast-forwards the ad. |
| **Smart Detection** | Extracts page structure (sizes, class/id names, referenced hosts, "Advertisement" labels, overlays, fake download buttons, click-hijack layers). Scores it with a noisy-OR model with penalties for real content. Confidence is high, medium or low, and every finding comes with reasons. |
| **Find Missing Filters** | For a reported or detected element it checks your active rules, then searches every trusted list cached on the device, including disabled ones, and tests those selectors against the real element. If nothing fits, it generates a selector and rates its risk. It can also download more catalog lists and search them (whole lists are downloaded; nothing about the page is sent). |
| **Local learning** | Approving or rejecting a finding moves that signal's weight between 0.5× and 1.5×. Rejected rules are never proposed again. A host you confirm as an ad source on 2 or more different sites becomes a "discovered pattern" proposal. Sites are stored as salted hashes. |
| **Report a missed ad** | An element picker (↑/↓ to resize the selection, Esc to cancel). It shows an analysis, existing matching rules, an editable rule with a live match count, a risk rating, Preview, optional host blocking, Save, and an 8-second Undo. |
| **Website Scanner** | Combines the tab's observed requests with page analysis. Gives blocked vs. unblocked counts, known trackers not blocked in your current mode, unlisted tracking-style hosts, suspicious scripts, unblocked ads, overlays, redirect chains and autoplay. Each finding has actions: block, block on this site, hide, send to review, ignore, undo. Scan history is kept. |
| **Security** | URLhaus, phishing and badware lists, plus built-in cryptominer blocking at priority 10000, so it still applies on sites you've allowed. Blocked pages show a warning with "proceed anyway", which allows that site until the browser restarts. Pop-up/pop-under guard and redirect-chain detection are included. |
| **Annoyances** | Cookie consent pop-ups (built-in rules for common consent platforms plus EasyList Cookie), newsletter and push prompts, notification-permission prompts, and autoplay with sound. |
| **Privacy** | Tracker lists, strict tracker/tag-manager set, third-party ping/beacon blocking, tracking-parameter stripping (27 parameters) and cookie stripping for trackers. |
| **Modes** | Standard (default), Advanced, Maximum, Custom. Each mode is a preset of feature switches and filter lists; see the Protection page. |
| **Compatibility** | Per-site off / element hiding off / network blocking off, either permanent or for 1 hour. There's a guided "Site broken?" fix-it flow, restore-default-filtering, undo for recent rules, and a copyable troubleshooting report that never leaves the device unless you paste it somewhere. |
| **Custom rules** | Quick-rule builder, an advanced editor with live validation and plain-language explanations, temporary rules, import/export, edit/disable/delete, and undo history. |
| **Statistics** | Ads, trackers, threats, hidden elements, pop-ups, cleaned links and stripped cookies; daily charts (7/14/30/90 days) with a table view; week-over-week change; per-site breakdown (optional). Network blocks and cosmetic hides are always labelled separately. |

## Protection modes

| | Standard | Advanced | Maximum |
|---|---|---|---|
| Lists | EasyList, EasyPrivacy, Peter Lowe, URLhaus | + uBlock filters, uBlock Privacy, EasyList Cookie | + Phishing, AdGuard Base, AdGuard Tracking, AdGuard Cookie |
| Cookie banners / newsletter overlays | – | hidden | hidden |
| Tag managers, beacons, tracking params | – | blocked / stripped | blocked / stripped |
| Tracker cookies | – | – | stripped |
| Smart auto-hide | only with known-ad-network evidence | any high-confidence finding | any high-confidence finding |
| Autoplay with sound | – | – | stopped |

In Maximum mode the selected lists are larger than Chrome's 30,000-rule limit. Aegis fills the budget in priority order (security lists first), removes duplicates (about 84,000 in testing), and the Filter Lists page shows how much was left out.

## Permissions

See Dashboard → About for the in-app explanation. In short:

- `declarativeNetRequest` (+`Feedback`): Chrome performs the blocking; feedback is used only to attribute statistics.
- `scripting`, `<all_urls>`: needed to hide ads on any site. Every content blocker needs these.
- `webRequest` (observe only), `webNavigation`, `tabs`: Website Scanner, pop-up and redirect protection, the current site in the popup.
- `storage`, `unlimitedStorage`, `alarms`: local settings and lists, scheduled updates.

## Privacy

The only network requests Aegis makes are downloads of the filter lists you enable, straight from their publishers. It sends no telemetry and no analytics, uses no remote code, and doesn't connect to any AI service. Page analysis is done locally. Request URLs are kept only in session memory, for the Scanner, and are cleared when the browser closes.

## Testing

```powershell
sh run-tests.sh
```

- **Unit tests** (`tests/unit/`, 21 tests): parser, DNR conversion validity, cosmetic index, domain logic, Smart Detection scoring, risk and learning, plus full parses of the real EasyList, EasyPrivacy, uBO, Peter Lowe, EasyList Cookie and URLhaus lists.
- **End-to-end tests** (`tests/e2e/run.mjs`, 44 tests): launch real Google Chrome, load the extension with the DevTools protocol (`Extensions.loadUnpacked`, which works on Chrome 137+), serve controlled fixture pages and map test hostnames to localhost. They cover network and cosmetic blocking, dynamic ads, statistics accuracy, Smart Detection suggest/approve, the scanner, Find Missing Filters, the picker, custom rules plus undo, temporary rules, site exceptions, malware protection staying on for allowed sites, pause/resume, the dangerous-site warning page, pop-under blocking, YouTube ad-data pruning, all modes (including Maximum against the real rule limit), custom list URLs, tracking-parameter removal, every dashboard page, the popup in both themes, and checks for uncaught errors.

Add `--headed` to watch the browser and `--shots` to refresh `docs/screenshots/`. See [docs/TESTING.md](docs/TESTING.md).

## Known limitations

See [docs/LIMITATIONS.md](docs/LIMITATIONS.md). In short: Manifest V3 can't run uBlock Origin's procedural filters, `$redirect`, `$csp`, `$removeparam` from lists, or HTML filtering. Those filters are skipped and counted per list. YouTube ad blocking is best-effort. Chrome's 30,000 dynamic-rule limit caps very large list combinations.

## Project layout

```
extension/            the extension (load this folder)
  manifest.json
  rules/              static DNR rulesets (generated by tools/build-rulesets.mjs)
  src/background/     service worker modules (network, cosmetic, lists, smart, scanner, threats, …)
  src/content/        content scripts: signals (feature extraction), content, picker, main-world scripts
  src/shared/         pure modules shared by background + tests (parser, DNR builder, indexes, scoring)
  ui/                 popup, dashboard (12 pages), warning page, design system
docs/                 architecture, testing, limitations, screenshots
tests/                unit + end-to-end tests and fixtures
tools/                ruleset/icon generators, test-list fetcher
```

Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## License

Aegis Shield's code is released under the [MIT License](LICENSE). Filter lists are not part of this repository: the extension downloads them from their publishers at runtime, and each list keeps its own license (listed on the dashboard's About page).
