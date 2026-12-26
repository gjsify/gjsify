# @gjsify/secret-store

Secrets an app owns: a password the user typed, a refresh token from the app's own OAuth flow. One store per namespace, one driver per platform ([ADR 0152](../../../docs/adr/0152-app-owned-secrets-get-their-own-seam.md)).

Part of the [gjsify](https://github.com/gjsify/gjsify) project. **Tier 3 (experimental, ADR 0003)**: the interface, the `memory` driver and the GJS `libsecret` driver (unsandboxed Linux); the Android Keystore driver ships as [`@gjsify/native-secret-store-bridge`](../../nativescript-bridge/secret-store) (NativeScript, Android only); the Flatpak `portal-secret` driver is the same GJS driver (libsecret's file backend over `org.freedesktop.portal.Secret`); the macOS Keychain and the Windows Credential Manager drivers sit on a small C library, [`@gjsify/secret-store-native`](../secret-store-native).

## Installation

```bash
gjsify install @gjsify/secret-store
```

## Usage

```typescript
import { openSecretStore } from '@gjsify/secret-store';

const store = await openSecretStore('curlew/accounts');
await store.set('acc1:imap', password);
const again = await store.get('acc1:imap'); // string | null
```

| Call | Answers |
|---|---|
| `openSecretStore(namespace)` | a `SecretStore`; throws, naming the platform, where there is no driver |
| `store.get(key)` / `set` / `delete` | the secret or `null`; replace; missing is not an error |
| `store.keys()` | keys only, never values |
| `store.clear()` | forgets the namespace |
| `secretStoreInfo()` | `{ driver, persistent, encryptedAtRest }` for an about dialog; never branch on it |

## Not `system-accounts`

[`@gjsify/system-accounts`](../system-accounts) reports a missing account store as a *value* (`Unavailable`), because a host without one is normal. An app cannot work without its own secret, so this package has no `Unavailable`: **no driver means `openSecretStore` throws.** There is no plaintext fallback. A credential obtained from `system-accounts` is never stored here.

## Drivers

| Driver | Where | How it is installed |
|---|---|---|
| `libsecret` | GJS, Linux, no sandbox | `import '@gjsify/secret-store/libsecret'` once, in the app entry |
| `keystore-file` | NativeScript, Android | `import '@gjsify/native-secret-store-bridge'` |
| `keychain` | GJS, macOS | `import '@gjsify/secret-store/keychain'` |
| `wincred` | GJS, Windows | `import '@gjsify/secret-store/wincred'` |
| any desktop OS | GJS, Linux + macOS + Windows | `import '@gjsify/secret-store/desktop'`: installs `libsecret`, `keychain` or `wincred` for the running OS |
| `memory` | tests, any runtime | `useSecretStoreDriver(createMemoryDriver())`; never selected automatically |
| `portal-secret` | GJS inside a Flatpak | the same `import '@gjsify/secret-store/libsecret'`; chosen automatically when `/.flatpak-info` exists |

Nothing is chosen behind your back: without an installed driver `openSecretStore` throws, naming the platform.

### `libsecret`

```typescript
import '@gjsify/secret-store/libsecret'; // installs the driver
import { openSecretStore } from '@gjsify/secret-store';

const store = await openSecretStore('curlew/accounts');
```

`secretStoreInfo()` reports `{ driver: 'libsecret', persistent: true, encryptedAtRest: true }`.

- One `Secret.Schema` (`org.gjsify.SecretStore`), attributes `namespace` and `key`, stored in the default collection. `keys()` searches on `namespace`; `clear()` removes every item of the namespace and throws if some stayed behind (a locked keyring). The label is `<namespace>: <key>`, never the value.
- Every call is libsecret's async form, so unlocking the keyring never blocks the main loop.
- `openSecretStore` asks the session bus for the Secret Service. No service (no gnome-keyring, KeePassXC, …) or no `Secret-1` typelib throws an error naming that cause. There is no fallback to `memory`.
- **Inside a Flatpak** (`/.flatpak-info` exists) the same driver reports `{ driver: 'portal-secret', persistent: true, encryptedAtRest: true }`. libsecret (≥ 0.20) switches to its file backend there by itself: the master secret comes from `org.freedesktop.portal.Secret` and the items are encrypted into `$XDG_DATA_HOME/keyrings/default.keyring`. The app needs no `--talk-name=org.freedesktop.secrets`. `openSecretStore` probes the portal first; if it is missing or the keyring file cannot be opened, it throws, naming `portal-secret`, the portal and the cause. There is no fallback to `memory`.
- **Why libsecret's file backend and not our own file.** Wrapping an app-private file with the portal secret ourselves would mean writing the key derivation, the cipher, the file format and its migration: our own crypto. libsecret already does exactly that, is maintained by GNOME and is in the runtime. The cost is a Secret Service-shaped file format we do not control.
- Flatpak proof: `flatpak-probe/run.sh` builds `org.gjsify.SecretStoreProbe` (`--user`, empty `finish-args`, build dir under `/tmp`), runs the contract over two namespaces, runs a second process that re-reads after the restart, and uninstalls the app with its data. Needs `flatpak-builder` and `org.gnome.Platform//49` + `Sdk//49`. It is not part of the published package.
- Errors carry the operation and the Secret Service's own message, never a key's value.
- Tests: `gjsify run test` runs the real-service suite when a Secret Service is on the bus and skips it, printing why, when not. To run it by hand without touching your keyring: `XDG_DATA_HOME=$(mktemp -d) dbus-run-session -- sh -c 'echo | gnome-keyring-daemon --unlock --components=secrets >/dev/null; gjsify run test.gjs.mjs'`.

### `keychain` and `wincred`

```typescript
import '@gjsify/secret-store/desktop'; // libsecret on Linux, keychain on macOS, wincred on Windows
import { openSecretStore } from '@gjsify/secret-store';
```

`/desktop` imports only the driver of the running OS, so Linux never looks up the `GjsifySecret` typelib. `/libsecret`, `/keychain` and `/wincred` stay available when an app wants exactly one. All three report `{ persistent: true, encryptedAtRest: true }`.

**A packaged app must carry the library itself.** `gjsify ship` does not yet pack a dependency's native prebuilds ([issue](https://github.com/gjsify/gjsify/issues/2915)); without this entry the app starts and fails at the first `openSecretStore`:

```json
{ "gjsify": { "ship": { "bundledTypelibs": {
  "darwin-arm64": ["../node_modules/@gjsify/secret-store-native-darwin-arm64/prebuilds/darwin-arm64"],
  "win32-x64": ["../node_modules/@gjsify/secret-store-native-win32-x64/prebuilds/win32-x64"]
} } } }
```

The paths are relative to the shipped project; adjust them to where its `node_modules` is.

- Both sit on `GjsifySecret`, a C GObject library ([`@gjsify/secret-store-native`](../secret-store-native), prebuilds per OS and architecture). Every call runs on a worker thread through GTask, so a keychain prompt never blocks the main loop.
- **`keychain`**: generic passwords in the login keychain, service `org.gjsify.SecretStore:<namespace>`, account `<key>`.
- **`wincred`**: `CRED_TYPE_GENERIC`, target `org.gjsify.SecretStore:<namespace>/<key>`, `CRED_PERSIST_LOCAL_MACHINE`. Windows compares targets without regard to case, so upper-case and non-ASCII characters are percent-encoded: keys differing only in case stay apart, as on the other drivers. Credential Manager keeps at most **2560 bytes** per secret; a longer one throws an error naming the limit, never the value.
- Secrets are UTF-8. `clear()` removes every item of the namespace and throws if some stayed.
- **Intel Macs (darwin-x64) are not supported.** There is no prebuild for them, and `openSecretStore` throws an error that says so.
- A missing typelib or native library throws an error naming the driver and the cause. There is no fallback to `memory` or to a file.
- Proof: the native package's contract test runs the driver-contract vectors (round trip, missing, replace, keys, clear, namespace isolation, non-ASCII secret and key, the Windows oversize error) against the real login keychain on macOS (GJS) and the real Credential Manager on Windows (Node through `@gjsify/node-gi`), in `prebuilds.yml`. The `native.gjs.spec.ts` suite runs the same through the TypeScript driver where a typelib is installed.

### Memory and NativeScript

`createMemoryDriver()` keeps secrets for the life of the process (`persistent: false`). On NativeScript Android, importing `@gjsify/native-secret-store-bridge` installs the `keystore-file` driver. Platforms without a driver throw.

## License

MIT
