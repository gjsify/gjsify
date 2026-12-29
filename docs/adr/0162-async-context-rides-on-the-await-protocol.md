# 162. The async context rides on the await protocol

- Status: **Accepted** (2026-12-28)
- Date: 2026-12-28
- Deciders: Pascal Garber
- Related: [ADR 0003](0003-package-tiering.md) (tiers), [ADR 0014](0014-utils-core-subpath-and-platform-entry-routing.md)
  (`@gjsify/utils/core`); `packages/gjs/utils/src/async-context.ts`, `packages/node/async_hooks`,
  `packages/infra/rolldown-plugin-gjsify/src/plugins/async-context-await.ts`
- Issue: #2818

## Context

`AsyncLocalStorage` kept its store in one field. Two overlapping `run()`s read each other's store,
so request and transaction scoping, its main use, was wrong without an error.

Node carries the store with V8's promise hooks. SpiderMonkey has no counterpart that GJS exposes to
JS, and a native `await` never calls the public `then`, so wrapping `then` alone does not reach it.

One step of `await p` is observable: PromiseResolve reads `p.constructor`, then the engine registers
the continuation, both synchronously. Measured on GJS 1.90.2: a reaction registered inside that read
runs directly before the continuation, and no tick is added.

## Decision

1. **`@gjsify/utils/core` owns the current context**, because `nextTick` captures it and sits below
   `@gjsify/async_hooks`.
2. **The first `AsyncLocalStorage` installs the hooks**: an accessor for `Promise.prototype.constructor`
   that sets the context in front of each continuation, and wrappers for `then`, `Promise.resolve`
   and the global timers, which are the host's own in a browser.
   A program without `AsyncLocalStorage` keeps untouched promises.
3. **The build turns every awaited operand into a native promise** in a chunk that has the polyfill.
   `await 5` and `await thenable` read no `constructor`. `Promise.resolve` returns a native promise
   as it is, so its order stays.

Rejected: lowering `async` to generators in every GJS build (slower code and worse stacks for
programs that never use a store), and a native module on mozjs' job queue (a prebuild per target
for what the language already exposes).

## Consequences

- An `await` costs 5 to 15 µs (GJS 1.90.2) instead of the engine's fast path once a program has an `AsyncLocalStorage`.
- **A callback GLib or a GObject signal calls has no store**, because it is registered with C. Node's own
  handles do carry one there. Wrap it with `AsyncLocalStorage.bind`. Promises, timers, `setImmediate`,
  `queueMicrotask` and `process.nextTick` need nothing.
- Code that `gjsify build` did not bundle loses the store behind `await <not a promise>`.
- Code awaiting before the first `AsyncLocalStorage` is constructed is not tracked in that await.
- Reading `.constructor` of a rejected promise by hand marks it as handled.
