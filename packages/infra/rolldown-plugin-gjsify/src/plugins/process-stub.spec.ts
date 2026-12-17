// SPDX-License-Identifier: MIT
// The byte-1 `process` stub's stdout/stderr follow Node's `write(chunk[, encoding][, callback])`.
//
// `@gjsify/unit`'s exit path awaits `flushed([process.stdout, process.stderr])`, which resolves
// from the write callback. The stub printed and dropped the callback, so on GJS that await never
// settled and the process hung after a finished run.

import { describe, expect, it } from '@gjsify/unit';

import { GJS_PROCESS_STUB } from './process-stub.js';

interface StubStream {
    write(chunk: string, encodingOrCallback?: unknown, callback?: unknown): boolean;
}

interface FakeGlobal {
    process?: { stdout: StubStream; stderr: StubStream };
    imports: { system: { version: number; exit(code: number): void }; gi: { GLib: object } };
    print(s: string): void;
    printerr(s: string): void;
}

/** Evaluate the stub against a fake `globalThis` so it can run on any runtime. */
function loadStub() {
    const printed: string[] = [];
    const errored: string[] = [];
    const fake: FakeGlobal = {
        imports: { system: { version: 11901, exit: () => {} }, gi: { GLib: {} } },
        print: (s) => printed.push(s),
        printerr: (s) => errored.push(s),
    };
    new Function('globalThis', GJS_PROCESS_STUB)(fake);
    return { process: fake.process!, printed, errored };
}

export default async () => {
    await describe('GJS process stub stdout/stderr write', async () => {
        await it('calls back when the callback is the second argument', async () => {
            const { process, printed } = loadStub();
            let called: unknown = 'not called';
            expect(process.stdout.write('a', (e: unknown) => (called = e))).toBe(true);
            await Promise.resolve();
            expect(printed.join()).toBe('a');
            expect(called).toBe(null);
        });

        await it('calls back when an encoding precedes the callback', async () => {
            const { process, errored } = loadStub();
            let called = false;
            process.stderr.write('b', 'utf8', () => (called = true));
            await Promise.resolve();
            expect(errored.join()).toBe('b');
            expect(called).toBe(true);
        });

        await it('still returns true with no callback', async () => {
            const { process } = loadStub();
            expect(process.stdout.write('')).toBe(true);
        });
    });
};
