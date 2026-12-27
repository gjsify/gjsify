# @gjsify/webaudio

Web Audio API implementation for GJS backed by GStreamer 1.0. Provides `AudioContext` (with `decodeAudioData` via GStreamer's `decodebin`), `AudioBufferSourceNode`, `MediaElementAudioSourceNode`, `GainNode`, `AudioParam`, `AudioBuffer`, and `HTMLAudioElement`. Phase 1 implementation.

Part of the [gjsify](https://github.com/gjsify/gjsify) project — Node.js and Web APIs for GJS (GNOME JavaScript).

## Installation

```bash
gjsify install @gjsify/webaudio

# npm or yarn also work (e.g. adding it to an existing project):
npm install @gjsify/webaudio
yarn add @gjsify/webaudio
```

## Usage

```typescript
import { AudioContext, AudioBuffer, GainNode } from '@gjsify/webaudio';

const ctx = new AudioContext();

// Decode audio data fetched from disk or network
const response = await fetch('/sound.ogg');
const arrayBuffer = await response.arrayBuffer();
const audioBuffer = await ctx.decodeAudioData(arrayBuffer);

// Play it with a gain node
const source = ctx.createBufferSource();
source.buffer = audioBuffer;
const gain = ctx.createGain();
gain.gain.value = 0.8;
source.connect(gain);
gain.connect(ctx.destination);
source.start();
```

## Behaviour

- **Gain composes.** Every `GainNode` on the path from a source to the destination multiplies into the playback volume; a change to any of them (or a `connect`/`disconnect`) updates a playing source.
- **Ramps are timed.** `linearRampToValueAtTime` and `exponentialRampToValueAtTime` run on a GLib timeout from the current value and end exactly on the target; `cancelScheduledValues` stops them.
- **`playbackRate` and `detune`** on `AudioBufferSourceNode` change pitch and length together; the effective rate is `playbackRate · 2^(detune/1200)`.
- **`loop`, `loopStart` and `loopEnd`** repeat without a seam. With `loop = false` the round goes on to the end of the buffer.
- **All of them can change while the sound plays.** The new value is heard about 0.3 s later, after what the pipeline and the device already hold.
- **`start(when, offset, duration)`**: `duration` counts seconds of the buffer, whole and partial rounds included, whatever the rate.

- **Streaming music via `createMediaElementSource(audio)`.** The node's player is the element's own `playbin` (no appsink/appsrc copy, so streaming stays streaming). Its pipeline volume is `element.volume · every GainNode on the path to the destination`, recomputed live on gain changes, ramps, `connect` and `disconnect`; `muted` forces 0. A node with no path to the destination is silent. One source node per element.
- **`HTMLAudioElement` is a real `EventTarget`.** `volume`/`muted` apply live; `loadedmetadata`, `durationchange`, `loadeddata`, `canplay`, `canplaythrough`, `play`, `playing`, `pause`, `ended`, `seeking`/`seeked`, `volumechange`, `error` fire from the pipeline bus; `timeupdate` fires every 250 ms only while playing. `duration`, `currentTime`, `readyState`, `ended` are live.
- **`loop` is gap-free.** A SEGMENT seek makes the sinks post `SEGMENT_DONE` on the bus; it is answered with a non-flushing seek to 0. `about-to-finish` was not used because playbin emits it on a streaming thread, where a JS handler is unsafe.
- **`AudioContext.close()`** stops the sounds of that context and releases every element connected through `createMediaElementSource`. Other contexts and free audio elements play on.
- **A device that does not open holds up nobody.** Devices are opened on GStreamer threads. While one is opening, a sound can be changed, stopped and closed; it takes effect once the device is open. After five seconds without an answer, later sounds play silently until the device opens; the sounds already waiting keep waiting.

## Limitations

- `readyState` jumps from 0 to 4 once the pipeline prerolls (no 1–3 steps); element `playbackRate`, `preload`, `crossOrigin` and TimeRanges (`buffered`, `seekable`) are not implemented.
- `stop(when)` ignores `when`; the source stops immediately.
- The effective rate of a source stays between 1/64 and 64, and `playbackRate` between 1/16 and 16. It never plays backwards, and rate 0 does not hold it.
- Loop points are rounded to whole frames.
- A source reads its buffer second by second while it plays, so samples written after `start()` may be heard.
- `createStereoPanner()`, `createBiquadFilter()` and `createDynamicsCompressor()` return inert nodes (they do not process audio).
- `decodeAudioData` decodes synchronously on the calling thread. Chunked/async decoding is tracked in [#2784](https://github.com/gjsify/gjsify/issues/2784).

## Audio output selection

On `ensureGstInit()` (the first `AudioContext`, `decodeAudioData`, or any
other GStreamer-touching call), this package sets the `openalsink` GStreamer
plugin feature's rank to `Gst.Rank.NONE` in the **process-wide** GStreamer
registry — it affects every pipeline in the process, including ones built
outside this package.

Why: `autoaudiosink` (the element behind `AudioContext` playback) tries
registered audio sinks in rank order until one opens. `openalsink` is the
one candidate whose `open()` does not fail fast: on a host with no
reachable PipeWire/Pulse/ALSA, OpenAL Soft's device backend runs its own
nested connection probe synchronously inside the GStreamer state change,
which can stall the whole process for tens of seconds (measured in CI —
`[ALSOFT] Failed to connect PipeWire` followed by 30+ seconds of silence).
`autoaudiosink` already falls back to a silent `fakesink` when nothing
opens, in well under 100ms — deranking `openalsink` restores that existing
fallback instead of leaving it reachable through the one candidate that
defeats it.

`alsasink` is taken out in the same way, but only while ALSA's default device is
PipeWire's plugin and no PipeWire socket exists: it could only fail then, and up
to PipeWire 1.6.11 that failure can block for ever. This is asked again for every
sound, so a server that starts later is used.

Set `GJSIFY_GST_KEEP_OPENAL=1` to opt out of the first, if a host genuinely needs OpenAL
Soft as its audio backend. This also un-deranks `openalsrc`/`openalsink`
for `@gjsify/webrtc` if both are loaded in the same process — the two
packages share the one GStreamer registry.

## License

MIT
