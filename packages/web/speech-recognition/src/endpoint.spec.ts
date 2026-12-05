// The endpoint: who ends an utterance, how the rules are validated, and what the session reports.
// Scripted engine and detector only — no model, no prebuild, no microphone.

import { describe, expect, it } from '@gjsify/unit';
import { createFakeVadEngine, createVad } from '@gjsify/vad';

import { ruleProperties } from './backend.js';
import type { SpeechRecognitionEndpointEvent } from './events.js';
import { createFakeRecognizerEngine } from './fake-engine.js';
import { createStreamingPipeline } from './pipeline.js';
import { SpeechRecognition, type PcmReader } from './recognition.js';

const CHUNK = new Float32Array(1600);

function openVad() {
    const engine = createFakeVadEngine();
    const vad = createVad({ engine });
    vad.open();
    return { engine, vad };
}

/** One chunk, then `gate` has to open before the second and last one. */
function gated(gate: Promise<void>): PcmReader {
    let left = 2;
    return {
        sampleRate: 16000,
        format: 'F32LE',
        async read() {
            if (left-- <= 0) return null;
            if (left === 0) await gate;
            return CHUNK;
        },
        stop() {
            left = 0;
        },
    };
}

function chunks(count: number): PcmReader {
    let left = count;
    return {
        sampleRate: 16000,
        format: 'F32LE',
        async read() {
            if (left-- <= 0) return null;
            await Promise.resolve();
            return CHUNK;
        },
        stop() {
            left = 0;
        },
    };
}

export default async () => {
    await describe('endpoint rules', async () => {
        await it('maps each rule to its recognizer property and skips the unset ones', () => {
            expect(ruleProperties()).toStrictEqual({});
            expect(
                ruleProperties({
                    rule1MinTrailingSilence: 1.2,
                    rule2MinTrailingSilence: 0.8,
                    rule3MinUtteranceLength: 30,
                }),
            ).toStrictEqual({
                rule1_min_trailing_silence: 1.2,
                rule2_min_trailing_silence: 0.8,
                rule3_min_utterance_length: 30,
            });
            expect(ruleProperties({ rule2MinTrailingSilence: 0.5 })).toStrictEqual({ rule2_min_trailing_silence: 0.5 });
        });

        await it('refuses a rule that is not a positive number of seconds', () => {
            for (const bad of [0, -1, Number.NaN]) {
                let thrown: unknown;
                try {
                    ruleProperties({ rule2MinTrailingSilence: bad });
                } catch (error) {
                    thrown = error;
                }
                expect(thrown instanceof RangeError).toBe(true);
            }
        });
    });

    await describe('streaming pipeline', async () => {
        await it('ends the utterance on the VAD and answers the FLUSHED text', () => {
            const engine = createFakeRecognizerEngine();
            const { engine: vadEngine, vad } = openVad();
            const pipeline = createStreamingPipeline({ engine, vad });
            engine.script([{ text: 'guten' }, { text: 'guten tag' }, { text: 'guten tag' }]);
            engine.setTailText('guten tag zusammen');
            vadEngine.setSpeech(true);

            const first = pipeline.accept(CHUNK);
            expect(first.speechStart).toBe(true);
            expect(first.endpoint).toBe(false);

            vadEngine.pushSegment(0, 3200);
            vadEngine.setSpeech(false);
            const end = pipeline.accept(CHUNK);
            expect(end.endpoint).toBe(true);
            expect(end.endpointSource).toBe('vad');
            expect(end.text).toBe('guten tag zusammen');
            expect(engine.tailFlushes).toBe(1);
        });

        await it("falls back to the model's endpoint without a VAD, text as decoded", () => {
            const engine = createFakeRecognizerEngine();
            const pipeline = createStreamingPipeline({ engine });
            engine.script([{ text: 'hallo' }, { text: 'hallo welt', endpoint: true }]);
            const a = pipeline.accept(CHUNK);
            const b = pipeline.accept(CHUNK);
            expect(a.speechStart).toBe(true);
            expect(b).toStrictEqual({
                text: 'hallo welt',
                endpoint: true,
                endpointSource: 'model',
                speechStart: false,
            });
            expect(engine.tailFlushes).toBe(0);
        });

        await it('signals speechStart once per utterance', () => {
            const engine = createFakeRecognizerEngine();
            const pipeline = createStreamingPipeline({ engine });
            engine.script([{ text: 'a' }, { text: 'a b' }, { text: 'a b', endpoint: true }, { text: 'c' }]);
            // The endpoint closes the first utterance, so the text after it starts the next one.
            const starts = [0, 1, 2, 3].map(() => pipeline.accept(CHUNK).speechStart);
            expect(starts).toStrictEqual([true, false, false, true]);
        });

        await it('finish() closes the VAD and pads the tail itself, so the caller feeds no silence', () => {
            const engine = createFakeRecognizerEngine();
            const { engine: vadEngine, vad } = openVad();
            const pipeline = createStreamingPipeline({ engine, vad });
            engine.script([{ text: 'letzte' }]);
            engine.setTailText('letzte worte');
            pipeline.accept(CHUNK);
            expect(pipeline.finish().text).toBe('letzte worte');
            expect(vadEngine.flushed).toBe(1);
            expect(engine.samplesAccepted).toBe(CHUNK.length);
        });

        await it('close() releases the engine and the detector', () => {
            const engine = createFakeRecognizerEngine();
            const { engine: vadEngine, vad } = openVad();
            const pipeline = createStreamingPipeline({ engine, vad });
            pipeline.close();
            expect(engine.closed).toBe(true);
            expect(vadEngine.closed).toBe(true);
        });
    });

    await describe('SpeechRecognition endpoint event', async () => {
        const watch = (recognition: SpeechRecognition) => {
            const log: string[] = [];
            const sources: string[] = [];
            for (const type of ['endpoint', 'speechend', 'result']) {
                recognition.addEventListener(type, (event) => {
                    log.push(type);
                    if (type === 'endpoint') sources.push((event as unknown as SpeechRecognitionEndpointEvent).source);
                });
            }
            const ended = new Promise<void>((resolve) => recognition.addEventListener('end', () => resolve()));
            return { log, sources, ended };
        };

        await it("reports the model's endpoint with source 'model', before speechend and the final result", async () => {
            const engine = createFakeRecognizerEngine();
            engine.script([{ text: 'hallo' }, { text: 'hallo welt', endpoint: true }]);
            const recognition = new SpeechRecognition({
                engine: () => engine,
                vad: () => null,
                source: () => chunks(4),
            });
            recognition.lang = 'de';
            const seen = watch(recognition);
            recognition.start();
            await seen.ended;
            expect(seen.log).toStrictEqual(['endpoint', 'speechend', 'result']);
            expect(seen.sources).toStrictEqual(['model']);
        });

        await it("reports the detector's endpoint with source 'vad'", async () => {
            const engine = createFakeRecognizerEngine();
            const vadEngine = createFakeVadEngine();
            engine.script([{ text: 'guten' }, { text: 'guten tag' }]);
            engine.setTailText('guten tag zusammen');
            vadEngine.setSpeech(true);
            let open!: () => void;
            const gate = new Promise<void>((resolve) => {
                open = resolve;
            });
            const recognition = new SpeechRecognition({
                engine: () => engine,
                vad: () => createVad({ engine: vadEngine }),
                source: () => gated(gate),
            });
            recognition.lang = 'de';
            const seen = watch(recognition);
            recognition.start();
            await new Promise((resolve) => setTimeout(resolve, 5));
            vadEngine.pushSegment(0, 3200);
            vadEngine.setSpeech(false);
            open();
            await seen.ended;
            expect(seen.sources).toStrictEqual(['vad']);
            expect(seen.log.indexOf('endpoint') < seen.log.indexOf('result')).toBe(true);
        });

        await it('fires no endpoint when the capture just ends', async () => {
            const engine = createFakeRecognizerEngine();
            engine.script([{ text: 'offen' }]);
            const recognition = new SpeechRecognition({
                engine: () => engine,
                vad: () => null,
                source: () => chunks(3),
            });
            recognition.lang = 'de';
            const seen = watch(recognition);
            recognition.start();
            await seen.ended;
            expect(seen.sources).toStrictEqual([]);
            expect(seen.log.includes('result')).toBe(true);
        });
    });
};
