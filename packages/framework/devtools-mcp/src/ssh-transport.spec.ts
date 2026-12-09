// @gjsify/devtools-mcp — dialOverSsh against a FAKE ssh binary: no network, no credentials.
// The fake ignores ssh's arguments and pipes stdio to a local unix socket with socat, which
// is what the real relay does on the remote end. The D-Bus server runs in its own gjs
// process: the dial blocks this thread, so an in-process server could never answer.

import Gio from '@girs/gio-2.0';
import GLib from '@girs/glib-2.0';
import { describe, expect, it } from '@gjsify/unit';
import { dialOverSsh } from './ssh-transport.js';

const SERVER = `
const { Gio, GLib } = imports.gi;
const s = Gio.DBusServer.new_sync('unix:path=' + ARGV[0], Gio.DBusServerFlags.AUTHENTICATION_REQUIRE_SAME_USER, Gio.dbus_generate_guid(), null, null);
const keep = [];
s.connect('new-connection', (_s, c) => { keep.push(c); return true; });
s.start();
GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 60, () => { imports.system.exit(0); return false; });
GLib.MainLoop.new(null, false).run();
`;

export default async () => {
    await describe('dialOverSsh (fake ssh)', async () => {
        await it('completes the D-Bus handshake through the relay process', async () => {
            if (!GLib.find_program_in_path('socat') || !GLib.find_program_in_path('gjs')) return;
            const dir = GLib.dir_make_tmp('gjsify-ssh-spec-XXXXXX');
            const sock = `${dir}/app-dt.sock`;
            const fake = `${dir}/fake-ssh`;
            GLib.file_set_contents(fake, `#!/bin/sh\nexec socat - UNIX-CONNECT:${sock}\n`);
            GLib.chmod(fake, 0o755);
            GLib.file_set_contents(`${dir}/server.js`, SERVER);
            const server = Gio.Subprocess.new(['gjs', '-m', `${dir}/server.js`, sock], Gio.SubprocessFlags.NONE);
            try {
                for (let i = 0; i < 100 && !GLib.file_test(sock, GLib.FileTest.EXISTS); i++) {
                    await new Promise<void>((r) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => (r(), false)));
                }
                const { bus, remoteAddress } = dialOverSsh(
                    { host: 'phone', binary: fake, remoteAddress: `unix:path=${sock}` },
                    'org.example.App',
                );
                expect(remoteAddress).toBe(`unix:path=${sock}`);
                expect(bus.is_closed()).toBe(false);
                bus.close_sync(null);
            } finally {
                server.force_exit();
            }
        });
    });
};
