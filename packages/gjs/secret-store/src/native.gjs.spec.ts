// The keychain / wincred drivers against the REAL OS store: the macOS login keychain or the Windows
// Credential Manager. On any other host, or where the GjsifySecret typelib is not installed, the
// suite SKIPS with its reason printed. The vectors are the libsecret suite's, plus a non-ASCII
// secret and key, and on Windows the oversize refusal. A test-only namespace, removed before and
// after. The values are dummies.

import { describe, expect, it } from '@gjsify/unit';

import { createNativeDriver, type NativeSecretNamespace } from './native-driver.js';
import type { SecretStore } from './types.js';

const VALUE = 'dummy-secret-value';
const NON_ASCII_KEY = 'schlüssel-ü-日本';
const NON_ASCII_VALUE = 'pässwörd-🔑-日本語';

async function loadNamespace(): Promise<NativeSecretNamespace | undefined> {
    try {
        const loaded = await import('gi://GjsifySecret?version=1.0');
        return (loaded.default ?? loaded) as unknown as NativeSecretNamespace;
    } catch {
        return undefined;
    }
}

function hostDriver(): 'keychain' | 'wincred' | null {
    const platform = (globalThis as { process?: { platform?: string } }).process?.platform;
    return platform === 'darwin' ? 'keychain' : platform === 'win32' ? 'wincred' : null;
}

export default async () => {
    const driverName = hostDriver();
    const secret = driverName ? await loadNamespace() : undefined;
    if (!driverName || !secret) {
        await describe('keychain / wincred driver (real OS store)', async () => {
            await it.skip(
                driverName
                    ? 'SKIPPED, the GjsifySecret typelib is not installed on this host'
                    : 'SKIPPED, this host is neither macOS nor Windows',
                async () => {},
            );
        });
        return;
    }

    const run = `gjsify-test-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const driver = createNativeDriver({ driver: driverName, secret, nativePackage: 'the native package' });
    const open = (name: string): Promise<SecretStore> => driver.open(`${run}/${name}`);

    await describe(`${driverName} driver (real OS store)`, async () => {
        await it('sets, gets, replaces; a missing key reads null; keys list without values', async () => {
            const store = await open('a');
            try {
                expect(await store.get('k')).toBe(null);
                await store.set('k', VALUE);
                expect((await store.get('k')) === VALUE).toBe(true);
                await store.set('k', 'second');
                expect((await store.get('k')) === 'second').toBe(true);
                await store.set('k2', VALUE);
                expect((await store.keys()).join(',')).toBe('k,k2');
            } finally {
                await store.clear();
            }
        });

        await it('keeps namespaces apart and clear() only touches its own', async () => {
            const a = await open('iso-a');
            const b = await open('iso-b');
            try {
                await a.set('k', VALUE);
                await b.set('k', 'other');
                expect((await a.get('k')) === VALUE).toBe(true);
                await a.clear();
                expect((await a.keys()).length).toBe(0);
                expect((await b.get('k')) === 'other').toBe(true);
            } finally {
                await a.clear();
                await b.clear();
            }
        });

        await it('round-trips a non-ASCII secret under a non-ASCII key', async () => {
            const store = await open('utf8');
            try {
                await store.set(NON_ASCII_KEY, NON_ASCII_VALUE);
                expect((await store.get(NON_ASCII_KEY)) === NON_ASCII_VALUE).toBe(true);
                expect((await store.keys()).includes(NON_ASCII_KEY)).toBe(true);
            } finally {
                await store.clear();
            }
        });

        if (driverName === 'wincred') {
            await it('refuses a secret over 2560 bytes, without echoing it and storing nothing', async () => {
                const store = await open('big');
                try {
                    let message = '';
                    try {
                        await store.set('big', 'x'.repeat(2561));
                    } catch (error) {
                        message = (error as Error).message;
                    }
                    expect(message.includes('2560')).toBe(true);
                    expect(message.includes('xxxxxxxx')).toBe(false);
                    expect(await store.get('big')).toBe(null);
                } finally {
                    await store.clear();
                }
            });
        }
    });
};
