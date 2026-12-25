// The keychain / wincred driver's TypeScript half, over a fake `GjsifySecret` that behaves like the
// library (async/finish pairs, namespaces, missing -> null). The OS half is the real-store suite
// (native.gjs.spec.ts) and the native package's own contract test.

import { describe, expect, it } from '@gjsify/unit';

import { createNativeDriver, type NativeSecretNamespace, type NativeStoreHandle } from './native-driver.js';

const SECRET = 'dummy-secret-value';

function fakeNamespace(options: { failWith?: string } = {}): NativeSecretNamespace {
    const items = new Map<string, string>();
    const done = (callback: (source: unknown, result: unknown) => void, value: unknown): void =>
        callback(null, { value });
    const finish = <T>(result: unknown): T => {
        const { value } = result as { value: unknown };
        if (value instanceof Error) throw value;
        return value as T;
    };
    return {
        Store: {
            new: (namespace: string): NativeStoreHandle => {
                const id = (key: string) => `${namespace}\u0000${key}`;
                const fail = options.failWith ? new Error(options.failWith) : undefined;
                return {
                    get_async: (key, _c, cb) => done(cb, fail ?? items.get(id(key)) ?? null),
                    get_finish: finish,
                    set_async: (key, secret, _c, cb) =>
                        fail ? done(cb, fail) : (items.set(id(key), secret), done(cb, true)),
                    set_finish: finish,
                    delete_async: (key, _c, cb) => (items.delete(id(key)), done(cb, fail ?? true)),
                    delete_finish: finish,
                    keys_async: (_c, cb) =>
                        done(
                            cb,
                            fail ??
                                [...items.keys()]
                                    .filter((k) => k.startsWith(`${namespace}\u0000`))
                                    .map((k) => k.slice(namespace.length + 1)),
                        ),
                    keys_finish: finish,
                    clear_async: (_c, cb) => {
                        for (const k of items.keys()) if (k.startsWith(`${namespace}\u0000`)) items.delete(k);
                        done(cb, fail ?? true);
                    },
                    clear_finish: finish,
                };
            },
        },
    };
}

async function messageOf(work: () => Promise<unknown>): Promise<string> {
    try {
        await work();
    } catch (error) {
        return (error as Error).message;
    }
    return '';
}

export default async () => {
    await describe('native driver (keychain / wincred), over a fake GjsifySecret', async () => {
        await it('reports its own name, persistent and encrypted at rest', async () => {
            for (const driver of ['keychain', 'wincred'] as const) {
                const { info } = createNativeDriver({ driver, secret: fakeNamespace(), nativePackage: 'x' });
                expect(info.driver).toBe(driver);
                expect(info.persistent).toBe(true);
                expect(info.encryptedAtRest).toBe(true);
            }
        });

        await it('round trip, missing -> null, replace, sorted keys, delete, clear, namespace isolation', async () => {
            const driver = createNativeDriver({ driver: 'keychain', secret: fakeNamespace(), nativePackage: 'x' });
            const a = await driver.open('a');
            const b = await driver.open('b');
            expect(await a.get('missing')).toBe(null);
            await a.set('imap', SECRET);
            expect((await a.get('imap')) === SECRET).toBe(true);
            await a.set('imap', 'second');
            expect((await a.get('imap')) === 'second').toBe(true);
            await a.set('smtp', SECRET);
            expect((await a.keys()).join(',')).toBe('imap,smtp');
            expect((await b.keys()).length).toBe(0);
            await a.delete('smtp');
            expect(await a.get('smtp')).toBe(null);
            await b.set('imap', 'other');
            await a.clear();
            expect((await a.keys()).length).toBe(0);
            expect((await b.get('imap')) === 'other').toBe(true);
        });

        await it('without the typelib open() throws naming the driver and the package, no fallback', async () => {
            const driver = createNativeDriver({
                driver: 'wincred',
                secret: undefined,
                nativePackage: '@gjsify/secret-store-native-win32-x64',
            });
            const message = await messageOf(() => driver.open('ns'));
            expect(message.includes('(wincred)')).toBe(true);
            expect(message.includes('@gjsify/secret-store-native-win32-x64')).toBe(true);
        });

        await it('the error names an architecture that has no library', async () => {
            const driver = createNativeDriver({
                driver: 'keychain',
                secret: undefined,
                nativePackage: 'x',
                unsupported: 'Intel Macs (darwin-x64) are not supported.',
            });
            const message = await messageOf(() => driver.open('ns'));
            expect(message.includes('Intel Macs (darwin-x64) are not supported.')).toBe(true);
        });

        await it('a library that cannot be loaded is named, with its cause', async () => {
            const secret: NativeSecretNamespace = {
                Store: {
                    new: () => {
                        throw new Error('libgjsifysecret.dylib: image not found');
                    },
                },
            };
            const message = await messageOf(() =>
                createNativeDriver({ driver: 'keychain', secret, nativePackage: 'x' }).open('ns'),
            );
            expect(message.includes('(keychain)')).toBe(true);
            expect(message.includes('image not found')).toBe(true);
        });

        await it('an OS failure carries the operation and the OS message, never the secret', async () => {
            const driver = createNativeDriver({
                driver: 'wincred',
                secret: fakeNamespace({
                    failWith: 'the secret is 2561 bytes; Credential Manager keeps at most 2560 bytes',
                }),
                nativePackage: 'x',
            });
            const store = await driver.open('ns');
            const message = await messageOf(() => store.set('k', SECRET));
            expect(message.includes('storing a secret failed')).toBe(true);
            expect(message.includes('2560')).toBe(true);
            expect(message.includes(SECRET)).toBe(false);
        });
    });
};
