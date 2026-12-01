#!/bin/sh
# Runs unit tests (Node) and end-to-end tests (real Chrome). Needs Node 20+ and Google Chrome.
# On this machine Node comes from VS Code's bundled runtime via ./node.sh; elsewhere set NODE=node.
NODE="${NODE:-./node.sh}"
cd "$(dirname "$0")"
[ -f tests/fixtures/lists/easylist.txt ] || sh tools/fetch-test-lists.sh
echo "== Unit tests"; $NODE tests/unit/engine.test.mjs || exit 1
echo "== End-to-end tests (Chrome)"; $NODE tests/e2e/run.mjs "$@"
