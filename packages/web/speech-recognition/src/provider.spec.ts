// The D-Bus provider engine (ADR 0157): discovery, language matching, the result-line grammar, and
// one end-to-end recognition against a FAKE provider exported on a private bus. The bus is a
// `dbus-daemon` of its own, so nothing here touches the user's session bus or microphone.
// The end-to-end cases skip — loudly — on a host without `dbus-daemon` (CI runners have it).

import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';
import { describe, expect, it } from '@gjsify/unit';

import type { SpeechRecognitionErrorEvent, SpeechRecognitionEvent } from './events.js';
import { exportFakeProvider } from './fake-provider.js';
import { available, install } from './models.js';
import {
    _setSessionBus,
    discoverProviders,
    findProvider,
    isProviderName,
    matchModel,
    objectPathFor,
    parseModels,
    parseResultLine,
    socketPair,
    type ProviderModel,
} from './provider.js';
import { SpeechRecognition, type PcmReader } from './recognition.js';

const DE: ProviderModel = { name: 'German', id: 'de-small', features: 0x1, languages: ['de', 'de-AT'] };
const EN_US: ProviderModel = { name: 'English (US)', id: 'en-us', features: 0x3, languages: ['en-US'] };
const EN: ProviderModel = { name: 'English', id: 'en', features: 0x1, languages: ['en'] };

/** `chunks` of 100 ms of a low tone at 16 kHz S16LE, then end of stream. */
function toneSource(chunks: number): PcmReader & { stopped: boolean } {
    let left = chunks;
    const source = {
        stopped: false,
        sampleRate: 16000,
        format: 'S16LE' as const,
        async read() {
            if (source.stopped || left === 0) return null;
            left--;
            await Promise.resolve();
            return new Int16Array(1600).fill(1000);
        },
        stop() {
            source.stopped = true;
        },
    };
    return source;
}

/** Starts a private `dbus-daemon` and kills it afterwards. (`Gio.TestDBus.down()` blocks for 30 s while any connection object is still referenced.) */
async function withBus(body: (address: string) => Promise<void>): Promise<void> {
    if (GLib.find_program_in_path('dbus-daemon') === null) {
        console.log('SKIP: no dbus-daemon to start a private bus');
        return;
    }
    const daemon = Gio.Subprocess.new(
        ['dbus-daemon', '--nofork', '--session', `--address=unix:tmpdir=${GLib.get_tmp_dir()}`, '--print-address=1'],
        Gio.SubprocessFlags.STDOUT_PIPE,
    );
    try {
        const reader = new Gio.DataInputStream({ base_stream: daemon.get_stdout_pipe()! });
        const address = await new Promise<string>((resolve, reject) =>
            reader.read_line_async(GLib.PRIORITY_DEFAULT, null, (_s, res) => {
                try {
                    const [line] = reader.read_line_finish_utf8(res);
                    if (line === null) reject(new Error('dbus-daemon printed no address'));
                    else resolve(line);
                } catch (error) {
                    reject(error);
                }
            }),
        );
        await body(address);
    } finally {
        _setSessionBus(null);
        daemon.force_exit();
    }
}

function connect(address: string): Promise<Gio.DBusConnection> {
    return new Promise((resolve, reject) =>
        Gio.DBusConnection.new_for_address(
            address,
            Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION,
            null,
            null,
            (_s, res) => {
                try {
                    resolve(Gio.DBusConnection.new_for_address_finish(res));
                } catch (error) {
                    reject(error);
                }
            },
        ),
    );
}

function requestName(bus: Gio.DBusConnection, name: string): Promise<void> {
    return new Promise((resolve, reject) =>
        bus.call(
            'org.freedesktop.DBus',
            '/org/freedesktop/DBus',
            'org.freedesktop.DBus',
            'RequestName',
            new GLib.Variant('(su)', [name, 0]),
            null,
            Gio.DBusCallFlags.NONE,
            5000,
            null,
            (_s, res) => {
                try {
                    bus.call_finish(res);
                    resolve();
                } catch (error) {
                    reject(error);
                }
            },
        ),
    );
}

function record(recognition: SpeechRecognition) {
    const types: string[] = [];
    const results: SpeechRecognitionEvent[] = [];
    const errors: SpeechRecognitionErrorEvent[] = [];
    const ended = new Promise<void>((resolve) => {
        for (const type of ['start', 'audiostart', 'speechstart', 'speechend', 'audioend', 'result', 'error', 'end']) {
            recognition.addEventListener(type, (event) => {
                types.push(type);
                if (type === 'result') results.push(event as SpeechRecognitionEvent);
                if (type === 'error') errors.push(event as unknown as SpeechRecognitionErrorEvent);
                if (type === 'end') resolve();
            });
        }
    });
    return { types, results, errors, ended };
}

const transcript = (event: SpeechRecognitionEvent, index = 0) => event.results.item(index).item(0).transcript;

export default async () => {
    await describe('provider names and object paths', async () => {
        await it('accepts a well-known name that ends in Speech.Recognizer', async () => {
            expect(isProviderName('org.atollos.Speech.Recognizer')).toBe(true);
            expect(isProviderName('org.example.MySpeech.Recognizer')).toBe(true);
            expect(isProviderName('org.freedesktop.Speech.Provider')).toBe(false);
            expect(isProviderName('org.atollos.Speech.Recognizer.Extra')).toBe(false);
            expect(isProviderName(':1.42')).toBe(false);
        });

        await it('derives the object path with dots as slashes', async () => {
            expect(objectPathFor('org.atollos.Speech.Recognizer')).toBe('/org/atollos/Speech/Recognizer');
        });
    });

    await describe('provider model matching', async () => {
        await it('matches the exact tag first, then the same language, in the provider order', async () => {
            expect(matchModel([DE, EN, EN_US], 'en-US')?.id).toBe('en-us');
            expect(matchModel([DE, EN, EN_US], 'en-GB')?.id).toBe('en');
            expect(matchModel([EN, EN_US], 'en-us')?.id).toBe('en-us');
            expect(matchModel([DE], 'de-DE')?.id).toBe('de-small');
            expect(matchModel([EN, DE], 'de-AT')?.id).toBe('de-small');
        });

        await it('answers undefined for a language no model covers and the first model for none', async () => {
            expect(matchModel([DE, EN], 'fr')).toBe(undefined);
            expect(matchModel([], 'de')).toBe(undefined);
            expect(matchModel([EN, DE], '')?.id).toBe('en');
        });

        await it('reads the Models property and drops malformed entries', async () => {
            const models = parseModels([
                ['German', 'de-small', 3, ['de']],
                ['no id', '', 0, ['de']],
                ['no languages', 'x', 0, 'de'],
                'junk',
            ]);
            expect(models).toStrictEqual([{ name: 'German', id: 'de-small', features: 3, languages: ['de'] }]);
            expect(parseModels(null)).toStrictEqual([]);
        });
    });

    await describe('provider result lines', async () => {
        await it('parses interim, final and error lines', async () => {
            expect(parseResultLine('{"interim":"hallo"}')).toStrictEqual({ kind: 'interim', text: 'hallo' });
            expect(parseResultLine('{"final":"hallo welt"}')).toStrictEqual({ kind: 'final', text: 'hallo welt' });
            expect(parseResultLine('{"error":"no-speech"}')).toStrictEqual({ kind: 'error', code: 'no-speech' });
            expect(parseResultLine('{"error":"aborted"}')).toStrictEqual({ kind: 'error', code: 'aborted' });
        });

        await it('maps an error code outside the Web Speech set to service-not-allowed', async () => {
            expect(parseResultLine('{"error":"disk-on-fire"}')).toStrictEqual({
                kind: 'error',
                code: 'service-not-allowed',
            });
        });

        await it('ignores unknown members, non-objects and broken JSON', async () => {
            expect(parseResultLine('{"confidence":0.9}')).toBe(null);
            expect(parseResultLine('{"final":42}')).toBe(null);
            expect(parseResultLine('"final"')).toBe(null);
            expect(parseResultLine('[1]')).toBe(null);
            expect(parseResultLine('null')).toBe(null);
            expect(parseResultLine('{"final":')).toBe(null);
            expect(parseResultLine('')).toBe(null);
        });

        await it('keeps umlauts and quotes of a final line', async () => {
            expect(parseResultLine('{"final":"Größe \\"zwei\\""}')).toStrictEqual({
                kind: 'final',
                text: 'Größe "zwei"',
            });
        });
    });

    await describe('provider socket pair', async () => {
        await it('connects two ends of this process that carry bytes both ways', async () => {
            const [ours, theirs] = socketPair();
            try {
                const self = new Gio.Credentials().get_unix_pid();
                expect(ours.get_credentials().get_unix_pid()).toBe(self);
                expect(theirs.get_credentials().get_unix_pid()).toBe(self);
                expect(ours.send(new TextEncoder().encode('ab'), null)).toBe(2);
                const got = theirs.receive_bytes(8, -1, null);
                expect(new TextDecoder().decode(got.toArray())).toBe('ab');
                theirs.close();
                expect(ours.receive_bytes(8, -1, null).get_size()).toBe(0);
            } finally {
                ours.close();
                theirs.close();
            }
        });
    });

    await describe('provider discovery on a private bus', async () => {
        await it('lists only names ending in Speech.Recognizer and reads their models', async () => {
            await withBus(async (address) => {
                const providerBus = await connect(address);
                const decoyBus = await connect(address);
                await requestName(decoyBus, 'org.gjsify.test.Speech.Elsewhere');
                const client = await connect(address);
                const provider = await exportFakeProvider(providerBus, { name: 'Fake', models: [DE, EN_US] });

                try {
                    const found = await discoverProviders(client);
                    expect(found.map((p) => p.busName)).toStrictEqual(['org.gjsify.test.Speech.Recognizer']);
                    expect(found[0].name).toBe('Fake');
                    expect(found[0].objectPath).toBe('/org/gjsify/test/Speech/Recognizer');
                    expect(found[0].models.map((m) => m.id)).toStrictEqual(['de-small', 'en-us']);
                    expect((await findProvider('de-DE', client))?.model.id).toBe('de-small');
                    expect(await findProvider('fr', client)).toBe(null);
                } finally {
                    await provider.close();
                }
            });
        });

        await it('finds nothing on a bus without a provider', async () => {
            await withBus(async (address) => {
                expect(await discoverProviders(await connect(address))).toStrictEqual([]);
            });
        });
    });

    await describe('SpeechRecognition through a provider', async () => {
        await it('sends the audio over the descriptor and delivers interim and final results', async () => {
            await withBus(async (address) => {
                const provider = await exportFakeProvider(await connect(address), {
                    models: [DE],
                    finalText: 'hallo welt',
                });
                _setSessionBus(await connect(address));
                try {
                    const recognition = new SpeechRecognition({ source: () => toneSource(5) });
                    recognition.lang = 'de-DE';
                    recognition.interimResults = true;
                    const session = record(recognition);
                    recognition.start();
                    await session.ended;

                    expect(session.errors.length).toBe(0);
                    expect(session.results.length).toBe(2);
                    expect(session.results[0].results.item(0).isFinal).toBe(false);
                    expect(transcript(session.results[0])).toBe('hallo');
                    expect(session.results[1].results.item(0).isFinal).toBe(true);
                    expect(transcript(session.results[1])).toBe('hallo welt');
                    expect(session.types[0]).toBe('start');
                    expect(session.types[session.types.length - 1]).toBe('end');
                    expect(session.types.includes('audioend')).toBe(true);

                    expect(provider.calls.length).toBe(1);
                    expect(provider.calls[0].modelId).toBe('de-small');
                    expect(provider.calls[0].language).toBe('de-DE');
                    expect(provider.calls[0].options.interim).toBe(true);
                    expect(provider.calls[0].options.continuous).toBe(false);
                    await provider.calls[0].done;
                    expect(provider.calls[0].audioBytes).toBe(5 * 1600 * 2);
                } finally {
                    await provider.close();
                }
            });
        });

        await it('asks for no interim results unless interimResults is set', async () => {
            await withBus(async (address) => {
                const provider = await exportFakeProvider(await connect(address), { models: [DE] });
                _setSessionBus(await connect(address));
                try {
                    const recognition = new SpeechRecognition({ source: () => toneSource(3) });
                    recognition.lang = 'de';
                    const session = record(recognition);
                    recognition.start();
                    await session.ended;
                    expect(provider.calls[0].options.interim).toBe(false);
                    expect(session.results.length).toBe(1);
                    expect(transcript(session.results[0])).toBe('hallo welt');
                } finally {
                    await provider.close();
                }
            });
        });

        await it('skips unknown and malformed lines the provider writes', async () => {
            await withBus(async (address) => {
                const provider = await exportFakeProvider(await connect(address), {
                    models: [DE],
                    extraLines: ['{"confidence":1}', 'not json', '{"final":'],
                });
                _setSessionBus(await connect(address));
                try {
                    const recognition = new SpeechRecognition({ source: () => toneSource(2) });
                    recognition.lang = 'de';
                    const session = record(recognition);
                    recognition.start();
                    await session.ended;
                    expect(session.errors.length).toBe(0);
                    expect(transcript(session.results[0])).toBe('hallo welt');
                } finally {
                    await provider.close();
                }
            });
        });

        await it('ends when the provider closes its results but stops reading the audio', async () => {
            await withBus(async (address) => {
                const provider = await exportFakeProvider(await connect(address), { models: [DE], stallAudio: true });
                _setSessionBus(await connect(address));
                try {
                    // a microphone: never runs dry, so the unread audio fills the socket's buffer
                    const recognition = new SpeechRecognition({ source: () => toneSource(Infinity) });
                    recognition.lang = 'de';
                    const session = record(recognition);
                    recognition.start();
                    const outcome = await Promise.race([
                        session.ended.then(() => 'ended'),
                        new Promise<string>((resolve) =>
                            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5000, () => (resolve('hung'), false)),
                        ),
                    ]);
                    expect(outcome).toBe('ended');
                    expect(session.errors.length).toBe(0);
                    expect(transcript(session.results[0])).toBe('hallo welt');
                } finally {
                    await provider.close();
                }
            });
        });

        await it('fires no-speech when the provider hears nothing', async () => {
            await withBus(async (address) => {
                const provider = await exportFakeProvider(await connect(address), { models: [DE] });
                _setSessionBus(await connect(address));
                try {
                    const recognition = new SpeechRecognition({ source: () => toneSource(0) });
                    recognition.lang = 'de';
                    const session = record(recognition);
                    recognition.start();
                    await session.ended;
                    expect(session.errors.map((e) => e.error)).toStrictEqual(['no-speech']);
                    expect(session.results.length).toBe(0);
                } finally {
                    await provider.close();
                }
            });
        });

        await it('does not call a provider that has no model for the language', async () => {
            await withBus(async (address) => {
                const provider = await exportFakeProvider(await connect(address), { models: [DE] });
                _setSessionBus(await connect(address));
                try {
                    const recognition = new SpeechRecognition({ source: () => toneSource(2) });
                    recognition.lang = 'xx-XX';
                    const session = record(recognition);
                    recognition.start();
                    await session.ended;
                    expect(session.errors.map((e) => e.error)).toStrictEqual(['language-not-supported']);
                    expect(provider.calls.length).toBe(0);
                } finally {
                    await provider.close();
                }
            });
        });

        await it('reports a covered language as available and has nothing to install', async () => {
            await withBus(async (address) => {
                const provider = await exportFakeProvider(await connect(address), { models: [DE] });
                _setSessionBus(await connect(address));
                try {
                    expect(await available({ langs: ['de-DE'] })).toBe('available');
                    expect(await available({ langs: ['de', 'xx-XX'] })).toBe('unavailable');
                    expect(await install({ langs: ['de-DE'] })).toBe(true);
                    expect(await install({ langs: ['de-DE', 'xx-XX'] })).toBe(false);
                } finally {
                    await provider.close();
                }
            });
        });

        await it('prefers an injected engine over a provider', async () => {
            await withBus(async (address) => {
                const provider = await exportFakeProvider(await connect(address), { models: [DE] });
                _setSessionBus(await connect(address));
                try {
                    const { createFakeRecognizerEngine } = await import('./fake-engine.js');
                    const engine = createFakeRecognizerEngine();
                    engine.script([{ text: 'lokal', endpoint: true }]);
                    const recognition = new SpeechRecognition({
                        engine: () => engine,
                        vad: () => null,
                        source: () => toneSource(3),
                    });
                    recognition.lang = 'de';
                    const session = record(recognition);
                    recognition.start();
                    await session.ended;
                    expect(transcript(session.results[0])).toBe('lokal');
                    expect(provider.calls.length).toBe(0);
                } finally {
                    await provider.close();
                }
            });
        });
    });
};
