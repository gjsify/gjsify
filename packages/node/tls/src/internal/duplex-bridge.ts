// Reference: Node.js lib/internal/js_stream_socket.js — how Node's tls runs over any Duplex.
// Reimplemented for GJS with a private Unix socket pair.

import Gio from '@girs/gio-2.0';
import GLib from '@girs/glib-2.0';
import { Socket } from 'node:net';
import type { Duplex } from 'node:stream';

/** The part of `@gjsify/net`'s Socket this module builds one from. */
interface GioSocketInternals {
    _setConnection(connection: Gio.SocketConnection): void;
    _setupConnection(opts: Record<string, never>, autoStartReading: boolean): void;
}

export interface DuplexBridge {
    /** Carries the duplex's bytes; TLS adopts its connection. */
    socket: Socket;
    /**
     * The TLS socket closed. After a clean end, what it wrote still reaches the duplex; otherwise
     * the duplex is destroyed at once, as Node does.
     */
    release(isClean: boolean): void;
}

/**
 * What a Unix socket's path may hold on macOS, in bytes; Linux takes four more. GLib cuts a longer
 * one off without an error: the socket is then outside its directory, and the next one finds the
 * place taken.
 */
const MAX_SOCKET_PATH = 103;

/**
 * A new `0700` directory in which a socket called `s` has a path short enough. Not simply the
 * temporary directory: `TMPDIR` is often nested deeply, or belongs to a session that has ended.
 */
export function socketDirectory(
    parents: readonly (string | null)[] = [GLib.get_tmp_dir(), GLib.getenv('XDG_RUNTIME_DIR'), '/tmp'],
): string {
    // `GLib.mkdtemp` is not introspected; nobody guesses this name either.
    const name = `gjsify-tls-${GLib.uuid_string_random().replaceAll('-', '')}`;
    for (const parent of parents) {
        if (!parent || !GLib.file_test(parent, GLib.FileTest.IS_DIR)) continue;
        const directory = GLib.build_filenamev([parent, name]);
        const length = new TextEncoder().encode(`${directory}/s`).length;
        if (length <= MAX_SOCKET_PATH && GLib.mkdir_with_parents(directory, 0o700) === 0) return directory;
    }
    const tried = parents.filter(Boolean).join(', ');
    throw new Error(
        `TLS over a stream needs a writable directory for a Unix socket whose path has at most ${MAX_SOCKET_PATH} bytes; none of these is one: ${tried}`,
    );
}

/**
 * Two connected Unix sockets. `socketpair()` is not introspected, so they meet at a path in a new
 * `0700` directory that is gone when this returns; the credentials check rules out that another
 * process of the same user connected in between.
 */
function socketPair(): [Gio.SocketConnection, Gio.SocketConnection] {
    const create = () => Gio.Socket.new(Gio.SocketFamily.UNIX, Gio.SocketType.STREAM, Gio.SocketProtocol.DEFAULT);
    const directory = socketDirectory();
    const path = GLib.build_filenamev([directory, 's']);
    const address = Gio.UnixSocketAddress.new(path);
    const listener = create();
    const near = create();
    try {
        listener.bind(address, false);
        listener.listen();
        near.connect(address, null);
        const far = listener.accept(null);
        // Each side names the process at the other end; both must be this one.
        if (far.get_credentials().to_string() !== near.get_credentials().to_string()) {
            far.close();
            throw new Error('another process joined the private socket pair');
        }
        return [near.connection_factory_create_connection(), far.connection_factory_create_connection()];
    } catch (error) {
        near.close();
        throw error;
    } finally {
        listener.close();
        GLib.unlink(path);
        GLib.rmdir(directory);
    }
}

function socketOver(connection: Gio.SocketConnection, isReading: boolean): Socket {
    // Half-open: each direction ends when its own side ended.
    const socket = new Socket({ allowHalfOpen: true });
    const internals = socket as unknown as GioSocketInternals;
    internals._setConnection(connection);
    internals._setupConnection({}, isReading);
    return socket;
}

/** Whether `value` is a stream this bridge can carry, on a runtime where `node:net` is `@gjsify/net`. */
export function canBridge(value: unknown): value is Duplex {
    const duplex = value as Partial<Duplex> | null;
    return (
        typeof duplex?.pipe === 'function' &&
        typeof duplex.write === 'function' &&
        typeof (Socket.prototype as unknown as Partial<GioSocketInternals>)._setConnection === 'function'
    );
}

/**
 * Give `duplex` a real socket for `Gio.TlsConnection` to run on. A `Gio.IOStream` implemented in JS
 * cannot do it: glib-networking reads its base stream on a thread of its own, where GJS runs no JS.
 * Bytes the duplex has already buffered are carried like all others.
 */
export function bridgeDuplex(duplex: Duplex, onError: (error: Error) => void): DuplexBridge {
    const [near, far] = socketPair();
    const pump = socketOver(far, true);
    let hasDuplexEnded = false;
    let hasDuplexFinished = false;
    let isReleased = false;
    const finish = (): void => {
        if (hasDuplexFinished) duplex.destroy();
        else duplex.end();
    };
    duplex.on('error', onError);
    duplex.once('end', () => (hasDuplexEnded = true));
    duplex.once('finish', () => {
        hasDuplexFinished = true;
        if (isReleased) duplex.destroy();
    });
    duplex.once('close', () => {
        // Without an end the bytes were cut off: TLS must see that, not wait for more.
        if (!hasDuplexEnded) pump.destroy();
    });
    // The pair breaks only when the TLS side is gone, which reports its own error.
    pump.on('error', () => undefined);
    pump.once('close', () => {
        if (isReleased) finish();
    });
    duplex.pipe(pump);
    pump.pipe(duplex);
    return {
        socket: socketOver(near, false),
        release(isClean) {
            isReleased = true;
            // After a clean end `pump` still holds bytes; it ends the duplex behind the last one.
            if (!isClean || hasDuplexFinished) duplex.destroy();
            else if (pump.destroyed) finish();
        },
    };
}
