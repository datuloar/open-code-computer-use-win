#!/bin/bash
set -eu
cd "$(dirname "$0")"
app='Mac Window Control.app'
mkdir -p "$app/Contents/"{MacOS,Resources}
cp Info.plist "$app/Contents/"
install -m 755 launcher.sh "$app/Contents/Resources/launcher.sh"
swiftc main.swift -o "$app/Contents/MacOS/MacWindowControl"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
