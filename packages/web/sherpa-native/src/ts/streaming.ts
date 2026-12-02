// Typed streaming wrappers over GjsifySherpa's keyword spotter and VAD.
//
//   create(config) -> accept(Float32Array @ 16 kHz) -> events -> reset() / close()
//
// Events are dispatched synchronously from inside `accept()` / `flush()`, after
// the native object has finished with its buffers (the native layer queues hits
// precisely so that JavaScript never runs mid-update). NO AUDIO DEVICE IS
// TOUCHED: the caller owns capture and hands over samples.
//
// Models are never bundled and never downloaded here; every path comes from the
// caller. See README.md § Wake word and hands-free turns for what to fetch.

import GLib from 'gi://GLib?version=2.0';
import { loadNativeSherpa, type NativeSherpaModule } from './index.js';
import { loadKeywordEncoder, type Keyword, type KeywordEncoder } from './keywords.js';

function native(injected?: NativeSherpaModule): NativeSherpaModule {
    const module = injected ?? loadNativeSherpa();
    if (!module) throw new Error('@gjsify/sherpa-native: the GjsifySherpa prebuild is not available');
    return module;
}

type Handler<T> = (event: T) => void;

class Emitter<Events extends Record<string, unknown>> {
    private handlers: { [K in keyof Events]?: Array<Handler<Events[K]>> } = {};

    /** Subscribe; returns an unsubscribe function. */
    on<K extends keyof Events>(type: K, handler: Handler<Events[K]>): () => void {
        (this.handlers[type] ??= []).push(handler);
        return () => {
            const list = this.handlers[type];
            if (list) this.handlers[type] = list.filter((h) => h !== handler);
        };
    }

    protected emit<K extends keyof Events>(type: K, event: Events[K]): void {
        for (const handler of (this.handlers[type] ?? []).slice()) handler(event);
    }
}

// ---------------------------------------------------------------------------
// Keyword spotting
// ---------------------------------------------------------------------------

export interface KeywordDetection {
    /** The keyword's `name` (its phrase unless one was given). */
    keyword: string;
    /**
     * Seconds of audio fed since creation or the last `reset()` when it was
     * decided. A live edge: it trails the end of the phrase by a few hundred ms.
     */
    time: number;
}

/** The files of a streaming KWS transducer plus its sentencepiece model. */
export interface KeywordModelFiles {
    encoder: string;
    decoder: string;
    joiner: string;
    tokens: string;
    /** `bpe.model`, used to split keyword text into the model's pieces. */
    bpeModel: string;
}

export interface KeywordSpotterConfig extends KeywordModelFiles {
    keywords: readonly Keyword[];
    /** Acceptance threshold. Default 0.25; higher is more conservative. */
    threshold?: number;
    /** Keyword boost. Default 1.0. */
    boost?: number;
    numThreads?: number;
    provider?: string;
    /** Print sherpa-onnx's own configuration and decisions to stderr. */
    debug?: boolean;
    /** Test seam: a stand-in for the GjsifySherpa module. Not needed in normal use. */
    native?: NativeSherpaModule;
    /** Test seam: skips reading `bpeModel` / `tokens` to build the keyword encoder. */
    keywordEncoder?: KeywordEncoder;
}

/**
 * Find the files of a sherpa-onnx KWS model directory (the unpacked
 * `sherpa-onnx-kws-*` release). Prefers `.int8.onnx` when `int8` is true.
 */
export function kwsModelFromDir(dir: string, options: { int8?: boolean } = {}): KeywordModelFiles {
    const names: string[] = [];
    const enumerator = (GLib as any).Dir.open(dir, 0);
    let name: string | null;
    while ((name = enumerator.read_name()) !== null) names.push(name);

    const pick = (prefix: string): string => {
        const onnx = names.filter((n) => n.startsWith(prefix) && n.endsWith('.onnx'));
        const wantInt8 = options.int8 === true;
        const match = onnx.find((n) => n.endsWith('.int8.onnx') === wantInt8) ?? onnx[0];
        if (!match) throw new Error(`no ${prefix}*.onnx in ${dir}`);
        return GLib.build_filenamev([dir, match]);
    };
    const file = (leaf: string): string => {
        if (!names.includes(leaf)) throw new Error(`no ${leaf} in ${dir}`);
        return GLib.build_filenamev([dir, leaf]);
    };
    return {
        encoder: pick('encoder'),
        decoder: pick('decoder'),
        joiner: pick('joiner'),
        tokens: file('tokens.txt'),
        bpeModel: file('bpe.model'),
    };
}

export class KeywordSpotter extends Emitter<{ keyword: KeywordDetection }> {
    private readonly spotter: any;
    private readonly encoder: KeywordEncoder;
    private closed = false;

    constructor(config: KeywordSpotterConfig) {
        super();
        const sherpa = native(config.native);
        this.encoder = config.keywordEncoder ?? loadKeywordEncoder(config.bpeModel, config.tokens);
        this.spotter = new sherpa.KeywordSpotter({
            encoder: config.encoder,
            decoder: config.decoder,
            joiner: config.joiner,
            tokens: config.tokens,
            keywords: this.encoder.format(config.keywords),
            keywords_threshold: config.threshold ?? 0.25,
            keywords_score: config.boost ?? 1.0,
            num_threads: config.numThreads ?? 1,
            provider: config.provider ?? null,
            enable_debug: config.debug ?? false,
        });
        this.spotter.open();
    }

    /** Feed mono float samples in [-1, 1] at 16 kHz. Any length. */
    accept(samples: Float32Array): void {
        this.spotter.accept(samples);
        for (;;) {
            const [got, keyword, time] = this.spotter.next_detection();
            if (!got) break;
            this.emit('keyword', { keyword, time });
        }
    }

    /**
     * Replace the keyword set at runtime. Re-opens the (small) model, so the
     * decoder state is dropped; the next `accept()` starts clean.
     */
    setKeywords(keywords: readonly Keyword[]): void {
        this.spotter.replace_keywords(this.encoder.format(keywords));
    }

    /** Forget the decoder state and restart the clock at 0. */
    reset(): void {
        this.spotter.reset();
    }

    close(): void {
        if (this.closed) return;
        this.closed = true;
        this.spotter.close();
    }
}

export function createKeywordSpotter(config: KeywordSpotterConfig): KeywordSpotter {
    return new KeywordSpotter(config);
}

// ---------------------------------------------------------------------------
// Voice activity / speech segments
// ---------------------------------------------------------------------------

export interface SpeechStart {
    /** Seconds of audio fed when speech was CONFIRMED (the live edge). */
    time: number;
}

export interface SpeechSegment {
    /** Segment start, seconds from the first sample ever fed. Includes preroll. */
    start: number;
    /** Segment end, seconds from the first sample ever fed. */
    end: number;
    /** The segment's audio at 16 kHz. */
    samples: Float32Array;
}

export interface SpeechSegmenterConfig {
    /** Path to `silero_vad.onnx` (v4/v5). */
    model: string;
    /** Speech probability threshold. Default 0.5. */
    threshold?: number;
    /** Quiet that ends a segment, ms. Default 700. */
    minSilenceMs?: number;
    /** Speech shorter than this is a blip, not a segment, ms. Default 250. */
    minSpeechMs?: number;
    /** A segment is closed at this length even without a pause, s. Default 20. */
    maxSpeechSeconds?: number;
    /** Samples per inference window. Default 512 (Silero at 16 kHz). */
    windowSize?: number;
    debug?: boolean;
    /** Test seam: a stand-in for the GjsifySherpa module. Not needed in normal use. */
    native?: NativeSherpaModule;
}

const SAMPLE_RATE = 16000;

/**
 * Silero VAD as `speech-start` / `speech-end` events.
 *
 * PREROLL: sherpa-onnx starts every segment `minSpeechMs + 2 windows` BEFORE
 * the point where speech was confirmed (about 314 ms at the defaults), so the
 * first syllable is in `samples` and nothing extra is kept here.
 *
 * It reports acoustics and refuses to call a pause a finished turn; that is a
 * policy of whatever sits above (ADR 0127 decision 8).
 */
export class SpeechSegmenter extends Emitter<{ 'speech-start': SpeechStart; 'speech-end': SpeechSegment }> {
    private readonly vad: any;
    private fed = 0;
    private speaking = false;
    private closed = false;

    constructor(config: SpeechSegmenterConfig) {
        super();
        const sherpa = native(config.native);
        this.vad = new sherpa.Vad({
            model: config.model,
            threshold: config.threshold ?? 0.5,
            min_silence_duration: (config.minSilenceMs ?? 700) / 1000,
            min_speech_duration: (config.minSpeechMs ?? 250) / 1000,
            max_speech_duration: config.maxSpeechSeconds ?? 20,
            window_size: config.windowSize ?? 512,
            sample_rate: SAMPLE_RATE,
            enable_debug: config.debug ?? false,
        });
        this.vad.open();
    }

    /** Feed mono float samples in [-1, 1] at 16 kHz. Any length. */
    accept(samples: Float32Array): void {
        this.vad.accept(samples);
        this.fed += samples.length;
        this.drain();
    }

    /** End of input: close an in-progress segment and report it. */
    flush(): void {
        this.vad.flush();
        this.drain();
    }

    /** Forget all state; the clock restarts at 0. */
    reset(): void {
        this.vad.reset();
        this.fed = 0;
        this.speaking = false;
    }

    close(): void {
        if (this.closed) return;
        this.closed = true;
        this.vad.close();
    }

    private drain(): void {
        const speech = this.vad.is_speech();
        if (speech && !this.speaking) this.emit('speech-start', { time: this.fed / SAMPLE_RATE });
        this.speaking = speech;

        for (;;) {
            const [got, samples, start] = this.vad.next_segment();
            if (!got) break;
            const audio = Float32Array.from(samples);
            this.emit('speech-end', {
                start: Number(start) / SAMPLE_RATE,
                end: (Number(start) + audio.length) / SAMPLE_RATE,
                samples: audio,
            });
        }
    }
}

export function createSpeechSegmenter(config: SpeechSegmenterConfig): SpeechSegmenter {
    return new SpeechSegmenter(config);
}
