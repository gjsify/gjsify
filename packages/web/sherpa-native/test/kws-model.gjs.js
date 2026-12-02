#!/usr/bin/env -S gjs -m
/*
 * kws-model.gjs.js — keyword spotter and VAD segments against REAL models, on
 * FILES ONLY: no microphone, no audio output.
 *
 * Models are never bundled (ADR 0127 decision 14). The test EXITS 77 (meson's
 * skip) when they are absent, so a runner without them shows a skipped line.
 *
 *   GJSIFY_SHERPA_KWS_MODEL  the unpacked sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01
 *                            (Apache-2.0; has test_wavs/0.wav "LIGHT UP", 1.wav
 *                            "LOVELY CHILD ... FOREVER")
 *   GJSIFY_SHERPA_VAD_MODEL  silero_vad_v5.onnx (MIT)
 *
 * Both default to ~/.cache/gjsify/speech-models/.
 */

import GLib from 'gi://GLib?version=2.0';
import GjsifySherpa from 'gi://GjsifySherpa?version=1.0';
import System from 'system';

const base = GLib.build_filenamev([GLib.get_user_cache_dir(), 'gjsify', 'speech-models']);
const kwsDir =
    GLib.getenv('GJSIFY_SHERPA_KWS_MODEL') ||
    GLib.build_filenamev([base, 'sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01']);
const vadModel = GLib.getenv('GJSIFY_SHERPA_VAD_MODEL') || GLib.build_filenamev([base, 'silero_vad_v5.onnx']);

const suffix = 'epoch-12-avg-2-chunk-16-left-64.onnx';
const part = (n) => GLib.build_filenamev([kwsDir, `${n}-${suffix}`]);
const tokens = GLib.build_filenamev([kwsDir, 'tokens.txt']);
const wavPath = (n) => GLib.build_filenamev([kwsDir, 'test_wavs', `${n}.wav`]);

if (
    !GjsifySherpa.file_exists(part('encoder')) ||
    !GjsifySherpa.file_exists(wavPath(0)) ||
    !GjsifySherpa.file_exists(vadModel)
) {
    console.log(`KWS model dir ${kwsDir} or Silero model ${vadModel} missing`);
    console.log('set GJSIFY_SHERPA_KWS_MODEL / GJSIFY_SHERPA_VAD_MODEL (see README)');
    System.exit(77);
}

/** Mono PCM16 WAV (canonical 44-byte header, as the release ships) -> Float32. */
function wav(path) {
    const [ok, bytes] = GLib.file_get_contents(path);
    if (!ok) throw new Error(`cannot read ${path}`);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const out = new Float32Array((bytes.length - 44) >> 1);
    for (let i = 0; i < out.length; i++) out[i] = view.getInt16(44 + 2 * i, true) / 32768;
    return out;
}

let failures = 0;
const check = (what, fn) => {
    try {
        fn();
        console.log(`ok       ${what}`);
    } catch (error) {
        failures += 1;
        console.log(`FAIL     ${what}: ${error.message}`);
    }
};
const assert = (c, m) => {
    if (!c) throw new Error(m);
};

// Keywords in the model's token form (the TS layer produces this from text).
// Without `@name` a hit reports the decoded phrase; a `@name` may not contain spaces.
const KEYWORDS = '▁ L IGHT ▁UP\n▁LOVE LY ▁CHI L D\n▁FOR E VER';

function spotter(keywords) {
    const k = new GjsifySherpa.KeywordSpotter({
        encoder: part('encoder'),
        decoder: part('decoder'),
        joiner: part('joiner'),
        tokens,
        keywords,
    });
    k.open();
    return k;
}

function feed(k, samples) {
    for (let i = 0; i < samples.length; i += 1600) k.accept(samples.subarray(i, i + 1600));
    const hits = [];
    for (;;) {
        const [got, keyword, time] = k.next_detection();
        if (!got) break;
        hits.push({ keyword, time });
    }
    return hits;
}

check('fires on the clip that contains the keyword', () => {
    const k = spotter(KEYWORDS);
    const hits = feed(k, wav(wavPath(0)));
    assert(hits.length === 1 && hits[0].keyword === 'LIGHT UP', `got ${JSON.stringify(hits)}`);
    assert(hits[0].time > 0 && hits[0].time < 6.7, `time ${hits[0].time} outside the 6.6 s clip`);
    k.close();
});

check('does not fire on a clip without the keyword', () => {
    const k = spotter('▁ L IGHT ▁UP');
    const hits = feed(k, wav(wavPath(1)));
    assert(hits.length === 0, `false alarm: ${JSON.stringify(hits)}`);
    k.close();
});

check('reports several keywords from one clip, in order', () => {
    const k = spotter(KEYWORDS);
    const hits = feed(k, wav(wavPath(1)));
    assert(hits.map((h) => h.keyword).join() === 'LOVELY CHILD,FOREVER', `got ${JSON.stringify(hits)}`);
    k.close();
});

check('the same word fires again after silence', () => {
    const k = spotter(KEYWORDS);
    const clip = wav(wavPath(0));
    const a = feed(k, clip);
    feed(k, new Float32Array(32000));
    const b = feed(k, clip);
    assert(a.length === 1 && b.length === 1, `got ${a.length} then ${b.length}`);
    k.close();
});

check('replace_keywords swaps the set at runtime', () => {
    const k = spotter('▁HE LL O ▁WORLD');
    assert(feed(k, wav(wavPath(0))).length === 0, 'old set fired');
    k.replace_keywords(KEYWORDS);
    assert(feed(k, wav(wavPath(0))).length === 1, 'new set did not fire');
    k.close();
});

check('reset() restarts the clock', () => {
    const k = spotter(KEYWORDS);
    feed(k, wav(wavPath(0)));
    k.reset();
    const hits = feed(k, wav(wavPath(0)));
    assert(hits.length === 1 && hits[0].time < 6.7, `got ${JSON.stringify(hits)}`);
    k.close();
});

check('an empty keyword set is refused', () => {
    let threw = false;
    try {
        spotter('  ');
    } catch (_) {
        threw = true;
    }
    assert(threw, 'open() accepted an empty set');
});

check('VAD: two utterances around pauses become two segments', () => {
    const clip = wav(wavPath(0));
    const gap = new Float32Array(16000 * 2);
    const audio = new Float32Array(gap.length * 2 + clip.length * 2);
    audio.set(clip, gap.length);
    audio.set(clip, gap.length * 2 + clip.length);

    const vad = new GjsifySherpa.Vad({ model: vadModel });
    assert(vad.min_silence_duration > 0.69 && vad.min_silence_duration < 0.71, 'default end-of-turn is not 700 ms');
    vad.open();
    for (let i = 0; i + 512 <= audio.length; i += 512) vad.accept(audio.subarray(i, i + 512));
    vad.flush();
    const segments = [];
    for (;;) {
        const [got, samples, start] = vad.next_segment();
        if (!got) break;
        segments.push({ start: Number(start), length: samples.length });
    }
    vad.close();
    assert(segments.length === 2, `expected 2 segments, got ${JSON.stringify(segments)}`);
    assert(segments[0].start < gap.length + 16000, 'first segment starts after its audio');
    assert(segments[1].start > gap.length + clip.length, 'second segment overlaps the first');
});

check('VAD: a short blip is not a segment', () => {
    const vad = new GjsifySherpa.Vad({ model: vadModel });
    vad.open();
    const clip = wav(wavPath(0));
    // 120 ms of speech inside two seconds of silence
    const audio = new Float32Array(32000);
    audio.set(clip.subarray(16000, 16000 + 1920), 8000);
    for (let i = 0; i + 512 <= audio.length; i += 512) vad.accept(audio.subarray(i, i + 512));
    vad.flush();
    assert(!vad.has_segment(), 'a 120 ms blip became a segment');
    vad.close();
});

if (failures > 0) {
    console.error(`${failures} check(s) failed`);
    System.exit(1);
}
