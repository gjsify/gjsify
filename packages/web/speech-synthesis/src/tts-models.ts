// The synthesis models this package knows how to fetch, through `@gjsify/model-store`
// (ADR 0132 § 5) — the same shape `@gjsify/speech-recognition` uses.
//
// `bytes` and `sha256` were measured from the files the store writes; re-measure both together.
// The espeak-ng data the voice needs is NOT here: it ships with the helper's per-arch package.

import { ModelStore, type FetchLike, type ModelAvailability, type ModelEntry } from '@gjsify/model-store';

export interface SynthesisModelEntry extends ModelEntry {
    /** BCP 47 tag of the voice. */
    readonly lang: string;
    readonly voiceName: string;
    readonly sampleRate: number;
    /** File names inside the entry, by role. */
    readonly model: string;
    readonly tokens: string;
    readonly config: string;
}

// The commit the digests below were measured at, never a branch: a file replaced upstream
// would refuse every first install (it happened to `@gjsify/speech-recognition`'s Parakeet).
const THORSTEN =
    'https://huggingface.co/csukuangfj/vits-piper-de_DE-thorsten-medium/resolve/da8bed7888b27d17e1aa8fbd53e6703ab939583a';

// The store wants a lowercase id; the upstream name (vits-piper-de_DE-thorsten-medium) lives in the URLs.
export const DEFAULT_SYNTHESIS_MODEL = 'piper-de-thorsten-medium';

export const SYNTHESIS_MODELS: readonly SynthesisModelEntry[] = [
    {
        id: DEFAULT_SYNTHESIS_MODEL,
        files: [
            {
                file: 'de_DE-thorsten-medium.onnx',
                url: `${THORSTEN}/de_DE-thorsten-medium.onnx`,
                bytes: 63201421,
                sha256: '1c305abe13dda2f50a9783da3e7645396833cdf2d09f24fa9a823c91293d65a6',
            },
            {
                file: 'tokens.txt',
                url: `${THORSTEN}/tokens.txt`,
                bytes: 907,
                sha256: '2619c1a9de1bcf928162f40c583caf39368cfd6b2340c7bcad51dc634411ec36',
            },
            {
                file: 'de_DE-thorsten-medium.onnx.json',
                url: `${THORSTEN}/de_DE-thorsten-medium.onnx.json`,
                bytes: 4819,
                sha256: '974adee790533adb273a1ac88f49027d2a1b8f0f2cf4905954a4791e79264e85',
            },
        ],
        license: 'CC0-1.0',
        redistributable: true,
        description: 'Thorsten (VITS/Piper, medium), German, 22.05 kHz, one speaker (63 MB).',
        lang: 'de-DE',
        voiceName: 'Thorsten',
        sampleRate: 22050,
        model: 'de_DE-thorsten-medium.onnx',
        tokens: 'tokens.txt',
        config: 'de_DE-thorsten-medium.onnx.json',
    },
];

const store = new ModelStore<SynthesisModelEntry>({
    capability: 'speech-synthesis',
    models: SYNTHESIS_MODELS,
    defaultModel: DEFAULT_SYNTHESIS_MODEL,
});

/** `<user cache>/gjsify/models/speech-synthesis`. */
export function synthesisModelCacheDir(): string {
    return store.cacheDir;
}

export interface LocatedSynthesisModel {
    entry: SynthesisModelEntry;
    model: string;
    tokens: string;
    config: string;
}

/** Absolute paths of the cached model, or `undefined` when it is not (completely) there. */
export function locateSynthesisModel(id: string = DEFAULT_SYNTHESIS_MODEL): LocatedSynthesisModel | undefined {
    const entry = SYNTHESIS_MODELS.find((m) => m.id === id);
    const located = entry && store.locate(id);
    if (!entry || !located) return undefined;
    return {
        entry,
        model: located.files[entry.model],
        tokens: located.files[entry.tokens],
        config: located.files[entry.config],
    };
}

/** `available` | `downloadable` | `downloading` | `unavailable`. QUIET: never downloads. */
export function synthesisModelAvailability(id: string = DEFAULT_SYNTHESIS_MODEL): ModelAvailability {
    return SYNTHESIS_MODELS.some((m) => m.id === id) ? store.availability(id) : 'unavailable';
}

export interface InstallSynthesisModelOptions {
    id?: string;
    onProgress?: (progress: { modelId: string; received: number; total: number }) => void;
    signal?: AbortSignal;
    /** Override the global `fetch`. Tests only. */
    fetchImpl?: FetchLike;
}

/** Download and verify the voice. Resolves `false` for an unknown id or a failed download. */
export async function installSynthesisModel(options: InstallSynthesisModelOptions = {}): Promise<boolean> {
    const id = options.id ?? DEFAULT_SYNTHESIS_MODEL;
    if (!SYNTHESIS_MODELS.some((m) => m.id === id)) return false;
    const { onProgress } = options;
    try {
        await store.install(id, {
            signal: options.signal,
            fetch: options.fetchImpl,
            monitor:
                onProgress === undefined
                    ? undefined
                    : (monitor) =>
                          monitor.addEventListener('downloadprogress', (event) => {
                              const { receivedBytes, totalBytes } = event as unknown as {
                                  receivedBytes: number;
                                  totalBytes: number;
                              };
                              onProgress({ modelId: id, received: receivedBytes, total: totalBytes });
                          }),
        });
        return true;
    } catch {
        return false;
    }
}

/** Remove the cached voice. */
export function uninstallSynthesisModel(id: string = DEFAULT_SYNTHESIS_MODEL): boolean {
    return SYNTHESIS_MODELS.some((m) => m.id === id) ? store.uninstall(id) : false;
}
