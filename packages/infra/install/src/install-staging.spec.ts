import { describe, expect, it } from '@gjsify/unit';
import {
    chmodSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { openStaging } from './install-staging.js';

function inPrefix(run: (prefix: string) => void): void {
    const prefix = mkdtempSync(join(tmpdir(), 'gjsify-staging-'));
    try {
        run(prefix);
    } finally {
        rmSync(prefix, { recursive: true, force: true });
    }
}

function writePackage(dir: string, text: string): string {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.js'), text);
    return dir;
}

/** What `run` prints as warnings. */
function warningsOf(run: () => void): string {
    const original = console.warn;
    const lines: string[] = [];
    console.warn = (...args: unknown[]) => void lines.push(args.join(' '));
    try {
        run();
    } finally {
        console.warn = original;
    }
    return lines.join('\n');
}

const stagingRoot = (prefix: string) => join(prefix, 'node_modules', '.gjsify-staging');

/** The kept backups, as paths. */
const backups = (prefix: string) =>
    existsSync(stagingRoot(prefix))
        ? readdirSync(stagingRoot(prefix), { recursive: true })
              .map(String)
              .filter((file) => file.endsWith('index.js'))
              .map((file) => join(stagingRoot(prefix), file))
        : [];

/** Replace `@s/a`, then put a file where its scope directory was, so it cannot go back. */
function failToRestore(prefix: string): string {
    const dest = writePackage(join(prefix, 'node_modules', '@s', 'a'), 'old');
    const staging = openStaging(prefix);
    staging.swapIn([{ staged: writePackage(staging.slot(), 'new'), dest }]);
    rmSync(dirname(dest), { recursive: true });
    writeFileSync(dirname(dest), 'in the way');
    return warningsOf(() => {
        staging.rollBack();
        staging.close();
    });
}

export default async () => {
    await describe('openStaging', async () => {
        await it('keeps the backup it could not restore and names it', async () => {
            inPrefix((prefix) => {
                const warning = failToRestore(prefix);
                const [backup] = backups(prefix);
                expect(backup === undefined ? 'deleted' : readFileSync(backup, 'utf-8')).toBe('old');
                expect(warning).toContain(dirname(backup!));
            });
        });

        await it('keeps that backup until an install succeeds', async () => {
            inPrefix((prefix) => {
                failToRestore(prefix);
                const failing = openStaging(prefix);
                failing.rollBack();
                failing.close();
                expect(backups(prefix).length).toBe(1);
                openStaging(prefix).close();
                expect(existsSync(stagingRoot(prefix))).toBe(false);
            });
        });

        await it('puts back a vacated file and removes what was written over a free place', async () => {
            inPrefix((prefix) => {
                const [taken, free] = [join(prefix, 'taken'), join(prefix, 'free')];
                writeFileSync(taken, 'old');
                const staging = openStaging(prefix);
                for (const file of [taken, free]) {
                    staging.vacate(file);
                    expect(existsSync(file)).toBe(false);
                    writeFileSync(file, 'new');
                }
                staging.rollBack();
                staging.close();
                expect(readFileSync(taken, 'utf-8')).toBe('old');
                expect(existsSync(free)).toBe(false);
            });
        });

        await it('keeps the copy of a package whose source it could not delete on another filesystem', async () => {
            inPrefix((prefix) => {
                // Needs a second filesystem and a user whom permissions stop.
                const shm = '/dev/shm';
                if (!existsSync(shm) || statSync(shm).dev === statSync(prefix).dev)
                    prefix = mkdtempSync('staging-test-');
                if (!existsSync(shm) || statSync(shm).dev === statSync(prefix).dev || process.getuid?.() === 0) return;
                const elsewhere = mkdtempSync(join(shm, 'gjsify-staging-'));
                try {
                    const dest = writePackage(join(elsewhere, 'a'), 'old');
                    chmodSync(elsewhere, 0o555);
                    const staging = openStaging(prefix);
                    expect(() => staging.vacate(dest)).toThrow();
                    warningsOf(() => {
                        staging.rollBack();
                        staging.close();
                    });
                    const survivor = [join(dest, 'index.js'), ...backups(prefix)].find((file) => existsSync(file));
                    expect(survivor === undefined ? 'lost' : readFileSync(survivor, 'utf-8')).toBe('old');
                } finally {
                    chmodSync(elsewhere, 0o755);
                    rmSync(elsewhere, { recursive: true, force: true });
                    rmSync(prefix, { recursive: true, force: true });
                }
            });
        });
    });
};
