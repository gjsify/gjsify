// A D-Bus speech-recognition provider as the second engine (ADR 0157).
//
// The interface is `org.atollos.Speech.Recognizer` (`org.atollos.Speech.Recognizer.xml`, copied from
// atoll-os/atoll): a provider is a session-bus service whose well-known name ends in
// `Speech.Recognizer`; one `Recognize` call is one recognition; audio goes in over a file
// descriptor and JSON lines come back over another, so nothing the user says touches the bus.
// The provider endpoints and decides turns itself, which is why this is NOT a `RecognizerEngine`
// (that seam is "feed samples, read the hypothesis") and bypasses the VAD and the model cache.

import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';

import type { SpeechRecognitionErrorCode } from './events.js';

export const PROVIDER_INTERFACE = 'org.atollos.Speech.Recognizer';
export const PROVIDER_NAME_SUFFIX = 'Speech.Recognizer';

/** Models bit field of the interface. */
export const FEATURE_INTERIM = 0x1;
export const FEATURE_PUNCTUATION = 0x2;

const DBUS = 'org.freedesktop.DBus';
const PROPERTIES = 'org.freedesktop.DBus.Properties';
/** Reading the properties may start the service (bus activation), which can take a moment. */
const CALL_TIMEOUT_MS = 10_000;

export interface ProviderModel {
    name: string;
    id: string;
    features: number;
    /** BCP 47 tags. */
    languages: string[];
}

export interface ProviderInfo {
    bus: Gio.DBusConnection;
    busName: string;
    objectPath: string;
    /** The provider's `Name` property. */
    name: string;
    models: ProviderModel[];
}

export interface ProviderMatch {
    provider: ProviderInfo;
    model: ProviderModel;
}

/** `Speech.Recognizer` at the end of a well-known name; unique names (`:1.42`) never qualify. */
export function isProviderName(name: string): boolean {
    return (
        name.endsWith(PROVIDER_NAME_SUFFIX) &&
        Gio.dbus_is_name(name) &&
        !Gio.dbus_is_unique_name(name) &&
        // A name D-Bus allows but an object path does not (`-`) has no derivable path.
        GLib.Variant.is_object_path(objectPathFor(name))
    );
}

/** `/` followed by the name with dots as slashes, as for Spiel's providers. */
export function objectPathFor(name: string): string {
    return `/${name.replaceAll('.', '/')}`;
}

/** The `Models` property, `a(sstas)`, as the plain arrays `recursiveUnpack()` yields. Malformed entries are dropped. */
export function parseModels(raw: unknown): ProviderModel[] {
    if (!Array.isArray(raw)) return [];
    const models: ProviderModel[] = [];
    for (const entry of raw) {
        if (!Array.isArray(entry) || entry.length < 4) continue;
        const [name, id, features, languages] = entry;
        if (typeof id !== 'string' || id === '' || !Array.isArray(languages)) continue;
        models.push({
            name: String(name),
            id,
            features: Number(features),
            languages: languages.filter((tag): tag is string => typeof tag === 'string'),
        });
    }
    return models;
}

/** 2 for the same tag, 1 for the same language (`de` serves `de-AT`), 0 otherwise. Case-insensitive. */
function languageRank(modelTag: string, wanted: string): number {
    const a = modelTag.toLowerCase();
    const b = wanted.toLowerCase();
    if (a === b) return 2;
    return a.split('-')[0] === b.split('-')[0] ? 1 : 0;
}

/**
 * The model for `lang`: an exact tag beats a same-language one, and among equals the provider's
 * own order (its preference) wins. An empty `lang` takes the first model, as the interface says.
 */
export function matchModel(models: readonly ProviderModel[], lang: string): ProviderModel | undefined {
    if (lang === '') return models[0];
    let best: ProviderModel | undefined;
    let bestRank = 0;
    for (const model of models) {
        const rank = Math.max(0, ...model.languages.map((tag) => languageRank(tag, lang)));
        if (rank > bestRank) {
            best = model;
            bestRank = rank;
        }
    }
    return best;
}

/** One parsed line of the result stream. */
export type ProviderMessage =
    | { kind: 'interim'; text: string }
    | { kind: 'final'; text: string }
    | { kind: 'error'; code: SpeechRecognitionErrorCode };

const ERROR_CODES: readonly SpeechRecognitionErrorCode[] = [
    'no-speech',
    'audio-capture',
    'language-not-supported',
    'aborted',
];

/**
 * One result line. Anything that is not a JSON object with a known member is `null` — "unknown
 * keys are ignored" is the interface's forward-compatibility rule, so a newer provider cannot
 * break an older client. An error code outside the Web Speech set becomes `service-not-allowed`.
 */
export function parseResultLine(line: string): ProviderMessage | null {
    let value: unknown;
    try {
        value = JSON.parse(line);
    } catch {
        return null; // not JSON: skipped, like any other unknown line
    }
    if (typeof value !== 'object' || value === null) return null;
    const object = value as Record<string, unknown>;
    if (typeof object.error === 'string') {
        const code = ERROR_CODES.find((known) => known === object.error);
        return { kind: 'error', code: code ?? 'service-not-allowed' };
    }
    if (typeof object.final === 'string') return { kind: 'final', text: object.final };
    if (typeof object.interim === 'string') return { kind: 'interim', text: object.interim };
    return null;
}

function callAsync(
    bus: Gio.DBusConnection,
    busName: string,
    path: string,
    iface: string,
    method: string,
    parameters: GLib.Variant | null,
): Promise<GLib.Variant> {
    return new Promise((resolve, reject) =>
        bus.call(
            busName,
            path,
            iface,
            method,
            parameters,
            null,
            Gio.DBusCallFlags.NONE,
            CALL_TIMEOUT_MS,
            null,
            (_s, res) => {
                try {
                    resolve(bus.call_finish(res));
                } catch (error) {
                    reject(error);
                }
            },
        ),
    );
}

let busOverride: Gio.DBusConnection | null = null;

/** Tests only: look for providers on `bus` instead of the session bus. `null` restores the default. */
export function _setSessionBus(bus: Gio.DBusConnection | null): void {
    busOverride = bus;
}

function sessionBus(): Promise<Gio.DBusConnection | null> {
    if (busOverride !== null) return Promise.resolve(busOverride);
    return new Promise((resolve) =>
        Gio.bus_get(Gio.BusType.SESSION, null, (_s, res) => {
            try {
                resolve(Gio.bus_get_finish(res));
            } catch {
                resolve(null); // no session bus (a service, a container): no provider, not an error
            }
        }),
    );
}

async function names(bus: Gio.DBusConnection, method: 'ListNames' | 'ListActivatableNames'): Promise<string[]> {
    const reply = await callAsync(bus, DBUS, '/org/freedesktop/DBus', DBUS, method, null);
    return reply.get_child_value(0).deepUnpack() as string[];
}

/**
 * Every provider on `bus` (default: the session bus), running or activatable, sorted by name so
 * the choice between two providers is stable. Reading a provider's properties starts it when it
 * is only activatable. A provider that does not answer is left out.
 */
export async function discoverProviders(bus?: Gio.DBusConnection): Promise<ProviderInfo[]> {
    const connection = bus ?? (await sessionBus());
    if (connection === null) return [];
    const all = new Set<string>();
    for (const method of ['ListNames', 'ListActivatableNames'] as const) {
        for (const name of await names(connection, method)) all.add(name);
    }
    const providers: ProviderInfo[] = [];
    for (const busName of [...all].filter(isProviderName).sort()) {
        const objectPath = objectPathFor(busName);
        try {
            const reply = await callAsync(
                connection,
                busName,
                objectPath,
                PROPERTIES,
                'GetAll',
                new GLib.Variant('(s)', [PROVIDER_INTERFACE]),
            );
            const properties = reply.get_child_value(0).recursiveUnpack() as Record<string, unknown>;
            providers.push({
                bus: connection,
                busName,
                objectPath,
                name: typeof properties.Name === 'string' ? properties.Name : busName,
                models: parseModels(properties.Models),
            });
        } catch {
            // Not running and not startable, or not answering: it cannot recognise anything right now.
        }
    }
    return providers;
}

/**
 * The first provider (by name) with a model for `lang`, and that model; `null` when none has.
 * Never rejects: a bus that cannot be listed has no provider.
 */
export async function findProvider(lang: string, bus?: Gio.DBusConnection): Promise<ProviderMatch | null> {
    try {
        for (const provider of await discoverProviders(bus)) {
            const model = matchModel(provider.models, lang);
            if (model !== undefined) return { provider, model };
        }
    } catch {
        // ListNames failed (bus gone mid-call): same answer as no bus.
    }
    return null;
}

/**
 * A connected pair of unix stream sockets. Gio has no `socketpair()`; a listener on an abstract
 * address makes one. Any process in the network namespace can connect to an abstract address, so
 * the name is unguessable and an accepted end that is not our own process is refused: it would
 * otherwise receive the audio or the transcript.
 */
export function socketPair(): [Gio.Socket, Gio.Socket] {
    const { UNIX } = Gio.SocketFamily;
    const address = Gio.UnixSocketAddress.new_with_type(
        // GJS marshals the `char[]` path from a string (measured); the generated typing says number[].
        `gjsify-speech-${GLib.uuid_string_random()}` as unknown as number[],
        Gio.UnixSocketAddressType.ABSTRACT,
    );
    const newSocket = () => Gio.Socket.new(UNIX, Gio.SocketType.STREAM, Gio.SocketProtocol.DEFAULT);
    const listener = newSocket();
    const ends: Gio.Socket[] = [];
    try {
        listener.bind(address, false);
        listener.listen();
        const client = newSocket();
        ends.push(client);
        client.connect(address, null);
        const server = listener.accept(null);
        ends.push(server);
        if (server.get_credentials().get_unix_pid() !== new Gio.Credentials().get_unix_pid()) {
            throw new Error('Another process connected to the speech socket');
        }
        return [client, server];
    } catch (error) {
        for (const end of ends) end.close();
        throw error;
    } finally {
        listener.close();
    }
}

export interface ProviderRecognitionOptions {
    interim: boolean;
    continuous: boolean;
}

/** One running `Recognize` call, seen from the client's end of both descriptors. */
export interface ProviderRecognition {
    /** Raw S16LE mono 16 kHz PCM. Rejects once the provider has stopped listening. */
    write(pcm: Uint8Array): Promise<void>;
    /** End of audio: the provider finishes what it holds, answers, and closes the result stream. */
    endAudio(): void;
    /** The results, until the provider closes its end. */
    messages(): AsyncGenerator<ProviderMessage>;
    /** Close both descriptors; the provider sees the result stream close and stops. */
    abort(): void;
}

/** Start `Recognize` on `match`; rejects with the D-Bus error when the provider refuses to start. */
export async function startRecognition(
    match: ProviderMatch,
    lang: string,
    options: ProviderRecognitionOptions,
): Promise<ProviderRecognition> {
    const { provider, model } = match;
    const [audioLocal, audioRemote] = socketPair();
    const [resultLocal, resultRemote] = socketPair();
    const audio = audioLocal.connection_factory_create_connection();
    const results = resultLocal.connection_factory_create_connection();

    const fds = Gio.UnixFDList.new();
    const audioIndex = fds.append(audioRemote.get_fd());
    const resultIndex = fds.append(resultRemote.get_fd());
    try {
        await new Promise<void>((resolve, reject) =>
            provider.bus.call_with_unix_fd_list(
                provider.busName,
                provider.objectPath,
                PROVIDER_INTERFACE,
                'Recognize',
                new GLib.Variant('(hhssa{sv})', [
                    audioIndex,
                    resultIndex,
                    model.id,
                    lang,
                    {
                        interim: GLib.Variant.new_boolean(options.interim),
                        continuous: GLib.Variant.new_boolean(options.continuous),
                    },
                ]),
                null,
                Gio.DBusCallFlags.NONE,
                CALL_TIMEOUT_MS,
                fds,
                null,
                (_s, res) => {
                    try {
                        provider.bus.call_with_unix_fd_list_finish(res);
                        resolve();
                    } catch (error) {
                        reject(error);
                    }
                },
            ),
        );
    } catch (error) {
        audio.close(null);
        results.close(null);
        throw error;
    } finally {
        // The bus holds its own duplicates; ours would keep the provider's ends open for ever.
        audioRemote.close();
        resultRemote.close();
    }

    const cancellable = new Gio.Cancellable();
    const output = audio.get_output_stream();
    const lines = Gio.DataInputStream.new(results.get_input_stream());
    let audioOpen = true;

    return {
        write(pcm) {
            return new Promise<void>((resolve, reject) =>
                output.write_all_async(pcm, GLib.PRIORITY_DEFAULT, cancellable, (_s, res) => {
                    try {
                        output.write_all_finish(res);
                        resolve();
                    } catch (error) {
                        reject(error);
                    }
                }),
            );
        },
        endAudio() {
            if (!audioOpen) return;
            audioOpen = false;
            audio.close(null);
        },
        async *messages() {
            for (;;) {
                const line = await new Promise<string | null>((resolve, reject) =>
                    lines.read_line_async(GLib.PRIORITY_DEFAULT, cancellable, (_s, res) => {
                        try {
                            resolve(lines.read_line_finish_utf8(res)[0]);
                        } catch (error) {
                            reject(error);
                        }
                    }),
                ).catch((error) => {
                    // abort() cancels the pending read: that is the end of the stream, not a failure.
                    if (cancellable.is_cancelled()) return null;
                    throw error;
                });
                if (line === null) return;
                const message = parseResultLine(line);
                if (message !== null) yield message;
            }
        },
        abort() {
            cancellable.cancel();
            audioOpen = false;
            audio.close(null);
            results.close(null);
        },
    };
}

/** Float or Int16 chunks become the S16LE bytes the interface wants. */
export function toPcmBytes(chunk: Uint8Array | Int16Array | Float32Array): Uint8Array {
    if (chunk instanceof Uint8Array) return chunk;
    if (chunk instanceof Int16Array) return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    const pcm = new Int16Array(chunk.length);
    for (let i = 0; i < chunk.length; i++) {
        const sample = Math.max(-1, Math.min(1, chunk[i]));
        pcm[i] = Math.round(sample < 0 ? sample * 0x8000 : sample * 0x7fff);
    }
    return new Uint8Array(pcm.buffer);
}
