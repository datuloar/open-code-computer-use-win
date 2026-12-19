#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ -n "${OCU_NOTARY_PROFILE:-}" && -z "${OCU_SIGN_IDENTITY:-}" ]]; then echo "Supply a Developer ID signing identity" >&2; exit 1; fi
out="${1:-$PWD/dist/OpenCode-Computer-Use-$(uname -m).dmg}"
[[ "$out" == /*.dmg && ! -e "$out" && ! -L "$out" ]] || { echo 'Choose a new absolute DMG path' >&2; exit 1; }
mkdir -p "$(dirname "$out")"
stage="$(mktemp -d "$(dirname "$out")/.ocu-package.XXXXXXXX")"
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/image"
app="$stage/image/OpenCode Computer Use.app"
bash backends/macos/build-menu.sh "$app"
notarize() {
  xcrun notarytool submit "$1" --keychain-profile "$OCU_NOTARY_PROFILE" --wait
  xcrun stapler staple "$2"
  xcrun stapler validate "$2"
}
if [[ -n "${OCU_NOTARY_PROFILE:-}" ]]; then
  ditto -c -k --keepParent "$app" "$stage/app.zip"
  notarize "$stage/app.zip" "$app"
fi
image="$stage/release.dmg"
hdiutil create -quiet -fs HFS+ -format UDZO -volname 'OpenCode Computer Use' -srcfolder "$stage/image" "$image"
if [[ -n "${OCU_SIGN_IDENTITY:-}" ]]; then codesign --timestamp --sign "$OCU_SIGN_IDENTITY" "$image"; fi
if [[ -n "${OCU_NOTARY_PROFILE:-}" ]]; then notarize "$image" "$image"; fi
hdiutil verify -quiet "$image"
mv -n "$image" "$out"
[[ ! -e "$image" ]]
shasum -a 256 "$out"
