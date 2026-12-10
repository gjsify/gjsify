// `@girs/secret-1` declares `gi://Secret?version=1` but not the ADR 0087 spelling with the
// `optional` flag, which the bundler resolves to the namespace or `undefined`.
declare module 'gi://Secret?version=1&optional' {
    import type Secret from 'gi://Secret?version=1';
    const secret: typeof Secret | undefined;
    export default secret;
}

// `GjsifySecret` is our own namespace (@gjsify/secret-store-native), so no `@girs` package types it.
// native-driver.ts holds the shape the drivers use, and keychain.ts / wincred.ts apply it.
declare module 'gi://GjsifySecret?version=1.0&optional' {
    const secret: unknown;
    export default secret;
}

declare module 'gi://GjsifySecret?version=1.0' {
    const secret: unknown;
    export default secret;
}
