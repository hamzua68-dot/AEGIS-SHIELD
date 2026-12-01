# Testing

## Requirements

- Node.js 20 or newer. On a machine without Node, `./node.sh` runs the Node runtime bundled with VS Code.
- Google Chrome. Set `CHROME_PATH` if it isn't in the standard location.
- Network access for real filter-list downloads, both during the end-to-end tests and once for the unit-test fixtures.

## Commands

```powershell
sh run-tests.sh                    # unit + end-to-end
sh tools/fetch-test-lists.sh       # refresh real lists used by unit tests
./node.sh tests/unit/engine.test.mjs
./node.sh tests/e2e/run.mjs --headed --shots
./node.sh tests/e2e/smoke.mjs      # 10-second load check
```

## How the end-to-end tests work

- Chrome 137 and newer ignore `--load-extension`. `tests/e2e/cdp.mjs` starts Chrome with `--remote-debugging-pipe --enable-unsafe-extension-debugging` and calls `Extensions.loadUnpacked`.
- A local HTTP server and an HTTPS server (self-signed test certificate, `--ignore-certificate-errors`) serve the fixtures in `tests/fixtures/site/`.
- `--host-resolver-rules` maps the test hostnames to 127.0.0.1: `news.test`, `ad.doubleclick.net`, `www.google-analytics.com`, `coinhive.com`, `popads.net`, `www.youtube.com` and a few more. If a blocked host's request reaches the server at all, the test fails.
- The tests call the service worker's API through `globalThis.__aegis`, read the page DOM, run code in the content script's isolated world with `chrome.scripting.executeScript`, and send real mouse events for the pop-under test.

## Manual test checklist (real websites)

| Feature | How to verify |
|---|---|
| Network blocking | Open a news site; the toolbar badge counts blocked requests. Dashboard → Scanner shows them. |
| Cosmetic | Ad boxes are gone and leave no empty gaps; the popup shows "elements hidden". |
| YouTube | Play several videos; ads should be absent or skipped immediately. |
| Report a missed ad | Popup → Report missed ad → click an ad → Preview → Block element → reload. Then Undo. |
| Smart Detection | Browse ad-heavy sites, then open Dashboard → Smart Detection; review and approve or reject suggestions. |
| Site broken? | Popup → Site broken? → try the steps one at a time; each can be undone. |
| Modes | Switch to Advanced: cookie banners disappear. Switch to Maximum: warning shown, lists expand. |
| Malware | Visit `http://coinhive.com/` (built-in test entry): the warning page appears. |
| Themes | Settings → Light / Dark / System. |
