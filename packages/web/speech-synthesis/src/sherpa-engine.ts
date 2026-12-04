// The `sherpa` speech route: find the GPL helper (@gjsify/sherpa-tts-linux-<arch>), drive it
// through `sherpa-helper.ts`, and play the WAV file it writes per sentence.
//
// Nothing here links the helper; it is located on disk and started as a child process.
// Playback is a `Player` so a spec (or an app with its own audio route) can replace the
// default — the specs pass one that only records, which is how they stay silent.

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';

import { SherpaHelper, type SherpaSentence } from './sherpa-helper.js';
import { locateSynthesisModel, type LocatedSynthesisModel } from './tts-models.js';

export const SHERPA_HELPER_BINARY = 'gjsify-sherpa-tts';
/** Overrides the helper lookup with an absolute path to the executable. */
export const SHERPA_HELPER_ENV = 'GJSIFY_SHERPA_TTS';

/** Plays one WAV file and resolves when it has finished. Rejecting aborts the utterance. */
export type Player = (file: string, signal: AbortSignal) => Promise<void>;

export interface SherpaEngineOptions {
    /** Executable to start. Default: found in `@gjsify/sherpa-tts-linux-<arch>` or `$GJSIFY_SHERPA_TTS`. */
    helper?: string;
    /** Helper arguments appended after the model flags. Tests only. */
    helperArgs?: string[];
    /** espeak-ng data directory. Default: `espeak-ng-data` next to the executable. */
    espeakData?: string;
    /** Model files. Default: the cached `vits-piper-de_DE-thorsten-medium`. */
    model?: LocatedSynthesisModel;
    /** Where audio goes. Default: the first of pw-play, paplay, aplay on `PATH`. */
    player?: Player;
}

export interface SherpaHooks {
    onStart(): void;
    onEnd(): void;
    onError(error: Error): void;
}

function startDirs(): string[] {
    const dirs = [process.cwd()];
    try {
        dirs.push(dirname(new URL(import.meta.url).pathname));
    } catch {
        // bundled without a usable module URL: the cwd walk still works
    }
    return dirs;
}

/** The helper executable, or `null` when no per-arch package is installed. */
export function findSherpaHelper(): string | null {
    const fromEnv = process.env[SHERPA_HELPER_ENV];
    if (fromEnv) return existsSync(fromEnv) ? fromEnv : null;
    const arch = process.arch === 'x64' || process.arch === 'arm64' ? process.arch : null;
    if (process.platform !== 'linux' || arch === null) return null;
    for (const start of startDirs()) {
        let dir = start;
        for (;;) {
            const candidate = join(
                dir,
                'node_modules',
                '@gjsify',
                `sherpa-tts-linux-${arch}`,
                'prebuilds',
                `linux-${arch}`,
                SHERPA_HELPER_BINARY,
            );
            if (existsSync(candidate)) return candidate;
            const parent = dirname(dir);
            if (parent === dir) break;
            dir = parent;
        }
    }
    return null;
}

/** Default player: whichever of PipeWire/PulseAudio/ALSA's CLI players exists. */
export function systemPlayer(): Player | null {
    const paths = (process.env.PATH ?? '').split(':');
    const found = ['pw-play', 'paplay', 'aplay'].find((bin) => paths.some((p) => existsSync(join(p, bin))));
    if (!found) return null;
    return (file, signal) =>
        new Promise<void>((resolve, reject) => {
            const child = spawn(found, [file], { stdio: 'ignore' });
            const abort = () => child.kill('SIGTERM');
            signal.addEventListener('abort', abort, { once: true });
            child.on('error', reject);
            child.on('exit', () => {
                signal.removeEventListener('abort', abort);
                resolve();
            });
        });
}

export class SherpaEngine {
    #options: SherpaEngineOptions;
    #helper: SherpaHelper | null = null;
    #model: LocatedSynthesisModel | undefined;
    #command: string | null;
    #player: Player | null;

    constructor(options: SherpaEngineOptions = {}) {
        this.#options = options;
        this.#command = options.helper ?? findSherpaHelper();
        this.#model = options.model ?? locateSynthesisModel();
        this.#player = options.player ?? systemPlayer();
    }

    /** Helper, model and a way to play are all there. */
    get available(): boolean {
        return this.#command !== null && this.#model !== undefined && this.#player !== null;
    }

    get model(): LocatedSynthesisModel | undefined {
        return this.#model;
    }

    /** Why `available` is false, in one sentence; `null` when it is true. */
    get reason(): string | null {
        if (this.#command === null) return 'the @gjsify/sherpa-tts-linux-<arch> helper is not installed';
        if (this.#model === undefined) return 'the German voice model is not downloaded (installSynthesisModel())';
        if (this.#player === null) return 'no audio player (pw-play, paplay, aplay) found';
        return null;
    }

    /** Speak `text`; returns a cancel function. `hooks` fire start → end, or error. */
    speak(text: string, speed: number, hooks: SherpaHooks): () => void {
        const controller = new AbortController();
        const dir = mkdtempSync(join(tmpdir(), 'gjsify-tts-'));
        const helper = this.#ensureHelper();
        const player = this.#player!;
        let started = false;
        // Sentences play in order, each as soon as it exists, while the helper keeps synthesising.
        let playing: Promise<void> = Promise.resolve();
        const enqueue = (sentence: SherpaSentence) => {
            playing = playing.then(async () => {
                if (controller.signal.aborted) return;
                if (!started) {
                    started = true;
                    hooks.onStart();
                }
                await player(sentence.file, controller.signal);
            });
        };
        helper
            .synthesize(text, { out: join(dir, 'u'), speed, onSentence: enqueue })
            .then(() => playing)
            .then(() => {
                if (controller.signal.aborted) return;
                if (!started) hooks.onStart();
                hooks.onEnd();
            })
            .catch((error: Error) => {
                if (!controller.signal.aborted) hooks.onError(error);
            })
            .finally(() => rmSync(dir, { recursive: true, force: true }));
        return () => {
            controller.abort();
            // Aborting mid-sentence kills the helper: it has no cancel verb, and a restart is cheap.
            this.#helper?.kill();
            this.#helper = null;
        };
    }

    close(): void {
        this.#helper?.close();
        this.#helper = null;
    }

    #ensureHelper(): SherpaHelper {
        if (this.#helper) return this.#helper;
        const command = this.#command!;
        const model = this.#model!;
        const data = this.#options.espeakData ?? join(dirname(command), 'espeak-ng-data');
        this.#helper = new SherpaHelper({
            command,
            args: [
                '--model',
                model.model,
                '--tokens',
                model.tokens,
                '--config',
                model.config,
                '--espeak-data',
                data,
                ...(this.#options.helperArgs ?? []),
            ],
        });
        return this.#helper;
    }
}
