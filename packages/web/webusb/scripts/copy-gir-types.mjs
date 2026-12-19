#!/usr/bin/env node
// Copies the generated GjsifyUsb-1.0 declaration next to the emitted types.
//
// WHY. The generated file (`src/ts/gjsifyusb-1.0.d.ts`) declares the AMBIENT
// module `gi://GjsifyUsb?version=1.0`. The package's own sources read that
// ambient module through `src/ts/index.ts`, which re-exports the namespace
// type under a relative name — so the emitted declarations reference a path
// a consumer can follow.
//
// But the ambient DECLARATION has to be in the consumer's program too, or
// the `gi://` specifier in `lib/types/ts/index.d.ts` does not resolve:
//
//   error TS2307: Cannot find module 'gi://GjsifyUsb?version=1.0'
//
// TypeScript does not copy a referenced `.d.ts` into the output directory,
// and it drops the `/// <reference>` directive when it emits. So the file is
// copied here, and the emitted `index.d.ts` gets the directive written into
// it — `src/ts/index.ts` cannot carry it, because the emit drops it.
//
// WHAT THIS IS NOT. This is not a hand-written copy of the typelib's
// signatures: the copied file is byte-for-byte what ts-for-gir generated
// from the GIR (`npm run build:gir-types`). Only the reference directive is
// added, and it is added to the EMITTED file, never to the generated one.

import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const GENERATED = join(packageRoot, 'src', 'ts', 'gjsifyusb-1.0.d.ts');
const TARGET_DIR = join(packageRoot, 'lib', 'types', 'ts');
const TARGET = join(TARGET_DIR, 'gjsifyusb-1.0.d.ts');
const INDEX = join(TARGET_DIR, 'index.d.ts');

const REFERENCE = '/// <reference path="./gjsifyusb-1.0.d.ts" />';

await copyFile(GENERATED, TARGET);

// The emitted index.d.ts must point at the declaration that was just copied.
// The directive is prepended, so a stale copy cannot leave a dangling one
// behind: the file is rewritten from scratch every time.
const index = await readFile(INDEX, 'utf8');
const withoutReference = index.replace(/^\/\/\/ <reference path="\.\/gjsifyusb-1\.0\.d\.ts" \/>\n/gm, '');
await writeFile(INDEX, `${REFERENCE}\n${withoutReference}`, 'utf8');
