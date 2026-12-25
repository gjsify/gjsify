// `import '@gjsify/secret-store/keychain'` installs the macOS Keychain driver (ADR 0152).
// Items are generic passwords: service `org.gjsify.SecretStore:<namespace>`, account `<key>`.

import secretNamespace from 'gi://GjsifySecret?version=1.0&optional';

import { createNativeDriver, type NativeSecretNamespace } from './native-driver.js';
import { useSecretStoreDriver } from './secret-store.js';

/** Install the driver again, e.g. after a test removed it. Importing this module already did. */
export function installKeychainDriver(): void {
    useSecretStoreDriver(
        createNativeDriver({
            driver: 'keychain',
            secret: secretNamespace as NativeSecretNamespace | undefined,
            nativePackage: '@gjsify/secret-store-native-darwin-arm64',
            unsupported: 'Intel Macs (darwin-x64) are not supported: there is no prebuild for them.',
        }),
    );
}

installKeychainDriver();
