// SPDX-License-Identifier: MIT
// The `.apk` packer, read back with this tree's own tar parser.
//
// The independent oracle is `apk` itself (`tests/e2e/ship-apk`, optional, needs podman); these
// cases pin the two structural facts that make an apk NOT a plain concatenation: the control
// stream has no tar trailer, and `datahash` is the sha256 of the data stream's gzip bytes.

import { createHash } from 'node:crypto';

import { describe, expect, it } from '@gjsify/unit';
import { gunzip, parseTar } from '@gjsify/tar';

import { buildApk, formatApkDepend } from './apk.js';
import { FORMATS } from './formats.js';
import type { PayloadEntry } from './payload.js';
import type { ShipSettings } from './types.js';
import { apkRelease, apkVersion } from './version.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function settings(overrides: Partial<ShipSettings> = {}): ShipSettings {
    return {
        projectDir: '/p',
        appId: 'org.example.Hello',
        name: 'Hello',
        binaryName: 'hello',
        version: '1.0.0',
        release: '1',
        maintainer: 'Dev <dev@example.org>',
        summary: 'A demo',
        description: ['A demo'],
        license: 'MIT',
        homepage: 'https://example.org',
        section: 'gnome',
        group: 'Applications/System',
        kind: 'cli',
        mimeTypes: [],
        extraDepends: { deb: [], rpm: [], apk: [] },
        typelibPackages: {},
        bundlePath: '/p/dist/gjs.js',
        bundleDir: '/p/dist',
        iconFiles: [],
        schemaFiles: [],
        typelibFiles: [],
        formatFiles: {},
        localeFiles: [],
        fontFiles: [],
        extraFiles: {},
        execArgs: [],
        desktopExecArgs: [],
        executables: [],
        outDir: 'ship',
        arch: 'x64',
        app: 'gjs' as const,
        layoutOs: 'linux',
        minGjsVersion: '1.86',
        minNodeVersion: '24',
        ...overrides,
    } as ShipSettings;
}

function payload(entries: Array<[string, number, string]>): PayloadEntry[] {
    return entries.map(([path, mode, data]) => ({ path, mode, data: encoder.encode(data) }));
}

/** Split a package into its gzip members by the magic — enough for two streams of random-looking data. */
async function members(bytes: Uint8Array): Promise<{ control: Uint8Array; data: Uint8Array; dataGzip: Uint8Array }> {
    const starts: number[] = [];
    for (let i = 0; i + 2 < bytes.byteLength; i++) {
        if (bytes[i] === 0x1f && bytes[i + 1] === 0x8b && bytes[i + 2] === 0x08 && bytes[i + 3] === 0) starts.push(i);
    }
    const dataAt = starts[starts.length - 1] as number;
    const controlAt = starts[0] as number;
    // The control member ends where the data member starts, but a stray magic inside compressed
    // bytes is possible, so decode the first member only and trust its own length.
    const dataGzip = bytes.subarray(dataAt);
    const control = await gunzip(bytes.subarray(controlAt, dataAt));
    return { control, data: await gunzip(dataGzip), dataGzip };
}

export default async () => {
    await describe('buildApk', async () => {
        const base = {
            settings: settings(),
            prefix: FORMATS.apk.prefix,
            depends: ['gjs >= 1.86', 'gtk4.0'],
            archLabel: 'x86_64',
            mtime: 1700000000,
        };
        const files = payload([
            ['bin/hello', 0o755, '#!/bin/sh\necho hi\n'],
            ['share/hello/data', 0o644, 'x'.repeat(10)],
        ]);

        await it('writes .PKGINFO with datahash = sha256 of the data stream', async () => {
            const built = await buildApk({ ...base, payload: files });
            const { control, dataGzip } = await members(built);
            const entries = parseTar(control);
            expect(entries.map((e) => e.name)).toStrictEqual(['.PKGINFO']);
            const pkginfo = decoder.decode(entries[0]?.body);
            expect(pkginfo).toContain('pkgname = hello\n');
            expect(pkginfo).toContain('pkgver = 1.0.0-r1\n');
            expect(pkginfo).toContain('arch = x86_64\n');
            expect(pkginfo).toContain('depend = gjs>=1.86\n');
            expect(pkginfo).toContain('depend = gtk4.0\n');
            expect(pkginfo).toContain('size = 28\n');
            expect(pkginfo).toContain(`datahash = ${createHash('sha256').update(dataGzip).digest('hex')}\n`);
        });

        await it('leaves the control tar without an end-of-archive trailer', async () => {
            const built = await buildApk({ ...base, payload: files });
            const { control } = await members(built);
            // One header block + one body block, and nothing after: a trailer would end the
            // whole package at the control stream.
            expect(control.byteLength).toBe(1024);
        });

        await it('stages the payload under the prefix, with parent directories first', async () => {
            const built = await buildApk({ ...base, payload: files });
            const { data } = await members(built);
            const entries = parseTar(data);
            expect(entries.map((e) => e.name)).toContain('usr/bin/hello');
            const names = entries.map((e) => e.name);
            expect(names.indexOf('usr/')).toBeLessThan(names.indexOf('usr/bin/hello'));
            expect(entries.find((e) => e.name === 'usr/bin/hello')?.mode).toBe(0o755);
        });

        await it('adds post-install/post-deinstall only when a cache needs refreshing', async () => {
            const withSchema = payload([['share/glib-2.0/schemas/org.example.gschema.xml', 0o644, '<schemalist/>']]);
            const built = await buildApk({ ...base, payload: withSchema });
            const { control } = await members(built);
            const names = parseTar(control).map((e) => e.name);
            expect(names).toContain('.post-install');
            expect(names).toContain('.post-deinstall');
        });
    });

    await describe('apk spellings', async () => {
        await it('formats a bound without spaces', async () => {
            expect(formatApkDepend('gjs >= 1.86')).toBe('gjs>=1.86');
            expect(formatApkDepend('glib')).toBe('glib');
        });
        await it('maps a prerelease to apk suffixes and refuses the rest', async () => {
            expect(apkVersion('1.2.0~rc.1')).toBe('1.2.0_rc1');
            expect(apkVersion('1.2.0~beta')).toBe('1.2.0_beta');
            expect(apkVersion('1.2.0')).toBe('1.2.0');
            expect(() => apkVersion('1.2.0~nightly.3')).toThrow('apk');
        });
        await it('needs a numeric revision', async () => {
            expect(apkRelease('3')).toBe('3');
            expect(() => apkRelease('1.fc44')).toThrow('apk');
        });
    });
};
