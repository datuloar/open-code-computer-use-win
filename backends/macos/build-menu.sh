#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
app="${1:?Supply an absolute output path ending in .app}"
[[ "$app" == /*.app && ! -e "$app" && ! -L "$app" ]] || { echo "Choose a new absolute app path" >&2; exit 1; }
stage="$(mktemp -d "$(dirname "$app")/.ocu-build.XXXXXXXX")"
trap 'rm -rf "$stage"' EXIT
bundle="$stage/OpenCode Computer Use.app"
resources="$bundle/Contents/Resources"
mkdir -p "$bundle/Contents/MacOS"
cp backends/macos/Menu.plist "$bundle/Contents/Info.plist"
version="$(node -p "require('./package.json').version")"
plutil -replace CFBundleShortVersionString -string "$version" "$bundle/Contents/Info.plist"
plutil -replace CFBundleVersion -string "$version" "$bundle/Contents/Info.plist"
swiftc backends/macos/menu.swift -o "$bundle/Contents/MacOS/OpenCodeMenu"
node src/package-opencode.js --output-dir "$resources" >/dev/null
runtime="$resources/opencode-computer-use"
node src/package-opencode.js --check "$runtime" >/dev/null
helpers="$runtime/backends/macos"
bash "$helpers/build-tools.sh"
bash "$helpers/build.sh"
sign() {
  if [[ -n "${OCU_SIGN_IDENTITY:-}" ]]; then
    codesign --force --options runtime --timestamp --sign "$OCU_SIGN_IDENTITY" "$1"
  else
    codesign --force --sign - "$1"
  fi
}
for name in confirm input vision preview foreground "Mac Window Control.app"; do sign "$helpers/$name"; done
sign "$bundle"
codesign --verify --deep --strict "$bundle"
mv -n "$bundle" "$app"
[[ ! -d "$bundle" ]]
