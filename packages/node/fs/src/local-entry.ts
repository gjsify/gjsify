// Removing and renaming one directory entry with the system call itself.
//
// `Gio.File.delete()` and `Gio.File.move()` do the same on a local path, and then tell
// the VFS. Under gvfs that is a SYNCHRONOUS call over the session bus to
// `gvfsd-metadata`, which records the change in a per-user database it rewrites as a
// whole: a rename waits up to 25 s for a daemon that does not answer, and a program
// that saves often keeps the daemon busy for every other program (#2869). Node's
// `rename` and `unlink` never leave the process.
//
// `errno` is not reachable from GI (see `fd-io.ts`), so these answer only whether it
// worked. On `false` the caller asks Gio, which fails the same way WITH a reason; it
// notifies the VFS only after a success, so a failure costs no bus call either.

import GLib from '@girs/glib-2.0';

/** `unlink(2)`: a file or a symlink itself, never a directory. */
export function tryUnlink(path: string): boolean {
    return GLib.unlink(path) === 0;
}

/** `rmdir(2)`: an empty directory. */
export function tryRmdir(path: string): boolean {
    return GLib.rmdir(path) === 0;
}

/** `rename(2)`: atomic, replaces the target, never across file systems. */
export function tryRename(from: string, to: string): boolean {
    return GLib.rename(from, to) === 0;
}
