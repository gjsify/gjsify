// `flatpak init --force` must not lose what the config cannot express (#2852).

import { describe, expect, it } from '@gjsify/unit';
import { renderDesktopEntry, renderMetainfoApp, type AppMetadataInputs } from '../../utils/app-metadata.js';
import { mergeDesktopEntry, mergeMetainfo } from './keep-handwritten.js';

/** Every field the renderers read, so a key they write but the merge does not know shows up twice. */
const FULL: AppMetadataInputs = {
    appId: 'org.example.New',
    name: 'New',
    command: 'new',
    kind: 'app',
    configKey: 'gjsify.flatpak',
    metadata: {
        summary: 'Says hello',
        summaryTranslatorHint: 'Short',
        description: [{ p: 'One', translatorHint: 'First' }, { ul: ['a', 'b'] }],
        developer: { id: 'org.example', name: 'Ex', email: 'a@example.org' },
        license: { project: 'MIT' },
        iconRemote: 'https://example.org/i.png',
        homepageUrl: 'https://example.org',
        bugtrackerUrl: 'https://example.org/bugs',
        vcsBrowserUrl: 'https://example.org/src',
        donationUrl: 'https://example.org/give',
        translateUrl: 'https://example.org/l10n',
        contentRating: { attributes: { 'social-chat': 'intense' } },
        categories: ['Utility'],
        keywords: ['hello'],
        kudos: ['ModernToolkit'],
        branding: { accentLight: '#ffffff', accentDark: '#000000' },
        screenshots: [{ url: 'https://example.org/s.png', caption: 'Main' }],
        releases: [{ version: '1.0.0', date: '2026-01-01', description: 'First' }],
        provides: { mimetypes: ['text/plain'], dbus: [{ type: 'user', id: 'org.example.New' }] },
        supports: { controls: ['touch'], internet: 'always' },
        requires: { displayLengthMin: 360, controls: ['keyboard'], internet: 'always' },
        recommends: { displayLengthMin: 480, controls: ['pointing'] },
        aiInvolvement: { level: 'assisted', disclosure: 'Some.' },
    },
};
const BARE: AppMetadataInputs = { ...FULL, metadata: { summary: 'Says hello' } };

export default async () => {
    await describe('mergeDesktopEntry', async () => {
        await it('changes nothing in a file the generator wrote', async () => {
            const generated = renderDesktopEntry(FULL);
            expect(mergeDesktopEntry(generated, generated)).toStrictEqual({ text: generated, kept: [] });
        });

        await it('keeps vendor keys, translations, actions and comments, and is stable', async () => {
            const existing = [
                '# SPDX-License-Identifier: MIT',
                '[Desktop Entry]',
                'Name=Old',
                'Name[de]=Neu',
                '# Read by the phone shell',
                'X-Phone-Keyboard=fit',
                'Actions=compose;',
                '',
                '[Desktop Action compose]',
                'Name=Compose',
                'Exec=new --compose',
                '',
            ].join('\n');
            const generated = renderDesktopEntry(FULL);
            const merged = mergeDesktopEntry(generated, existing);
            expect(merged.kept).toStrictEqual(['Name[de]', 'X-Phone-Keyboard', 'Actions', '[Desktop Action compose]']);
            expect(merged.text).toBe(
                [
                    '# SPDX-License-Identifier: MIT',
                    generated.trimEnd(),
                    'Name[de]=Neu',
                    '# Read by the phone shell',
                    'X-Phone-Keyboard=fit',
                    'Actions=compose;',
                    '',
                    '[Desktop Action compose]',
                    'Name=Compose',
                    'Exec=new --compose',
                    '',
                ].join('\n'),
            );
            expect(mergeDesktopEntry(generated, merged.text).text).toBe(merged.text);
        });

        await it('drops a generated key the config no longer sets', async () => {
            const merged = mergeDesktopEntry(renderDesktopEntry(BARE), renderDesktopEntry(FULL));
            expect(merged.text).toBe(renderDesktopEntry(BARE));
        });
    });

    await describe('mergeMetainfo', async () => {
        await it('changes nothing in a file the generator wrote', async () => {
            const generated = renderMetainfoApp(FULL);
            expect(mergeMetainfo(generated, generated)).toStrictEqual({ text: generated, kept: [] });
        });

        await it('drops generated elements the config no longer sets', async () => {
            expect(mergeMetainfo(renderMetainfoApp(BARE), renderMetainfoApp(FULL)).text).toBe(renderMetainfoApp(BARE));
        });

        const REPLACES = '  <replaces>\n    <id>org.example.Old</id>\n  </replaces>\n';
        const existing = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Copyright 2020 Ex -->
<!-- SPDX-License-Identifier: CC0-1.0 -->
<component type="desktop-application">
  <id>org.example.Old</id>
  <name>Old</name>
  <name xml:lang="de">Alt</name>
  <launchable type="desktop-id">org.example.Old.desktop</launchable>
  <url type="contact">https://example.org/contact</url>
  <!-- the ID before the rename -->
${REPLACES}  <provides>
    <binary>old</binary>
    <id>org.example.Old</id>
  </provides>
  <custom>
    <value key="gjsify::ai-involvement">none</value>
    <value key="Vendor::x">1 &lt; 2</value>
  </custom>
</component>
`;

        await it('keeps the former ID of a renamed app, and is stable', async () => {
            const generated = renderMetainfoApp(BARE);
            const { text, kept } = mergeMetainfo(generated, existing);
            expect(kept).toStrictEqual([
                '<name xml:lang="de">',
                '<url type="contact">',
                '<replaces>',
                '<provides><id>',
                '<custom><value key="Vendor::x">',
            ]);
            expect(text).toContain(`  <!-- the ID before the rename -->\n${REPLACES}`);
            expect(text).toContain('    <binary>new</binary>\n    <id>org.example.Old</id>\n  </provides>\n');
            expect(text).toContain('  <custom>\n    <value key="Vendor::x">1 &lt; 2</value>\n  </custom>\n');
            expect(text).toContain('<!-- SPDX-License-Identifier: CC0-1.0 -->\n<component');
            expect(text).not.toContain('<binary>old');
            expect(text).not.toContain('Old.desktop');
            expect(text).not.toContain('Copyright 2020');
            expect(mergeMetainfo(generated, text).text).toBe(text);
        });

        await it('refuses a file it cannot read', async () => {
            expect(() => mergeMetainfo(renderMetainfoApp(BARE), '<component><id></component>')).toThrow();
            expect(() => mergeMetainfo(renderMetainfoApp(BARE), 'not xml')).toThrow();
        });
    });
};
