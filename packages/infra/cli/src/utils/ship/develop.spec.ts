import { describe, expect, it } from '@gjsify/unit';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { applyDevelopmentProfile } from './develop.js';
import { resolveShipSettings, type SettingsInput } from './settings.js';

export default async () => {
    await describe('development profile payload', async () => {
        await it('derives the identity, rewrites the icon and schema, keeps the symbolic icon', async () => {
            const dir = mkdtempSync(join(tmpdir(), 'gjsify-devel-spec-'));
            try {
                const icon = join(dir, 'eu.example.App.svg');
                const symbolic = join(dir, 'eu.example.App-symbolic.svg');
                const schema = join(dir, 'eu.example.App.gschema.xml');
                writeFileSync(icon, '<svg width="64" height="64"></svg>');
                writeFileSync(symbolic, '<svg width="16" height="16"></svg>');
                writeFileSync(schema, '<schema id="eu.example.App" path="/eu/example/App/"/>');
                const input: SettingsInput = {
                    projectDir: dir,
                    pkg: { name: 'app', version: '1.0.0', license: 'MIT', author: 'A <a@example.org>' },
                    ship: { appId: 'eu.example.App', name: 'App' },
                    flatpak: {},
                    app: 'gjs',
                    cli: { layoutOs: 'linux' },
                    profile: 'development',
                    describe: 'v1.0.0-2-gabc1234',
                    discovered: {
                        bundlePath: join(dir, 'a.js'),
                        bundleDir: dir,
                        bundleFiles: ['a.js'],
                        iconFiles: [icon, symbolic],
                        schemaFiles: [schema],
                        typelibFiles: [],
                        formatFiles: {},
                        localeFiles: [],
                        fontFiles: [],
                    },
                };
                const { settings, metadata } = resolveShipSettings(input);
                expect(settings.appId).toBe('eu.example.App.Devel');
                expect(settings.name).toBe('App (Dev)');
                expect(metadata.name).toBe('App (Dev)');
                expect(settings.version).toBe('1.0.0~2.gabc1234');
                applyDevelopmentProfile(settings);
                expect(readFileSync(settings.iconFiles[0]!, 'utf-8')).toContain('gjsify-devel-pattern');
                expect(settings.iconFiles[1]).toBe(symbolic);
                expect(basename(settings.schemaFiles[0]!)).toBe('eu.example.App.Devel.gschema.xml');
                expect(readFileSync(settings.schemaFiles[0]!, 'utf-8')).toContain('id="eu.example.App.Devel"');
                const plain = resolveShipSettings({ ...input, profile: undefined, describe: undefined });
                expect(plain.settings.appId).toBe('eu.example.App');
                expect(plain.settings.version).toBe('1.0.0');
            } finally {
                rmSync(dir, { recursive: true, force: true });
            }
        });
    });
};
