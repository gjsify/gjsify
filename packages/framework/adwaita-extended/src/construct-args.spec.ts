import { describe, expect, it } from '@gjsify/unit';

import { flagArg, optionalTextArg, textArg } from './construct-args.js';

const props = { css_name: null, cssName: null };

export default async () => {
    await describe('construct arguments', async () => {
        await it('keeps a real string and drops a properties object', async () => {
            expect(textArg('Garden')).toBe('Garden');
            expect(textArg(props)).toBe('');
            expect(textArg(undefined, 'fallback')).toBe('fallback');
            expect(textArg('', 'fallback')).toBe('');
        });

        await it('reads an optional colour', async () => {
            expect(optionalTextArg('#3584e4')).toBe('#3584e4');
            expect(optionalTextArg(props)).toBe(null);
            expect(optionalTextArg(null)).toBe(null);
        });

        await it('takes only true as a flag', async () => {
            expect(flagArg(true)).toBe(true);
            expect(flagArg(false)).toBe(false);
            expect(flagArg(props)).toBe(false);
            expect(flagArg(1)).toBe(false);
        });
    });
};
