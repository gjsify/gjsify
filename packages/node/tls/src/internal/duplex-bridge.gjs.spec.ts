// Where the bridge puts its socket: a Unix socket's path holds about a hundred bytes, and `TMPDIR`
// can be longer than that. The whole way is in tests/e2e/peer-relay, whose GJS device has such one.

import { describe, it, expect, on } from '@gjsify/unit';
import { mkdirSync, mkdtempSync, rmSync, rmdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { socketDirectory } from './duplex-bridge.js';

/** An existing directory too deep for a Unix socket, and one that is not. */
function places(): { deep: string; short: string; remove: () => void } {
    const root = mkdtempSync(join(tmpdir(), 'gjsify-deep-'));
    const deep = join(root, 'd'.repeat(100));
    mkdirSync(deep);
    const short = mkdtempSync('/tmp/gjsify-s-');
    return {
        deep,
        short,
        remove: () => [root, short].forEach((path) => rmSync(path, { recursive: true, force: true })),
    };
}

export default async () => {
    await on('Gjs', async () => {
        await describe('tls duplex bridge: the place of its socket', async () => {
            await it('is the first directory whose path is short enough', () => {
                const { deep, short, remove } = places();
                try {
                    const directory = socketDirectory([deep, null, '/nonexistent', short]);
                    expect(dirname(directory)).toBe(short);
                    expect(statSync(directory).mode & 0o777).toBe(0o700);
                } finally {
                    remove();
                }
            });

            await it('counts bytes, not characters', () => {
                const { short, remove } = places();
                try {
                    const umlauts = join(short, 'ä'.repeat(30));
                    mkdirSync(umlauts);
                    expect(() => socketDirectory([umlauts])).toThrow();
                } finally {
                    remove();
                }
            });

            await it('names the reason when there is no such place', () => {
                const { deep, remove } = places();
                try {
                    let message = '';
                    try {
                        socketDirectory([deep]);
                    } catch (error) {
                        message = (error as Error).message;
                    }
                    expect(message).toContain('at most 103 bytes');
                    expect(message).toContain(deep);
                } finally {
                    remove();
                }
            });

            await it('finds one on this host by default', () => {
                rmdirSync(socketDirectory());
            });
        });
    });
};
