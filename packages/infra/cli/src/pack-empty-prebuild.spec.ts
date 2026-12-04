// A per-platform native package must not be publishable without its prebuild.
//
// @gjsify/sherpa-native-linux-arm64@0.64.62 reached npm as 3 files / 4 KB: the
// repo-side exemption kept every gate green and the sweep packed what was on disk.

import { describe, expect, it } from '@gjsify/unit';
import { emptyPrebuildFinding } from './commands/pack.js';

const perTarget = {
    name: '@gjsify/x-native-linux-arm64',
    os: ['linux'],
    cpu: ['arm64'],
    gjsify: { prebuilds: 'prebuilds' },
};

export default async () => {
    await describe('emptyPrebuildFinding', async () => {
        await it('flags a per-target package that packs no prebuild file', async () => {
            const msg = emptyPrebuildFinding(perTarget, ['package.json', 'README.md']);
            expect(msg).toContain('@gjsify/x-native-linux-arm64');
            expect(msg).toContain('prebuilds/');
        });
        await it('passes once a file sits under the prebuilds directory', async () => {
            expect(emptyPrebuildFinding(perTarget, ['package.json', 'prebuilds/linux-arm64/libx.so'])).toBe(null);
        });
        await it('accepts a "./prebuilds/" spelling of the directory', async () => {
            const pkg = { ...perTarget, gjsify: { prebuilds: './prebuilds/' } };
            expect(emptyPrebuildFinding(pkg, ['prebuilds/linux-arm64/libx.so'])).toBe(null);
        });
        await it('does not apply to a bridge without os/cpu', async () => {
            const { os: _os, cpu: _cpu, ...bridge } = perTarget;
            expect(emptyPrebuildFinding(bridge, ['package.json'])).toBe(null);
        });
        await it('does not apply to a package without a prebuilds directory', async () => {
            expect(emptyPrebuildFinding({ name: 'p', os: ['linux'], cpu: ['x64'] }, ['package.json'])).toBe(null);
        });
    });
};
