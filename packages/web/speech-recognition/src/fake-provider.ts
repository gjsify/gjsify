// A scripted `org.atollos.Speech.Recognizer` provider, exported on a bus you give it.
//
// EXPORTED for the same reason `createFakeRecognizerEngine` is: the spec needs a provider that
// is really on a bus, reading real descriptors, and so does an app testing its own handling.
// It recognises nothing. Per call it reads the audio until end of file, answers the first chunk
// with an interim line, and the end of the audio with one final line (or `no-speech` when no
// audio came), then closes the result stream.

import Gio from 'gi://Gio?version=2.0';
import GioUnix from 'gi://GioUnix?version=2.0';
import GLib from 'gi://GLib?version=2.0';

import { objectPathFor, PROVIDER_INTERFACE, type ProviderModel } from './provider.js';

const XML = `<node>
  <interface name="${PROVIDER_INTERFACE}">
    <method name="Recognize">
      <arg direction="in" type="h" name="audio_fd" />
      <arg direction="in" type="h" name="result_fd" />
      <arg direction="in" type="s" name="model_id" />
      <arg direction="in" type="s" name="language" />
      <arg direction="in" type="a{sv}" name="options" />
    </method>
    <property name="Models" type="a(sstas)" access="read" />
    <property name="Name" type="s" access="read" />
  </interface>
</node>`;

export interface FakeProviderConfig {
    /** Default `org.gjsify.test.Speech.Recognizer`. */
    busName?: string;
    /** The `Name` property. Default `Fake recognizer`. */
    name?: string;
    models: ProviderModel[];
    /** The final phrase. Default `hallo welt`. */
    finalText?: string;
    /** Lines written before the answer to the audio, verbatim: for malformed or unknown ones. */
    extraLines?: string[];
    /**
     * After the first chunk, stop reading the audio but keep its descriptor open, then answer and
     * close the results: a provider that hangs up on the results only. The audio end is closed by
     * `close()`.
     */
    stallAudio?: boolean;
}

export interface FakeProviderCall {
    modelId: string;
    language: string;
    options: Record<string, unknown>;
    /** Bytes of audio received, final once `done` settles. */
    audioBytes: number;
    done: Promise<void>;
}

export interface FakeProvider {
    readonly busName: string;
    readonly calls: FakeProviderCall[];
    /** Stop serving and release the bus name. */
    close(): Promise<void>;
}

function busCall(bus: Gio.DBusConnection, method: string, parameters: GLib.Variant): Promise<GLib.Variant> {
    return new Promise((resolve, reject) =>
        bus.call(
            'org.freedesktop.DBus',
            '/org/freedesktop/DBus',
            'org.freedesktop.DBus',
            method,
            parameters,
            null,
            Gio.DBusCallFlags.NONE,
            -1,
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

function readChunk(input: Gio.InputStream): Promise<number> {
    return new Promise((resolve, reject) =>
        input.read_bytes_async(4096, GLib.PRIORITY_DEFAULT, null, (_s, res) => {
            try {
                resolve(input.read_bytes_finish(res).get_size());
            } catch (error) {
                reject(error);
            }
        }),
    );
}

function writeText(output: Gio.OutputStream, text: string): Promise<void> {
    return new Promise((resolve, reject) =>
        output.write_all_async(new TextEncoder().encode(text), GLib.PRIORITY_DEFAULT, null, (_s, res) => {
            try {
                output.write_all_finish(res);
                resolve();
            } catch (error) {
                reject(error);
            }
        }),
    );
}

export async function exportFakeProvider(bus: Gio.DBusConnection, config: FakeProviderConfig): Promise<FakeProvider> {
    const busName = config.busName ?? 'org.gjsify.test.Speech.Recognizer';
    const calls: FakeProviderCall[] = [];
    const stalled: Gio.InputStream[] = [];
    const iface = Gio.DBusNodeInfo.new_for_xml(XML).interfaces[0];

    const serve = async (call: FakeProviderCall, audio: Gio.InputStream, results: Gio.OutputStream) => {
        if (config.stallAudio) {
            try {
                call.audioBytes += await readChunk(audio);
                stalled.push(audio);
                // long enough for the client to fill the socket's buffer with audio nobody reads
                await new Promise((resolve) =>
                    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => (resolve(null), false)),
                );
                await writeText(results, `${JSON.stringify({ final: config.finalText ?? 'hallo welt' })}\n`);
            } finally {
                results.close(null);
            }
            return;
        }
        try {
            for (const line of config.extraLines ?? []) await writeText(results, `${line}\n`);
            for (;;) {
                const size = await readChunk(audio);
                if (size === 0) break;
                if (call.audioBytes === 0 && call.options.interim !== false) {
                    await writeText(results, `${JSON.stringify({ interim: 'hallo' })}\n`);
                }
                call.audioBytes += size;
            }
            const answer = call.audioBytes > 0 ? { final: config.finalText ?? 'hallo welt' } : { error: 'no-speech' };
            await writeText(results, `${JSON.stringify(answer)}\n`);
        } finally {
            audio.close(null);
            results.close(null);
        }
    };

    const onMethodCall = (
        _connection: Gio.DBusConnection,
        _sender: string,
        _path: string,
        _iface: string,
        method: string,
        parameters: GLib.Variant,
        invocation: Gio.DBusMethodInvocation,
    ): void => {
        if (method !== 'Recognize') {
            invocation.return_dbus_error('org.freedesktop.DBus.Error.UnknownMethod', method);
            return;
        }
        const fds = invocation.get_message().get_unix_fd_list();
        if (!fds) {
            invocation.return_dbus_error('org.freedesktop.DBus.Error.InvalidArgs', 'no file descriptors');
            return;
        }
        const audio = GioUnix.InputStream.new(fds.get(parameters.get_child_value(0).get_handle()), true);
        const results = GioUnix.OutputStream.new(fds.get(parameters.get_child_value(1).get_handle()), true);
        const call: FakeProviderCall = {
            modelId: parameters.get_child_value(2).get_string()[0],
            language: parameters.get_child_value(3).get_string()[0],
            options: parameters.get_child_value(4).recursiveUnpack() as Record<string, unknown>,
            audioBytes: 0,
            done: Promise.resolve(),
        };
        calls.push(call);
        invocation.return_value(null);
        call.done = serve(call, audio, results);
        call.done.catch(() => undefined); // a client that hangs up mid-call is an abort, not a test failure
    };

    const onGetProperty = (_c: Gio.DBusConnection, _s: string, _p: string, _i: string, property: string) =>
        property === 'Name'
            ? GLib.Variant.new_string(config.name ?? 'Fake recognizer')
            : new GLib.Variant(
                  'a(sstas)',
                  config.models.map((m) => [m.name, m.id, m.features, m.languages]),
              );

    const registered = bus.register_object(
        objectPathFor(busName),
        iface,
        onMethodCall as unknown as Parameters<Gio.DBusConnection['register_object']>[2],
        onGetProperty as unknown as Parameters<Gio.DBusConnection['register_object']>[3],
        null,
    );
    await busCall(bus, 'RequestName', new GLib.Variant('(su)', [busName, 0]));

    return {
        busName,
        calls,
        async close() {
            for (const audio of stalled.splice(0)) audio.close(null);
            bus.unregister_object(registered);
            await busCall(bus, 'ReleaseName', new GLib.Variant('(s)', [busName]));
        },
    };
}
