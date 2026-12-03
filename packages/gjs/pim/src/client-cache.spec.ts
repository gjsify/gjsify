import { describe, expect, it } from '@gjsify/unit';
import { createClientCache } from './eds/client-cache.js';

interface Fake {
    id: number;
    die?: () => void;
}

export default async () => {
    await describe('EDS client cache', async () => {
        await it('reuses one client per key', async () => {
            let opened = 0;
            const cache = createClientCache<Fake>(() => {});
            const open = async () => ({ id: ++opened });
            const a = await cache.get('tasks:x', open);
            const b = await cache.get('tasks:x', open);
            expect(a).toBe(b);
            expect(opened).toBe(1);
        });

        await it('reconnects after the backend died', async () => {
            let opened = 0;
            const cache = createClientCache<Fake>((client, onDead) => {
                client.die = onDead;
            });
            const open = async () => ({ id: ++opened });
            const first = await cache.get('tasks:x', open);
            first.die?.();
            const second = await cache.get('tasks:x', open);
            expect(second.id).toBe(2);
            // A late death signal of the old client must not evict its successor.
            first.die?.();
            expect(await cache.get('tasks:x', open)).toBe(second);
        });

        await it('does not cache a failed connect', async () => {
            let calls = 0;
            const cache = createClientCache<Fake>(() => {});
            const open = async () => {
                calls++;
                if (calls === 1) throw new Error('no factory yet');
                return { id: calls };
            };
            try {
                await cache.get('tasks:x', open);
            } catch {
                // expected
            }
            expect((await cache.get('tasks:x', open)).id).toBe(2);
        });
    });
};
