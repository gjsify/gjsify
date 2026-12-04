# @gjsify/sherpa-tts-linux-arm64

The linux-arm64 build of [`@gjsify/sherpa-tts`](../sherpa-tts/README.md): the `gjsify-sherpa-tts` executable, sherpa-onnx's
C API and onnxruntime shared libraries, and the German slice of espeak-ng's data, all under `prebuilds/linux-arm64/`.
There is no JavaScript here and nothing to import: `@gjsify/speech-synthesis` finds the executable in `node_modules`
and starts it as a child process.

You do not install this directly. `@gjsify/speech-synthesis` lists it as an optional dependency and `os`/`cpu` select
the one that fits.

**Licence: GPL-3.0-or-later AND Apache-2.0 AND MIT.** The helper links espeak-ng (GPL); sherpa-onnx (Apache-2.0) and
onnxruntime (MIT) are unmodified upstream libraries. See `LICENSE` and `NOTICE`. The GPL stops at the process boundary.
