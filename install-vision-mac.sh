#!/bin/bash
set -euo pipefail
umask 077
[[ "$(uname -s)" == Darwin ]] || exit 1
base="$HOME/Library/Application Support/OpenCodeComputerUse/vision"
url=https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct-GGUF/resolve/1cd86afb9a95c410a6038ab3b40d8b578c892266
check_file() {
  [[ -f "$1" && ! -L "$1" && "$(shasum -a 256 "$1" | cut -d ' ' -f 1)" == "$2" ]]
}
get_weight() {
  local dest="$base/$1" expected="$2" remote="$3"
  if check_file "$dest" "$expected"; then return; fi
  if [[ -e "$dest" || -L "$dest" || "$mode" != install ]]; then
    echo "Missing or unexpected model file: $dest" >&2
    exit 1
  fi
  tmp="$(mktemp "$base/.weight.XXXXXXXX")"
  trap 'unlink "$tmp"' EXIT
  curl --proto '=https' --proto-redir '=https' --fail --location --retry 2 -o "$tmp" "$url/$remote"
  check_file "$tmp" "$expected" || { echo 'Checksum mismatch' >&2; exit 1; }
  ln "$tmp" "$dest"
  unlink "$tmp"
  trap - EXIT
}
mode="${1:-}"
case "$mode" in
  install|serve|check|managed) ;;
  *) echo "Use install, check or serve" >&2; exit 1 ;;
esac
command -v llama-server >/dev/null || { echo 'Install llama.cpp first (brew install llama.cpp)' >&2; exit 1; }
if [[ "$mode" == install ]]; then mkdir -p "$base"; fi
get_weight model.gguf 66358cb18bb6b3b1b6675aa412c7a88ef01d228f481184d13668e5201c730a0a Qwen3VL-4B-Instruct-Q4_K_M.gguf
get_weight mmproj.gguf 256f3a43bd4205ffef48d6b92715e1e70b5b0e9aef06522584967513a9985331 mmproj-Qwen3VL-4B-Instruct-F16.gguf
if [[ "$mode" == managed ]]; then
  [[ "$2" =~ ^/private/tmp/ocu-vision-[a-zA-Z0-9]{6}/model\.sock$ ]] || exit 1
  exec llama-server -m "$base/model.gguf" --mmproj "$base/mmproj.gguf" --host "$2" --no-webui --alias opencode-vision -c 8192 -np 1 --jinja
fi
if [[ "$mode" == serve ]]; then
  exec llama-server -m "$base/model.gguf" --mmproj "$base/mmproj.gguf" --host 127.0.0.1 --port 19472 --alias opencode-vision -c 8192 -np 1 --jinja
fi
echo 'Local vision model verified.'
