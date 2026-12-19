#!/bin/bash
set -eu
cd "$(dirname "$0")"
for name in confirm input vision; do
  swiftc "$name.swift" -o "$name"
done
