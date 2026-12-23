import { describe, it, expect } from '@gjsify/unit';

import { isPidAlive } from './pid-alive.js';

export default async () => {
    await describe('isPidAlive', async () => {
        await it('this process is alive', async () => {
            expect(isPidAlive(process.pid)).toBe(true);
        });

        await it('a pid beyond every default pid_max is not', async () => {
            expect(isPidAlive(2 ** 22 + 1001)).toBe(false);
        });
    });
};
