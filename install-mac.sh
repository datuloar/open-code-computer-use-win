#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
app="$HOME/Applications/OpenCode Computer Use.app"
mkdir -p "$HOME/Applications"
if [[ ! -e "$app" ]]; then
  bash backends/macos/build-menu.sh "$app"
else
  echo 'Application exists. Use its menu to connect or uninstall before rebuilding.' >&2
  exit 1
fi
node "$app/Contents/Resources/opencode-computer-use/src/mac-setup.js" install
