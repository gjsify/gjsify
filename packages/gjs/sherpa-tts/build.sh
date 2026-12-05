#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
#
# Build `gjsify-sherpa-tts` and everything it needs next to it, for the machine this runs on.
#
#   ./build.sh <x64|arm64> <out-dir> [work-dir]
#
# <out-dir> receives the complete runtime set (what `@gjsify/sherpa-tts-linux-<arch>` ships under prebuilds/linux-<arch>/):
#
#   gjsify-sherpa-tts            the helper (GPL-3.0-or-later; links libespeak-ng statically)
#   libsherpa-onnx-c-api.so      sherpa-onnx's C API   (Apache-2.0, upstream release, unmodified)
#   libonnxruntime.so            onnxruntime           (MIT, upstream release, unmodified)
#   espeak-ng-data/              the German slice of espeak-ng's data (GPL-3.0-or-later)
#
# Why this is a script and not meson: nothing here is built from sherpa-onnx's source. Its
# upstream release already ships the shared C API with a glibc 2.17 floor, and the helper only
# needs that and one static espeak-ng. Every input is pinned by sha256 below; a changed byte
# stops the build instead of changing the artifact.
#
# Needs: bash, curl, tar, bzip2, cmake, make, gcc, sha256sum, strip, network.
set -euo pipefail

ARCH="${1:?usage: build.sh <x64|arm64> <out-dir> [work-dir]}"
OUT="$(mkdir -p "${2:?usage: build.sh <x64|arm64> <out-dir> [work-dir]}" && cd "$2" && pwd)"
WORK="${3:-$(mktemp -d)}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mkdir -p "$WORK"
WORK="$(cd "$WORK" && pwd)"

SHERPA_TAG=v2.0.1
SHERPA_RAW="https://raw.githubusercontent.com/k2-fsa/sherpa-onnx/${SHERPA_TAG}"
SHERPA_REL="https://github.com/k2-fsa/sherpa-onnx/releases/download/${SHERPA_TAG}"
HEADER_SHA=5698f38ba09ad2bdf085c56a6cbbd7741acf15e25f4ce5c7097b9702cadf437f
ESPEAK_COMMIT=ee9fa7cc4704d683020526f47a9655f14c8d5f4c
ESPEAK_SHA=b51ff07f2f41bfd25617bbb7c205578d6e28731ef6b7a0bd462edc0d2ddec3dc

case "$ARCH" in
  x64)
    SHERPA_ASSET=sherpa-onnx-${SHERPA_TAG}-linux-x64-shared-lib
    SHERPA_SHA=532c45bbd41036d83cd70606797529aa8086c2053395a58967736c727625b120 ;;
  arm64)
    SHERPA_ASSET=sherpa-onnx-${SHERPA_TAG}-linux-aarch64-shared-cpu-lib
    SHERPA_SHA=15bd737eae467da32ec97e3740a329a535fd21e33caca4f327b0081451d11533 ;;
  *) echo "unknown arch '$ARCH' (x64 | arm64)" >&2; exit 2 ;;
esac

fetch() { # url sha256 file
  [ -f "$3" ] || curl -fsSL --retry 3 -o "$3" "$1"
  echo "$2  $3" | sha256sum -c - >/dev/null || { echo "sha256 mismatch: $3 ($1)" >&2; exit 1; }
}

cd "$WORK"
fetch "$SHERPA_REL/$SHERPA_ASSET.tar.bz2" "$SHERPA_SHA" sherpa.tar.bz2
mkdir -p sherpa-inc/sherpa-onnx/c-api
fetch "$SHERPA_RAW/sherpa-onnx/c-api/c-api.h" "$HEADER_SHA" sherpa-inc/sherpa-onnx/c-api/c-api.h
fetch "https://github.com/espeak-ng/espeak-ng/archive/${ESPEAK_COMMIT}.tar.gz" "$ESPEAK_SHA" espeak.tar.gz

rm -rf sherpa espeak-src espeak-build espeak-inst
mkdir sherpa espeak-src
tar xjf sherpa.tar.bz2 -C sherpa
tar xzf espeak.tar.gz -C espeak-src --strip-components=1

cmake -S espeak-src -B espeak-build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF \
  -DENABLE_TESTS=OFF -DCMAKE_POSITION_INDEPENDENT_CODE=ON -DCMAKE_EXE_LINKER_FLAGS=-lstdc++ -DCMAKE_INSTALL_PREFIX="$WORK/espeak-inst" >/dev/null
cmake --build espeak-build -j"$(nproc)" >/dev/null
cmake --install espeak-build >/dev/null

LIBDIR="$(echo "$WORK"/sherpa/*/lib)"
rm -rf "$OUT"/*
mkdir -p "$OUT"
ESPEAK_LIB="$(echo espeak-inst/lib*/libespeak-ng.a)"
gcc -O2 -Wall -Wextra -Werror \
  -I"$WORK/sherpa-inc" -I"$WORK/espeak-inst/include" \
  "$HERE/src/helper.c" -o "$OUT/gjsify-sherpa-tts" \
  "$ESPEAK_LIB" espeak-build/src/speechPlayer/libspeechPlayer.a espeak-build/src/ucd-tools/libucd.a \
  -L"$LIBDIR" -lsherpa-onnx-c-api -lonnxruntime -lstdc++ -lm -lpthread -Wl,-rpath,'$ORIGIN'
cp "$LIBDIR/libsherpa-onnx-c-api.so" "$LIBDIR/libonnxruntime.so" "$OUT/"
strip --strip-unneeded "$OUT/gjsify-sherpa-tts"

# German only: the helper phonemises with the model's espeak voice, and this slice is what
# that voice reads. The full data is 31 MB; this is 1.3 MB.
D="$WORK/espeak-inst/share/espeak-ng-data"
mkdir -p "$OUT/espeak-ng-data/lang/gmw"
cp "$D/phondata" "$D/phontab" "$D/phonindex" "$D/intonations" "$D/de_dict" "$OUT/espeak-ng-data/"
cp "$D/lang/gmw/de" "$OUT/espeak-ng-data/lang/gmw/de"

# Licences travel with the bytes.
cp "$HERE/LICENSE" "$HERE/NOTICE" "$OUT/"
cp "$WORK/espeak-src/COPYING.UCD" "$OUT/COPYING.espeak-ng-ucd"
ls -l "$OUT"
