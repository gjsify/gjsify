// `import '@gjsify/secret-store/wincred'` installs the Windows Credential Manager driver (ADR 0152).
// Items are generic credentials: target `org.gjsify.SecretStore:<namespace>/<key>` (namespace percent-encoded), at most 2560 bytes.

import secretNamespace from 'gi://GjsifySecret?version=1.0&optional';

import { createNativeDriver, type NativeSecretNamespace } from './native-driver.js';
import { useSecretStoreDriver } from './secret-store.js';

/** Install the driver again, e.g. after a test removed it. Importing this module already did. */
export function installWincredDriver(): void {
    useSecretStoreDriver(
        createNativeDriver({
            driver: 'wincred',
            secret: secretNamespace as NativeSecretNamespace | undefined,
            nativePackage: '@gjsify/secret-store-native-win32-x64',
        }),
    );
}

installWincredDriver();
