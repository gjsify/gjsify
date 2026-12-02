// The streaming wrappers against a stubbed GjsifySherpa module: no model, no
// prebuild, no audio device.

import { describe, expect, it } from '@gjsify/unit';

import type { NativeSherpaModule } from './index.js';
import { createKeywordEncoder } from './keywords.js';
import { createKeywordSpotter, createSpeechSegmenter } from './streaming.js';

class FakeKeywordSpotter {
    static last: FakeKeywordSpotter;
    props: Record<string, unknown>;
    calls: string[] = [];
    queue: Array<[string, number]> = [];
    keywords = '';
    constructor(props: Record<string, unknown>) {
        this.props = props;
        this.keywords = props.keywords as string;
        FakeKeywordSpotter.last = this;
    }
    open() {
        this.calls.push('open');
    }
    accept(_s: Float32Array) {
        this.calls.push('accept');
    }
    next_detection(): [boolean, string, number] {
        const hit = this.queue.shift();
        return hit ? [true, hit[0], hit[1]] : [false, '', 0];
    }
    replace_keywords(k: string) {
        this.keywords = k;
        this.calls.push('replace');
    }
    reset() {
        this.calls.push('reset');
    }
    close() {
        this.calls.push('close');
    }
}

class FakeVad {
    static last: FakeVad;
    props: Record<string, unknown>;
    calls: string[] = [];
    speech = false;
    segments: Array<[Float32Array, number]> = [];
    constructor(props: Record<string, unknown>) {
        this.props = props;
        FakeVad.last = this;
    }
    open() {
        this.calls.push('open');
    }
    accept(_s: Float32Array) {
        this.calls.push('accept');
    }
    flush() {
        this.calls.push('flush');
    }
    is_speech() {
        return this.speech;
    }
    next_segment(): [boolean, Float32Array, number] {
        const s = this.segments.shift();
        return s ? [true, s[0], s[1]] : [false, new Float32Array(0), 0];
    }
    reset() {
        this.calls.push('reset');
    }
    close() {
        this.calls.push('close');
    }
}

const json = (v: unknown) => JSON.stringify(v);

const native = { KeywordSpotter: FakeKeywordSpotter, Vad: FakeVad } as unknown as NativeSherpaModule;

const keywordEncoder = createKeywordEncoder(new Map([['\u2581HI', -1]]), new Set(['\u2581HI']));
const files = { encoder: 'e', decoder: 'd', joiner: 'j', tokens: 't', bpeModel: 'b' };

function spotter(extra: object = {}) {
    return createKeywordSpotter({ ...files, keywords: ['hi'], native, keywordEncoder, ...extra });
}

export default async () => {
    await describe('KeywordSpotter', async () => {
        await it('opens the native spotter with encoded keywords and defaults', async () => {
            spotter();
            const p = FakeKeywordSpotter.last.props;
            expect(p.keywords).toBe('\u2581HI');
            expect(p.keywords_threshold).toBe(0.25);
            expect(p.keywords_score).toBe(1.0);
            expect(p.num_threads).toBe(1);
            expect(p.provider).toBe(null);
            expect(json(FakeKeywordSpotter.last.calls)).toBe(json(['open']));
        });

        await it('emits one keyword event per queued detection, in order', async () => {
            const k = spotter();
            const seen: Array<[string, number]> = [];
            k.on('keyword', (e) => seen.push([e.keyword, e.time]));
            FakeKeywordSpotter.last.queue.push(['HI', 1.5], ['HI', 4]);
            k.accept(new Float32Array(1600));
            expect(json(seen)).toBe(
                json([
                    ['HI', 1.5],
                    ['HI', 4],
                ]),
            );
            k.accept(new Float32Array(1600));
            expect(seen.length).toBe(2);
        });

        await it('stops delivering after unsubscribe', async () => {
            const k = spotter();
            let n = 0;
            const off = k.on('keyword', () => n++);
            off();
            FakeKeywordSpotter.last.queue.push(['HI', 1]);
            k.accept(new Float32Array(1));
            expect(n).toBe(0);
        });

        await it('setKeywords re-encodes and hands the set to the native layer', async () => {
            const k = spotter();
            k.setKeywords([{ phrase: 'hi', boost: 2 }]);
            expect(FakeKeywordSpotter.last.keywords).toBe('\u2581HI :2');
        });

        await it('reset forwards, and close is idempotent', async () => {
            const k = spotter();
            k.reset();
            k.close();
            k.close();
            expect(json(FakeKeywordSpotter.last.calls)).toBe(json(['open', 'reset', 'close']));
        });
    });

    await describe('SpeechSegmenter', async () => {
        await it('opens Silero with 700 ms of quiet and 512-sample windows', async () => {
            createSpeechSegmenter({ model: 'm', native });
            const p = FakeVad.last.props;
            expect(p.min_silence_duration).toBe(0.7);
            expect(p.min_speech_duration).toBe(0.25);
            expect(p.window_size).toBe(512);
            expect(p.sample_rate).toBe(16000);
        });

        await it('emits speech-start once, then speech-end with seconds and audio', async () => {
            const v = createSpeechSegmenter({ model: 'm', native });
            const events: string[] = [];
            let end: { start: number; end: number; samples: Float32Array } | null = null;
            v.on('speech-start', (e) => events.push(`start@${e.time}`));
            v.on('speech-end', (e) => {
                events.push('end');
                end = e;
            });

            FakeVad.last.speech = true;
            v.accept(new Float32Array(16000));
            v.accept(new Float32Array(16000));
            FakeVad.last.speech = false;
            FakeVad.last.segments.push([new Float32Array(8000), 8000]);
            v.accept(new Float32Array(16000));

            expect(json(events)).toBe(json(['start@1', 'end']));
            expect(end!.start).toBe(0.5);
            expect(end!.end).toBe(1);
            expect(end!.samples.length).toBe(8000);
        });

        await it('flush drains the open segment; reset clears the clock', async () => {
            const v = createSpeechSegmenter({ model: 'm', native });
            let ends = 0;
            v.on('speech-end', () => ends++);
            FakeVad.last.segments.push([new Float32Array(160), 0]);
            v.flush();
            expect(ends).toBe(1);
            v.accept(new Float32Array(16000));
            v.reset();
            let t = -1;
            v.on('speech-start', (e) => (t = e.time));
            FakeVad.last.speech = true;
            v.accept(new Float32Array(8000));
            expect(t).toBe(0.5);
        });

        await it('close is idempotent', async () => {
            const v = createSpeechSegmenter({ model: 'm', native });
            v.close();
            v.close();
            expect(FakeVad.last.calls.filter((c) => c === 'close').length).toBe(1);
        });
    });
};
