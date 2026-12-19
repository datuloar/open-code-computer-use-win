#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
app="$HOME/Applications/OpenCode Computer Use.app"
[[ -d "$app" && ! -L "$app" ]] || { echo 'No local app. Use Disconnect in the installed copy.' >&2; exit 1; }
codesign --verify --deep --strict -R='identifier "win.opencode.computer-use.menu"' "$app"
node "$app/Contents/Resources/opencode-computer-use/src/mac-setup.js" uninstall
dest="$(mktemp -d "$HOME/Applications/.ocu-removed.XXXXXXXX")"
mv "$app" "$dest/"
echo "App preserved for recovery at $dest"
