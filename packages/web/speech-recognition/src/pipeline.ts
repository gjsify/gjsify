// The streaming recognizer with its end-of-speech detector, as ONE typed unit.
//
// A streaming zipformer reports an endpoint only after its own trailing-silence rules AND the
// one decode step (about 1.4 s) the model reads ahead: measured 2.9–3.2 s after the last word
// on a phone. A VAD hears the same silence at the length the APP asks for. The pipeline lets
// that detector end the utterance, reads the final words by padding one whole decode step
// (the caller never feeds silence itself, gjsify#2783), and keeps the model's endpoint as the
// fallback for a host without a VAD model.

import { available as vadAvailable, createVad, install as installVad, type VoiceActivityDetector } from '@gjsify/vad';

import {
    createSherpaEngine,
    hasRecognitionBackend,
    type EndpointRules,
    type RecognizerDetail,
    type RecognizerEngine,
} from './backend.js';
import { modelFor, type RecognitionQuality } from './model-manifest.js';
import {
    install as installRecognizer,
    isModelCached,
    resolveRecognitionModel,
    type SpeechRecognitionInstallOptions,
} from './models.js';

/** Who decided the utterance ended. */
export type EndpointSource = 'vad' | 'model';

/** What one chunk of audio did to the pipeline. */
export interface PipelineFrame {
    /** The hypothesis for the current utterance. After a `vad` endpoint it is FINAL: the tail is flushed. */
    text: string;
    /** The utterance ended with this chunk. */
    endpoint: boolean;
    /** Present exactly when {@link endpoint} is. */
    endpointSource?: EndpointSource;
    /** The detector confirmed speech with this chunk, or the model produced its first text. */
    speechStart: boolean;
}

export interface StreamingPipeline {
    /** Feed mono float samples at the engine's rate. */
    accept(samples: Float32Array): PipelineFrame;
    /** Audio ended: close what the detector still holds and read the last words. */
    finish(): { text: string };
    /** Token detail of the current utterance. Call before {@link reset}. */
    detail(): RecognizerDetail;
    /** Start the next utterance on the same model. */
    reset(): void;
    /** Release the model and the detector. Idempotent. */
    close(): void;
}

/** A pipeline over parts you already have. `vad: null` leaves the model's endpoint as the only one. */
export function createStreamingPipeline(parts: {
    engine: RecognizerEngine;
    vad?: VoiceActivityDetector | null;
}): StreamingPipeline {
    const { engine } = parts;
    const vad = parts.vad ?? null;
    let heard = false;

    return {
        accept(samples) {
            const vadEvents = vad ? vad.accept(samples) : [];
            const frame = engine.accept(samples);
            const speechStart = !heard && (vadEvents.some((e) => e.type === 'speech-start') || frame.text !== '');
            if (frame.text !== '' || vadEvents.length > 0) heard = true;
            if (vadEvents.some((e) => e.type === 'speech-end')) {
                heard = false;
                return { text: engine.flushTail().text, endpoint: true, endpointSource: 'vad', speechStart };
            }
            if (frame.endpoint) {
                heard = false;
                return { text: frame.text, endpoint: true, endpointSource: 'model', speechStart };
            }
            return { text: frame.text, endpoint: false, speechStart };
        },
        finish() {
            vad?.flush();
            return { text: engine.flushTail().text };
        },
        detail: () => engine.detail(),
        reset() {
            heard = false;
            engine.reset();
        },
        close() {
            vad?.close();
            engine.close();
        },
    };
}

export interface StreamingPipelineOptions {
    /** BCP 47 tag. Default `de`. */
    lang?: string;
    /** Default `dictation`. */
    quality?: RecognitionQuality;
    /**
     * Silence after the last word that ends a turn, in ms. The detector waits exactly this long;
     * the model's own rules (the fallback) are set to the same, so neither ends a turn sooner.
     */
    endOfTurnMs: number;
    /** onnxruntime threads for the recognizer. Default 1. */
    numThreads?: number;
    /** Override the model's trailing-silence rules; they default to `endOfTurnMs`. */
    rules?: EndpointRules;
}

/**
 * The cached model for `lang`, loaded off the main thread, with the VAD when its model is cached.
 * Rejects when the backend or the model is missing — `available()` / `install()` come first.
 */
export async function openStreamingPipeline(options: StreamingPipelineOptions): Promise<StreamingPipeline> {
    if (!(options.endOfTurnMs > 0)) throw new RangeError(`endOfTurnMs must be positive, got ${options.endOfTurnMs}`);
    const model = modelFor(options.lang ?? 'de', options.quality ?? 'dictation');
    if (model === undefined) throw new Error(`No streaming recognition model for '${options.lang ?? 'de'}'`);
    if (!hasRecognitionBackend() || !isModelCached(model)) {
        throw new Error(`Model '${model.id}' is not usable here — check available() and install() it`);
    }
    const files = resolveRecognitionModel(model);
    const seconds = options.endOfTurnMs / 1000;
    const engine = createSherpaEngine({
        encoder: files[model.encoder],
        decoder: files[model.decoder],
        joiner: files[model.joiner],
        tokens: files[model.tokens],
        sampleRate: model.sampleRate,
        ...(options.numThreads !== undefined ? { numThreads: options.numThreads } : {}),
        endpointRules: { rule1MinTrailingSilence: seconds, rule2MinTrailingSilence: seconds, ...options.rules },
    });
    try {
        await engine.open();
    } catch (error) {
        engine.close();
        throw error;
    }
    let vad: VoiceActivityDetector | null = null;
    if (vadAvailable() === 'available') {
        // A turn is cut by silence, not by length: the 20 s default would end it in the middle of a long sentence.
        vad = createVad({ minSilenceMs: options.endOfTurnMs, maxSpeechMs: 60_000, bufferSeconds: 90 });
        vad.open();
    }
    return createStreamingPipeline({ engine, vad });
}

/**
 * Fetch what {@link openStreamingPipeline} uses: the streaming model, then the Silero VAD model.
 * `true` once the recognizer is cached. A failed VAD download is not an error: the pipeline then
 * ends turns on the model's own rules, which are later.
 */
export async function installStreamingPipeline(
    options: Omit<SpeechRecognitionInstallOptions, 'kind'>,
): Promise<boolean> {
    if (!(await installRecognizer({ ...options, kind: 'streaming' }))) return false;
    if (vadAvailable() !== 'available') {
        try {
            await installVad(undefined, { signal: options.signal });
        } catch {
            // The documented fallback above; the caller learns of it from the slower endpoint.
        }
    }
    return true;
}
