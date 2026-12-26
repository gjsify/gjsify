// SPDX-License-Identifier: MIT
// @gjsify/node-gi — the pump must not break a libuv handle that inherits an fd number.
//
// The pump watches the fds GLib polls. GLib closes such an fd without telling
// anybody, the kernel hands the number to the next fd that is opened, and when
// Node opens it in the same loop turn, the number now belongs to a libuv handle.
// libuv keeps its watchers by fd number, so taking down the pump's stale watcher
// took down that handle's: a child's stdout never delivered a byte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { requireGi } from '../gi.js';

const Gio = requireGi('Gio', '2.0');

test(
    'a child whose stdout reuses the number of an fd GLib polled still delivers',
    { skip: process.platform === 'win32' && 'the pump mirrors no fds there', timeout: 10_000 },
    async () => {
        const fd = openSync('/dev/null');
        closeSync(fd);
        const service = new Gio.SocketService();
        const address = Gio.InetSocketAddress.new_from_string('127.0.0.1', 0);
        // Takes the lowest free number, the one just closed.
        service.add_address(address, Gio.SocketType.STREAM, Gio.SocketProtocol.TCP, null);
        // A full loop turn, so that the pump watches the fd.
        await sleep(20);

        service.stop();
        service.close();
        const child = spawn('echo', ['hello'], { stdio: ['ignore', 'pipe', 'ignore'] });
        assert.equal(child.stdout._handle.fd, fd, 'the test depends on the fd number being reused');

        let output = '';
        child.stdout.on('data', (chunk) => (output += chunk));
        const ended = new Promise((resolve) => child.stdout.on('end', () => resolve(true)));
        const isEnded = await Promise.race([ended, sleep(3000, false)]);
        child.stdout.destroy();
        assert.equal(output, 'hello\n');
        assert.ok(isEnded, 'stdout ended');
    },
);
