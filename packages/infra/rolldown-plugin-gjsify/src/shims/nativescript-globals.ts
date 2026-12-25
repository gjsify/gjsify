// Globals a NativeScript runtime lacks, installed before any app or dependency
// module evaluates. Entered by both `--app nativescript` paths (Rolldown entry wrapper,
// Vite bundler-context prepend). Each import is a no-op where the host has the global.
//
// What a runtime ships depends on its version (NativeScript Android / iOS changelogs):
// `queueMicrotask` 9.0, `structuredClone` / `AbortController` / `DOMException` 9.1,
// `process` never. The `nativescript: "native"` slots of `@gjsify/dom-events`,
// `dom-exception` and `abort-controller` read these globals, so they rest on this module.
// `TextEncoder` / `TextDecoder` come from the runtime (9.1) or `@nativescript/core`.
//
// The order is load-bearing: AbortController extends EventTarget and throws DOMException.
//
// The specifiers are followed at USER-build time, like `console-gjs`'s, so this package
// only needs them installed next to it, not built before it.
// @ts-ignore: resolved by the bundler at user-build time, not by tsc here.
import '@gjsify/timers/register';
// @ts-ignore: as above.
import '@gjsify/node-globals/register/microtask';
// @ts-ignore: as above.
import '@gjsify/dom-exception/register';
// @ts-ignore: as above.
import '@gjsify/node-globals/register/structured-clone';
// @ts-ignore: as above.
import '@gjsify/dom-events/register/event-target';
// @ts-ignore: as above.
import '@gjsify/abort-controller/register';
// @ts-ignore: as above.
import '@gjsify/node-globals/register/process-nativescript';
