import { describe, expect, it } from '@gjsify/unit';
import { gjsSwallowedFlag } from './run-gjs.js';

export default async () => {
    await describe('gjsSwallowedFlag', async () => {
        await it("finds gjs's own --profile in both spellings", async () => {
            expect(gjsSwallowedFlag(['serve', '--profile', 'development'])).toBe('--profile');
            expect(gjsSwallowedFlag(['--profile=development'])).toBe('--profile=development');
        });

        await it('leaves other flags and everything after a literal -- alone', async () => {
            expect(gjsSwallowedFlag(['--profiles', '--port', '8080'])).toBe(undefined);
            expect(gjsSwallowedFlag(['--', '--profile'])).toBe(undefined);
            expect(gjsSwallowedFlag([])).toBe(undefined);
        });
    });
};
