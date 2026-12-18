// The `gi://` module declarations.
//
// TypeScript does not know what a `gi://` specifier is. The `gi://` imports
// in this package are LITERAL — they are written out in full, with their
// version, so the gjsify bundler can see them and resolve the typelib
// dependency. TypeScript needs a matching declaration, and this file is
// where it lives.
//
// The declared shape is deliberately LOOSE: a typelib's exact signature
// (including the `(out)` parameters and the `throws` behaviour) is the
// native package's contract, and the TypeScript side narrows it where it
// matters. `src/backend.ts` narrows the namespace to what it actually calls.

declare module 'gi://GjsifyUsb?version=1.0' {
    const namespace: unknown;
    export default namespace;
}
