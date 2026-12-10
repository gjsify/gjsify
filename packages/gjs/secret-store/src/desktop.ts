// The one entry a desktop app imports: `import '@gjsify/secret-store/desktop'` installs libsecret
// on Linux, the Keychain on macOS and the Credential Manager on Windows (ADR 0152). Only the
// driver of the running OS is imported, so a Linux host never looks up the GjsifySecret typelib
// and a macOS host never looks up Secret-1.

import GLib from 'gi://GLib?version=2.0';

type DesktopOs = 'linux' | 'darwin' | 'win32';

/** `process.platform` where the host has one; otherwise the two facts GJS can read without it. */
function detectOs(): DesktopOs {
    const platform = (globalThis as { process?: { platform?: unknown } }).process?.platform;
    if (platform === 'darwin' || platform === 'win32' || platform === 'linux') return platform;
    if (GLib.getenv('OS') === 'Windows_NT') return 'win32';
    if (GLib.file_test('/System/Library/CoreServices', GLib.FileTest.IS_DIR)) return 'darwin';
    return 'linux';
}

switch (detectOs()) {
    case 'darwin':
        await import('./keychain.js');
        break;
    case 'win32':
        await import('./wincred.js');
        break;
    default:
        await import('./libsecret.js');
}
