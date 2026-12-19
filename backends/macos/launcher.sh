#!/bin/bash
set -eu
app="$(cd "$(dirname "$0")/../.." && pwd)"
dir=$(mktemp -d "${TMPDIR:-/tmp}/macwindowcontrol.XXXXXXXX")
cleanup() {
    if [[ -n "${reader:-}" ]]; then kill "$reader" 2>/dev/null || true; fi
    if [[ -n "${writer:-}" ]]; then kill "$writer" 2>/dev/null || true; fi
    unlink "$dir/in" 2>/dev/null || true
    unlink "$dir/out" 2>/dev/null || true
    rmdir "$dir"
}
trap cleanup EXIT
mkfifo -m 600 "$dir/in" "$dir/out"
exec 3<&0
cat <&3 >"$dir/in" &
writer=$!
cat <"$dir/out" &
reader=$!
/usr/bin/open -n -g -i "$dir/in" -o "$dir/out" "$app" --args --mcp
wait "$reader"
reader=
