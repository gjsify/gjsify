# @gjsify/secret-store-native

`GjsifySecret`: the macOS Keychain and the Windows Credential Manager behind one
GObject API (`GjsifySecret.Store`: `get`/`set`/`delete`/`keys`/`clear`, each a
`*_async` + `*_finish` pair run on a worker thread). It is the native half of the
`keychain` and `wincred` drivers of [`@gjsify/secret-store`](../secret-store)
([ADR 0152](../../../docs/adr/0152-app-owned-secrets-get-their-own-seam.md)).
There is no JavaScript here; the library and typelib come from the per-target
`optionalDependencies`.

| OS | Store | Item |
|---|---|---|
| macOS | Keychain, generic password | service `org.gjsify.SecretStore:<namespace>`, account `<key>` |
| Windows | Credential Manager, `CRED_TYPE_GENERIC`, `CRED_PERSIST_LOCAL_MACHINE` | target `org.gjsify.SecretStore:<namespace>/<key>` (namespace percent-encoded) |

Those names are part of what is stored: changing them orphans every saved secret.
A secret is UTF-8, never logged and never part of an error message. Windows keeps
at most 2560 bytes and the library throws `TOO_LARGE` beyond that.

macOS means Apple silicon. `darwin-x64` is deferred: Homebrew no longer has x86_64
bottles, so CI cannot build that prebuild.

On Linux the library compiles with a backend that fails every call; Linux apps use
the `libsecret` driver.

## Testing

`test/contract-vectors.js` holds the driver-contract vectors; `contract.gjs.js`
(macOS) and `contract.node.js` (Windows, via `@gjsify/node-gi`) run them against the
real store, in a test-only namespace removed before and after.
