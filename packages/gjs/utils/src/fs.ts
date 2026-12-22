import GLib from '@girs/glib-2.0';

export function existsSync(path: string) {
    // TODO(open-todos: small API gaps): accept buffer and URL too
    if (typeof path !== 'string' || path === '') {
        return false;
    }

    // Not `Gio.File.query_exists()`: it answers TRUE for a dangling symlink, where Node
    // follows the link and answers false.
    return GLib.file_test(path, GLib.FileTest.EXISTS);
}
