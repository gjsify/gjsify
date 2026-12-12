#!/usr/bin/env bash
# Install a GTK formula set from Homebrew BOTTLES only, the one place the per-arch rule lives:
# arm64 tracks latest Homebrew, Intel (darwin-x64) is frozen on INTEL_CORE_PIN.
#
# Why Intel is frozen: Homebrew builds no x86_64 macOS bottles for new formula versions. Measured
# 2026-12-11 (publish run 48869689905, macos-15-intel, image macos-15/20261207): the image's index
# listed gtk4 4.24.2, libadwaita, gobject-introspection, cairo, pango and pkgconf with arm64/linux
# bottles only, so `--force-bottle` fell back to source and hit the 30 min timeout.
#
# INTEL_CORE_PIN is the newest homebrew-core commit at which the whole GTK closure still had an
# Intel bottle, downloadable: ea4f16ce44 (2026-08-25, pkgconf 3.0.6). Newer pkgconf commits list
# Intel bottles in the formula that ghcr never received (3.0.7 has no x86_64 macOS manifest,
# PR run 48896213894), so the pin sits on the last pkgconf whose bottle really exists. Old
# bottles stay downloadable from ghcr. Every workflow that installs GTK for darwin-x64 calls
# this script, so addon and runtime bundle share one GTK.
# Bump the pin only after checking that every formula of the closure still lists a sonoma/sequoia
# bottle at the new commit.
set -euo pipefail

INTEL_CORE_PIN=ea4f16ce44a0c4e6c62ab24cee53f71d55a52ff1

formulae=("$@")
[ "${#formulae[@]}" -gt 0 ] || { echo "usage: $0 <formula>..." >&2; exit 2; }

if [ "$(uname -m)" = arm64 ]; then
  brew update
  brew install --force-bottle "${formulae[@]}"
  brew upgrade --force-bottle "${formulae[@]}"
else
  # Formulae must come from the pinned tap checkout, not from the API (which is always latest).
  export HOMEBREW_NO_INSTALL_FROM_API=1
  echo "HOMEBREW_NO_INSTALL_FROM_API=1" >> "${GITHUB_ENV:-/dev/null}"
  core="$(brew --repository)/Library/Taps/homebrew/homebrew-core"
  mkdir -p "$core"
  cd "$core"
  [ -d .git ] || git init -q
  git remote get-url origin >/dev/null 2>&1 || git remote add origin https://github.com/Homebrew/homebrew-core
  git fetch -q --depth 1 origin "$INTEL_CORE_PIN"
  git checkout -q -f "$INTEL_CORE_PIN"
  cd - >/dev/null
  echo "homebrew-core pinned at $(git -C "$core" rev-parse --short HEAD)"
  brew install --force-bottle "${formulae[@]}"
fi

# --force-bottle still falls back to source when no bottle exists; fail loudly then. Only the
# bundle closure counts: the runner image ships source-built formulae of its own (bicep).
closure="$(brew deps --formula --union "${formulae[@]}"; printf "%s\n" "${formulae[@]}")"
src="$(brew list --formula --built-from-source | grep -Fx -f <(echo "$closure") || true)"
if [ -n "$src" ] && [ "$(uname -m)" != arm64 ]; then
  # The image's index has no Intel bottles, so the image itself built some closure formulae from
  # source (pcre2 10.48, PR run 48905010015) and the pinned older version never replaced them.
  # Reinstall those from the pinned tap's bottles; a real source build still fails below.
  echo "replacing source-built image formulae with pinned bottles: $src"
  # shellcheck disable=SC2086
  brew reinstall --force-bottle $src
  src="$(brew list --formula --built-from-source | grep -Fx -f <(echo "$closure") || true)"
fi
if [ -n "$src" ]; then echo "::error::built from source, the bundle must be bottles: $src"; exit 1; fi
