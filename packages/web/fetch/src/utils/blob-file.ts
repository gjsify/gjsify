// The temp file behind a `responseType: 'blob'` body — one copy for both XHR classes.
//
// GdkPixbuf, GStreamer and fontconfig load from a path, so the bytes have to be on disk.
// They used to go to `<tmp>/gjsify-blob-<counter>`, with the counter at 0 in every process:
// two programs overwrote each other's files between write and decode. The loser got the
// other program's image without an error, or a decode error when the file was replaced or
// revoked under the loader. A guessable name in a shared /tmp is also open to other users.

import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';

const DIR_PREFIX = 'gjsify-blob-';
const OWNER_SOCKET = 'owner';

interface BlobDir {
    readonly path: string;
    /** Listens for as long as this process lives; the kernel closes it however the process ends. */
    readonly owner: Gio.Socket | null;
}

let blobDir: BlobDir | null = null;
let fileCounter = 0;
let onAppShutdown = false;
let onProcessExit = false;

/** Write `bytes` to a file only this process and user can reach. `ext` includes the dot. */
export function writeBlobFile(bytes: Uint8Array, ext: string): string {
    // A tmp cleaner may take the directory away from a program that runs for days, and then
    // anybody can put a directory or a link of that name there.
    if (!blobDir || !isOwnDir(blobDir.path)) {
        blobDir?.owner?.close();
        blobDir = createBlobDir();
        removeAbandonedBlobDirs(GLib.get_tmp_dir());
    }
    removeOwnDirAtEnd();
    const path = GLib.build_filenamev([blobDir.path, `${fileCounter++}${ext}`]);
    GLib.file_set_contents(path, bytes);
    return path;
}

/**
 * A browser drops the blobs nobody revoked when the page goes away; here that is the end of
 * the program. Both hooks are tried again with every blob, because the application and
 * `process` may come later than the first one.
 *
 * No signal handler: one that is installed runs in the main loop, so SIGTERM would no longer
 * end a program that is busy. A program that quits its application on SIGTERM comes by here,
 * and `removeAbandonedBlobDirs` finds what any other one left.
 */
function removeOwnDirAtEnd(): void {
    if (!onAppShutdown) {
        const app = Gio.Application.get_default();
        app?.connect('shutdown', removeOwnBlobDir);
        onAppShutdown = app !== null;
    }
    if (!onProcessExit) {
        const { process } = globalThis as { process?: { on?(event: 'exit', listener: () => void): unknown } };
        if (typeof process?.on === 'function') {
            process.on('exit', removeOwnBlobDir);
            onProcessExit = true;
        }
    }
}

function removeOwnBlobDir(): void {
    if (!blobDir) return;
    const { path, owner } = blobDir;
    blobDir = null;
    owner?.close();
    if (isOwnDir(path)) removeBlobDir(path);
}

/** `mkdtemp`: a random name, created exclusively, mode 0700. */
function createBlobDir(): BlobDir {
    const path = GLib.dir_make_tmp(`${DIR_PREFIX}XXXXXX`);
    let owner: Gio.Socket | null = null;
    const socketPath = GLib.build_filenamev([path, OWNER_SOCKET]);
    try {
        owner = Gio.Socket.new(Gio.SocketFamily.UNIX, Gio.SocketType.STREAM, Gio.SocketProtocol.DEFAULT);
        // Renamed once it listens: a socket that is bound but not listening yet refuses
        // connections, which is what an abandoned one does.
        owner.bind(Gio.UnixSocketAddress.new(`${socketPath}~`), false);
        owner.listen();
        GLib.rename(`${socketPath}~`, socketPath);
    } catch {
        // No unix sockets here, or a TMPDIR longer than a socket address holds. Without the
        // socket nobody ever takes this directory for abandoned; it is left to the OS.
    }
    return { path, owner };
}

/**
 * Remove the directories of programs that have ended.
 *
 * One that was killed or crashed ran no code at its end, so the next one cleans up. "Ended" is
 * read off the owner's socket, never a pid: a pid can be reused, or live in another pid namespace
 * that shares this /tmp, and removing a live program's files is the fault described above.
 */
export function removeAbandonedBlobDirs(tmpDir: string): void {
    const names: string[] = [];
    try {
        const entries = GLib.Dir.open(tmpDir, 0);
        for (let name = entries.read_name(); name !== null; name = entries.read_name()) {
            if (name.startsWith(DIR_PREFIX)) names.push(name);
        }
        entries.close();
    } catch {
        return; // /tmp may be writable without being listable.
    }
    for (const name of names) {
        const dir = GLib.build_filenamev([tmpDir, name]);
        if (isAbandoned(dir)) removeBlobDir(dir);
    }
}

/** A real directory, not a link, that belongs to this user. /tmp is sticky: nobody else can swap it. */
function isOwnDir(path: string): boolean {
    try {
        const info = Gio.File.new_for_path(path).query_info(
            'standard::type,unix::uid',
            Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
            null,
        );
        if (info.get_file_type() !== Gio.FileType.DIRECTORY) return false;
        // Windows has no uid, and a temp directory per user.
        if (!info.has_attribute('unix::uid')) return true;
        return info.get_attribute_uint32('unix::uid') === new Gio.Credentials().get_unix_user();
    } catch {
        return false;
    }
}

/** Only a refused connection counts: no socket, no permission or a full backlog prove nothing. */
function isAbandoned(dir: string): boolean {
    let socket: Gio.Socket | null = null;
    try {
        socket = Gio.Socket.new(Gio.SocketFamily.UNIX, Gio.SocketType.STREAM, Gio.SocketProtocol.DEFAULT);
        socket.set_blocking(false);
        if (!isOwnDir(dir)) return false;
        socket.connect(Gio.UnixSocketAddress.new(GLib.build_filenamev([dir, OWNER_SOCKET])), null);
        return false;
    } catch (error) {
        return error instanceof GLib.Error && error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CONNECTION_REFUSED);
    } finally {
        socket?.close();
    }
}

/** Blob directories are flat. The socket goes last, so an interrupted removal is found again. */
function removeBlobDir(dir: string): void {
    let entries: GLib.Dir;
    try {
        entries = GLib.Dir.open(dir, 0);
    } catch {
        return; // Another program that just started was faster.
    }
    for (let name = entries.read_name(); name !== null; name = entries.read_name()) {
        if (name !== OWNER_SOCKET) GLib.unlink(GLib.build_filenamev([dir, name]));
    }
    entries.close();
    GLib.unlink(GLib.build_filenamev([dir, OWNER_SOCKET]));
    GLib.rmdir(dir);
}
