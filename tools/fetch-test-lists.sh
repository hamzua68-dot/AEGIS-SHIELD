#!/bin/sh
# Downloads real filter lists used by the unit tests (not redistributed in this repo).
cd "$(dirname "$0")/../tests/fixtures/lists" || exit 1
curl -sL -o easylist.txt https://easylist.to/easylist/easylist.txt
curl -sL -o easyprivacy.txt https://easylist.to/easylist/easyprivacy.txt
curl -sL -o ubo.txt https://ublockorigin.github.io/uAssets/filters/filters.txt
curl -sL -o peterlowe.txt "https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=0&mimetype=plaintext"
curl -sL -o cookie.txt https://secure.fanboy.co.nz/fanboy-cookiemonster.txt
curl -sL -o urlhaus.txt https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains-online.txt
ls -la
