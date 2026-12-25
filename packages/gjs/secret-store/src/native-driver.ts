// The `keychain` (macOS) and `wincred` (Windows) drivers (ADR 0152). One implementation over
// `GjsifySecret` (`@gjsify/secret-store-native`), a small C library that talks to Security.framework
// or to wincred; the two drivers differ in their name and in what the install hint says.
//
// The library does the OS work on a worker thread (`*_async` + `*_finish`), so a keychain prompt
// never blocks the main loop. A secret is handed to it and comes back, and appears nowhere else: an
// error carries the operation and the OS's own message, never the value.

import type { SecretStore, SecretStoreDriver } from './types.js';

/** What the driver uses of one `GjsifySecret.Store` (generated typings do not exist for this namespace). */
export interface NativeStoreHandle {
    get_async(key: string, cancellable: null, callback: (source: unknown, result: unknown) => void): void;
    get_finish(result: unknown): string | null;
    set_async(
        key: string,
        secret: string,
        cancellable: null,
        callback: (source: unknown, result: unknown) => void,
    ): void;
    set_finish(result: unknown): boolean;
    delete_async(key: string, cancellable: null, callback: (source: unknown, result: unknown) => void): void;
    delete_finish(result: unknown): boolean;
    keys_async(cancellable: null, callback: (source: unknown, result: unknown) => void): void;
    keys_finish(result: unknown): string[] | null;
    clear_async(cancellable: null, callback: (source: unknown, result: unknown) => void): void;
    clear_finish(result: unknown): boolean;
}

/** `gi://GjsifySecret`, or `undefined` when the typelib is not installed on this host. */
export interface NativeSecretNamespace {
    Store: { new: (namespace: string) => NativeStoreHandle };
}

export interface NativeDriverOptions {
    driver: 'keychain' | 'wincred';
    secret: NativeSecretNamespace | undefined;
    /** Which package provides the library on this OS, for the error that names the missing piece. */
    nativePackage: string;
    /** The architecture of this OS that has no library, for the same error. */
    unsupported?: string;
}

function asyncCall<T>(
    start: (callback: (source: unknown, result: unknown) => void) => void,
    finish: (result: unknown) => T,
): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        try {
            start((_source, result) => {
                try {
                    resolve(finish(result));
                } catch (error) {
                    reject(error);
                }
            });
        } catch (error) {
            reject(error);
        }
    });
}

export function createNativeDriver(options: NativeDriverOptions): SecretStoreDriver {
    const { driver, secret, nativePackage, unsupported } = options;
    const prefix = `@gjsify/secret-store (${driver})`;
    const info = { driver, persistent: true, encryptedAtRest: true } as const;

    const failure = (what: string, cause: unknown): Error =>
        new Error(`${prefix}: ${what} failed: ${cause instanceof Error ? cause.message : 'unknown error'}`);

    return {
        info,
        async open(namespace: string): Promise<SecretStore> {
            if (!secret) {
                throw new Error(
                    `${prefix}: the GjsifySecret typelib is not installed on this host. ` +
                        `It ships in ${nativePackage}, an optional dependency of @gjsify/secret-store-native; ` +
                        `check that it is present in node_modules.${unsupported ? ` ${unsupported}` : ''}`,
                );
            }
            let store: NativeStoreHandle;
            try {
                store = secret.Store.new(namespace);
            } catch (error) {
                // The typelib was found but its shared library could not be loaded.
                throw new Error(
                    `${prefix}: the GjsifySecret library could not be loaded: ${error instanceof Error ? error.message : 'unknown error'}`,
                );
            }

            return {
                namespace,
                async get(key) {
                    try {
                        const value = await asyncCall(
                            (callback) => store.get_async(key, null, callback),
                            (result) => store.get_finish(result),
                        );
                        return value === null || value === undefined ? null : value;
                    } catch (error) {
                        throw failure('reading a secret', error);
                    }
                },
                async set(key, value) {
                    try {
                        await asyncCall(
                            (callback) => store.set_async(key, value, null, callback),
                            (result) => store.set_finish(result),
                        );
                    } catch (error) {
                        throw failure('storing a secret', error);
                    }
                },
                async delete(key) {
                    try {
                        await asyncCall(
                            (callback) => store.delete_async(key, null, callback),
                            (result) => store.delete_finish(result),
                        );
                    } catch (error) {
                        throw failure('deleting a secret', error);
                    }
                },
                async keys() {
                    try {
                        const keys = await asyncCall(
                            (callback) => store.keys_async(null, callback),
                            (result) => store.keys_finish(result),
                        );
                        return [...(keys ?? [])].sort();
                    } catch (error) {
                        throw failure('listing the keys', error);
                    }
                },
                async clear() {
                    // The library removes every item and lists again; it fails if some stayed.
                    try {
                        await asyncCall(
                            (callback) => store.clear_async(null, callback),
                            (result) => store.clear_finish(result),
                        );
                    } catch (error) {
                        throw failure('clearing the namespace', error);
                    }
                },
            };
        },
    };
}
