// GJS's `gettext` module in a page. That `--gi-renderer` sends the bare `gettext` here is held by
// `app/browser.spec.ts` of `@gjsify/rolldown-plugin-gjsify`; this bundle is built without the arm.
import { registerDefaultTranslate } from '@gjsify/adwaita-core';
import { POLISH_MO } from '@gjsify/adwaita-core/conformance';
import { describe, expect, it } from '@gjsify/unit';

import Gettext, { addCatalogue } from './gettext.js';
import { mountSharedTree } from './shared-tree-builder.js';

export const GettextTest = async () => {
    await describe('gettext in a browser', async () => {
        await it('answers with the source text before there is a catalogue', () => {
            expect(Gettext.dgettext('gettext-spec', 'Open')).toBe('Open');
            expect(Gettext.dpgettext('gettext-spec', 'state', 'Open')).toBe('Open');
            expect(Gettext.dngettext('gettext-spec', '{n} file', '{n} files', 1)).toBe('{n} file');
            expect(Gettext.dngettext('gettext-spec', '{n} file', '{n} files', 2)).toBe('{n} files');
        });

        await it('reads the domain it is asked for, and the default one without', () => {
            addCatalogue('gettext-spec', POLISH_MO);
            expect(Gettext.gettext('Open')).toBe('Open');
            expect(Gettext.dgettext('gettext-spec', 'Open')).toBe('Otwórz');
            expect(Gettext.domain('gettext-spec').ngettext('{n} file', '{n} files', 5)).toBe('{n} plików');

            const before = Gettext.textdomain(null);
            Gettext.textdomain('gettext-spec');
            try {
                expect(Gettext.gettext('Open')).toBe('Otwórz');
                expect(Gettext.pgettext('state', 'Open')).toBe('Otwarte');
                expect(Gettext.ngettext('{n} file', '{n} files', 3)).toBe('{n} pliki');
            } finally {
                Gettext.textdomain(before);
                registerDefaultTranslate(undefined);
            }
        });

        await it('translates the marked strings of a template in the default domain', () => {
            const before = Gettext.textdomain(null);
            addCatalogue('gettext-spec', POLISH_MO);
            Gettext.textdomain('gettext-spec');
            try {
                const { root, unmount } = mountSharedTree({
                    tag: 'GtkBox',
                    children: [
                        { tag: 'GtkButton', props: { label: 'Open' }, translatable: { label: { context: 'state' } } },
                        { tag: 'GtkButton', props: { label: 'Open' } },
                    ],
                });
                const labels = [...root.querySelectorAll('gtk-button')].map((button) => button.textContent?.trim());
                unmount();
                expect(labels).toStrictEqual(['Otwarte', 'Open']);
            } finally {
                Gettext.textdomain(before);
                registerDefaultTranslate(undefined);
            }
        });
    });
};
