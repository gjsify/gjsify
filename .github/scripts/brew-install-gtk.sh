#!/usr/bin/env bash
# Install a GTK formula set from the latest Homebrew BOTTLES only. Every workflow that installs
# GTK for darwin-arm64 calls this script, so addon and runtime bundle share one GTK.
#
# arm64 only: ADR 0161 dropped darwin-x64, for which Homebrew builds no bottles any more.
set -euo pipefail

formulae=("$@")
[ "${#formulae[@]}" -gt 0 ] || { echo "usage: $0 <formula>..." >&2; exit 2; }
[ "$(uname -m)" = arm64 ] || { echo "::error::macOS on $(uname -m) is not a gjsify target (ADR 0161)"; exit 1; }

brew update
brew install --force-bottle "${formulae[@]}"
brew upgrade --force-bottle "${formulae[@]}"

# --force-bottle still falls back to source when no bottle exists; fail loudly then. Only the
# bundle closure counts: the runner image ships source-built formulae of its own (bicep).
closure="$(brew deps --formula --union "${formulae[@]}"; printf "%s\n" "${formulae[@]}")"
src="$(brew list --formula --built-from-source | grep -Fx -f <(echo "$closure") || true)"
if [ -n "$src" ]; then echo "::error::built from source, the bundle must be bottles: $src"; exit 1; fi
