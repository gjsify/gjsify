import { describe, expect, it } from '@gjsify/unit';
import {
    PROFILE_ENV,
    baseIdOf,
    deriveIdentity,
    developMetainfo,
    developSchema,
    developSchemaFileName,
    developmentVersion,
    parseProfile,
} from './profile.js';

const base = { appId: 'eu.jumplink.Lotsman', name: 'Lotsman', version: '0.7.0' };

export default async () => {
    await describe('profile', async () => {
        await it('only accepts known profiles', async () => {
            expect(parseProfile('development', 't')).toBe('development');
            expect(parseProfile('default', 't')).toBe('default');
            expect(parseProfile(undefined, 't')).toBeUndefined();
            expect(parseProfile('', 't')).toBeUndefined();
            expect(() => parseProfile('nightly', 't')).toThrow('t: "nightly" is not a build profile');
            expect(PROFILE_ENV).toBe('GJSIFY_PROFILE');
        });

        await it('leaves the default identity alone', async () => {
            expect(deriveIdentity(base, 'default', 'v0.7.0-3-gabc1234')).toStrictEqual(base);
        });

        await it('derives the development id, name and version, idempotently', async () => {
            const devel = deriveIdentity(base, 'development', 'v0.7.0-3-gabc1234');
            expect(devel).toStrictEqual({
                appId: 'eu.jumplink.Lotsman.Devel',
                name: 'Lotsman (Dev)',
                version: '0.7.0-3-gabc1234',
            });
            expect(deriveIdentity(devel, 'development', 'v0.7.0-3-gabc1234')).toStrictEqual(devel);
            expect(baseIdOf(devel.appId)).toBe('eu.jumplink.Lotsman');
            expect(baseIdOf(base.appId)).toBe(base.appId);
        });

        await it('puts the git hash into the version', async () => {
            expect(developmentVersion('0.7.0', 'v0.7.0-3-gabc1234')).toBe('0.7.0-3-gabc1234');
            expect(developmentVersion('0.7.0', 'v0.7.0')).toBe('0.7.0');
            expect(developmentVersion('0.7.0', 'v0.7.0-3-gabc1234-dirty')).toBe('0.7.0-3-gabc1234-dirty');
            expect(developmentVersion('0.7.0', 'abc1234')).toBe('0.7.0-gabc1234');
            expect(developmentVersion('0.7.0', 'nightly-2-gabc1234')).toBe('0.7.0-gabc1234');
            expect(developmentVersion('0.7.0', undefined)).toBe('0.7.0');
            expect(developmentVersion('0.7.0', '')).toBe('0.7.0');
        });

        await it('moves a GSettings schema and its path to the Devel id', async () => {
            const xml =
                '<schema id="eu.jumplink.Lotsman" path="/eu/jumplink/Lotsman/"><schema id="eu.jumplink.Lotsman.Sub" path="/eu/jumplink/Lotsman/sub/">';
            const out = developSchema(xml, 'eu.jumplink.Lotsman', 'eu.jumplink.Lotsman.Devel');
            expect(out).toContain('id="eu.jumplink.Lotsman.Devel"');
            expect(out).toContain('path="/eu/jumplink/Lotsman/Devel/"');
            expect(out).toContain('id="eu.jumplink.Lotsman.Devel.Sub"');
            expect(
                developSchemaFileName(
                    'eu.jumplink.Lotsman.gschema.xml',
                    'eu.jumplink.Lotsman',
                    'eu.jumplink.Lotsman.Devel',
                ),
            ).toBe('eu.jumplink.Lotsman.Devel.gschema.xml');
        });

        await it('renders a hand metainfo as the Devel component', async () => {
            const xml = [
                '<component type="desktop-application">',
                '  <id>eu.jumplink.Lotsman</id>',
                '  <name>Lotsman</name>',
                '  <name xml:lang="de">Lotsman</name>',
                '  <developer id="eu.jumplink">',
                '    <name>JumpLink</name>',
                '  </developer>',
                '  <launchable type="desktop-id">eu.jumplink.Lotsman.desktop</launchable>',
                '</component>',
            ].join('\n');
            const out = developMetainfo(xml, 'eu.jumplink.Lotsman', 'eu.jumplink.Lotsman.Devel');
            expect(out).toContain('<id>eu.jumplink.Lotsman.Devel</id>');
            expect(out).toContain('<launchable type="desktop-id">eu.jumplink.Lotsman.Devel.desktop</launchable>');
            expect(out).toContain('<name>Lotsman (Dev)</name>');
            expect(out).toContain('<name>JumpLink</name>');
        });
    });
};
