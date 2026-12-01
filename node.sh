#!/bin/sh
# Runs Node.js: uses `node` if installed, otherwise VS Code's bundled Electron runtime.
if command -v node >/dev/null 2>&1; then exec node "$@"; fi
for c in "$VSCODE_EXE" "$LOCALAPPDATA/Programs/Microsoft VS Code/Code.exe" "$HOME/Downloads/Microsoft VS Code/Code.exe" "/c/Program Files/Microsoft VS Code/Code.exe"; do
  [ -n "$c" ] && [ -f "$c" ] && ELECTRON_RUN_AS_NODE=1 exec "$c" "$@"
done
echo "Node.js not found. Install Node 20+ or set VSCODE_EXE to Code.exe." >&2; exit 1
