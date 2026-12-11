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
# Intel bottle: the parent of 8f730a43cb (2026-09-05), where pkgconf lost its last one. It yields
# gtk4 4.22.4 and libadwaita 1.9.3. Old bottles stay downloadable from ghcr. Every workflow that
# installs GTK for darwin-x64 calls this script, so addon and runtime bundle share one GTK.
# Bump the pin only after checking that every formula of the closure still lists a sonoma/sequoia
# bottle at the new commit.
set -euo pipefail

INTEL_CORE_PIN=3c64c6d10933758e4dc10d2b06a62c15b822b6de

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
  # pkgconf 3.0.7's formula lists Intel bottles, but ghcr has no x86_64 macOS manifest for it
  # (measured, PR run 48896213894: "Unexpected bottle contents"). The image's own pkgconf is a
  # working bottle and the closure only needs *a* pkg-config, so hold it where it is.
  if brew list --formula pkgconf >/dev/null 2>&1; then brew pin pkgconf; fi
  brew install --force-bottle "${formulae[@]}"
fi

# --force-bottle still falls back to source when no bottle exists; fail loudly then. Only the
# bundle closure counts: the runner image ships source-built formulae of its own (bicep).
closure="$(brew deps --formula --union "${formulae[@]}"; printf "%s\n" "${formulae[@]}")"
src="$(brew list --formula --built-from-source | grep -Fx -f <(echo "$closure") || true)"
if [ -n "$src" ]; then echo "::error::built from source, the bundle must be bottles: $src"; exit 1; fi
