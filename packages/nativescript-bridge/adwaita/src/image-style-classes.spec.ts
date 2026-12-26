import { describe, expect, it } from '@gjsify/unit';

import { adwaitaNsAccentColor } from './widgets/accent-theme.js';
import { imageClassColor, inheritedImageColor } from './widgets/image-style-classes.js';

export default async () => {
    await describe('imageClassColor', async () => {
        await it('is null when no class names a colour', () => {
            expect(imageClassColor([], 'blue', 'light')).toBe(null);
            expect(imageClassColor(['dim-label', 'heading'], 'blue', 'dark')).toBe(null);
        });

        await it('resolves accent per scheme to the standalone colour', () => {
            expect(imageClassColor(['accent'], 'blue', 'light')).toBe(adwaitaNsAccentColor('blue', 'shade'));
            expect(imageClassColor(['accent'], 'blue', 'dark')).toBe(adwaitaNsAccentColor('blue', 'standalone-dark'));
        });

        await it('follows the accent', () => {
            expect(imageClassColor(['accent'], 'red', 'light')).toBe(adwaitaNsAccentColor('red', 'shade'));
        });

        await it('resolves a status per scheme, over the accent', () => {
            expect(imageClassColor(['success'], 'blue', 'light')).toBe('#007c3d');
            expect(imageClassColor(['accent', 'error'], 'red', 'dark')).toBe('#ff938c');
        });
    });

    await describe('inheritedImageColor', async () => {
        await it('takes the nearest widget around the icon that names a colour', () => {
            const list = { className: 'boxed-list error' };
            const row = { className: 'adw-row warning', parent: list };
            expect(inheritedImageColor({ parent: row }, 'blue', 'light')).toBe('#905400');
            expect(inheritedImageColor(list, 'blue', 'light')).toBe('#c30000');
        });

        await it('is white in a suggested button row and red in a destructive one', () => {
            const row = (style: string) => ({
                parent: { className: `adw-row adw-action-row adw-button-row ${style}` },
            });
            expect(inheritedImageColor(row('suggested-action'), 'green', 'dark')).toBe('#ffffff');
            expect(inheritedImageColor(row('destructive-action'), 'blue', 'light')).toBe('#c30000');
            expect(inheritedImageColor(row('destructive-action'), 'blue', 'dark')).toBe('#ff938c');
        });

        await it('is null when none does, as in a plain button row', () => {
            expect(inheritedImageColor({ className: 'adw-row' }, 'blue', 'light')).toBe(null);
            expect(inheritedImageColor({ className: 'adw-row adw-button-row' }, 'orange', 'light')).toBe(null);
            expect(inheritedImageColor(undefined, 'blue', 'light')).toBe(null);
        });
    });
};
