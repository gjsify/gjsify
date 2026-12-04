# @gjsify/sherpa-tts

A helper **process** that turns German text into speech on the CPU: sherpa-onnx runs a Piper/VITS voice, espeak-ng
turns the text into phonemes. It is the engine behind the `sherpa` route of
[`@gjsify/speech-synthesis`](../../web/speech-synthesis/README.md), for hosts without libspiel and a speech provider
(a bare Linux box, an arm64 phone).

**Licence: GPL-3.0-or-later** (see `LICENSE`, `NOTICE`). The executable statically links espeak-ng, which is GPL-3.0.

## The GPL boundary

| Piece | Licence | Relation |
|---|---|---|
| `gjsify-sherpa-tts` (`src/helper.c`) + espeak-ng + its data | GPL-3.0-or-later | this package |
| `libsherpa-onnx-c-api.so`, `libonnxruntime.so` | Apache-2.0, MIT | unmodified upstream release, loaded by the helper |
| `@gjsify/speech-synthesis` and every other gjsify package | MIT | **never links or imports this package** |

The only interface is a **child process**: `@gjsify/speech-synthesis` starts the executable and exchanges JSON lines on
stdin/stdout. No code is shared across that line, so the permissive packages stay permissive. The existing
`@gjsify/sherpa-native` (MIT AND Apache-2.0) is untouched and contains no GPL code. The GPL package is optional: it
ships as `@gjsify/sherpa-tts-linux-x64` / `-linux-arm64`, `optionalDependencies` that install only on a matching host.

## Protocol

```
argv    --model m.onnx --tokens tokens.txt --espeak-data DIR [--config m.onnx.json] [--voice de] [--threads N]
stdout  {"event":"ready","rate":22050,"voice":"de","sid_count":1}
stdin   {"id":1,"text":"Hallo Welt.","out":"/tmp/x","sid":0,"speed":1.0}
stdout  {"id":1,"event":"sentence","index":0,"file":"/tmp/x-0.wav","samples":N,"rate":22050,"ms":M}   (per sentence)
stdout  {"id":1,"event":"done","sentences":1,"samples":N,"rate":22050,"ms":M}   |   {"id":1,"event":"error","message":"…"}
stdin   {"cmd":"quit"}   (or EOF)
```

Audio goes **only to WAV files** (`<out>-<n>.wav`, mono 16-bit, one per sentence, complete before its event) — never to a
sound device, never to stdout. A consumer can start playing sentence 0 while the rest is synthesised.

## Voice

`vits-piper-de_DE-thorsten-medium` (CC0, 22.05 kHz, one speaker, 63 MB). Not bundled: `@gjsify/speech-synthesis`
downloads it on first use through `@gjsify/model-store` and verifies its sha256.

## Speed

Measured on an x86-64 desktop CPU, 8 threads: real-time factor about **0.045–0.048** (4.8 s of speech in 233 ms).

## Build

`build.sh <x64|arm64> <out-dir>` builds espeak-ng 1.53 statically, compiles the helper against the pinned sherpa-onnx
v2.0.1 shared libraries and stages the German slice of the espeak data. Every input is pinned by sha256.
`prebuilds.yml` runs it per architecture and `commit-prebuilds` commits the result into the per-arch package.
