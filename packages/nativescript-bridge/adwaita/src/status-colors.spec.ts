// Recomputes the literals `theme/adwaita.css` carries for `.success`, `.warning` and `.error`; the
// same six stand in `scripts/check-nativescript-accent-rules.mjs`, which holds the theme to them.

import { describe, expect, it } from '@gjsify/unit';

import { ADWAITA_NS_STATUS_CLASSES, adwaitaNsStatusColor, isAdwStatusClass } from './widgets/status-colors.js';

export default async () => {
    await describe('status colours', async () => {
        await it('names the three status classes and nothing else', () => {
            expect(ADWAITA_NS_STATUS_CLASSES.every(isAdwStatusClass)).toBe(true);
            expect(isAdwStatusClass('accent')).toBe(false);
        });

        await it('goes darker on a light page and lighter on a dark one', () => {
            expect(ADWAITA_NS_STATUS_CLASSES.map((name) => adwaitaNsStatusColor(name, false)).join()).toBe(
                '#c30000,#905400,#007c3d',
            );
            expect(ADWAITA_NS_STATUS_CLASSES.map((name) => adwaitaNsStatusColor(name, true)).join()).toBe(
                '#ff938c,#ffc252,#78e9ab',
            );
        });
    });
};
