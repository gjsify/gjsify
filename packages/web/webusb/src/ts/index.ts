// The generated GjsifyUsb-1.0 types, re-exported under a relative path.
//
// The generated file (`gjsifyusb-1.0.d.ts`) declares the ambient module
// `gi://GjsifyUsb?version=1.0`. Importing the types through THAT specifier
// puts a `gi://` specifier into this package's emitted declarations, and a
// consumer's compiler cannot resolve it — the gamepad package says so in
// its own ambient declaration.
//
// So the ambient module is read HERE, once, and the namespace type leaves
// this module under a RELATIVE name. Everything else in the package imports
// `./ts/index.js`, and the emitted declarations reference a path the
// consumer can actually follow.
//
// THE REFERENCE DIRECTIVE is what makes that work for a CONSUMER: it pulls
// the generated declaration into the program, so the ambient module
// `gi://GjsifyUsb?version=1.0` is declared wherever this file is, and the
// `gi://` specifier in the emitted declaration resolves.

// oxlint-disable-next-line typescript/triple-slash-reference -- the reference is what pulls the ambient `gi://GjsifyUsb?version=1.0` module into a CONSUMER’s program; the emitted declaration keeps the gi:// specifier, and an `import` would be a runtime edge this type-only file does not have
/// <reference path="./gjsifyusb-1.0.d.ts" />

import type { GjsifyUsb as GjsifyUsbNamespace } from 'gi://GjsifyUsb?version=1.0';

/** The typelib's namespace, as the GIR declares it. */
export type { GjsifyUsbNamespace };
