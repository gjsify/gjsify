// The async context: which `AsyncLocalStorage` stores the running code belongs to.
//
// Here and not in `@gjsify/async_hooks`, because code that schedules callbacks (nextTick) has to
// capture it and must not depend on that package. Reference: Node.js
// lib/internal/async_context_frame.js.
//
// SpiderMonkey exposes no promise hook to JS, but two spec-mandated reads are one:
//
//   - `await p` on a native promise reads `p.constructor` (PromiseResolve) and THEN registers its
//     continuation, both synchronously. An accessor can therefore register a reaction directly in
//     front of the continuation. Reactions of one promise are queued back to back, so that
//     reaction sets the context for the very next job, and no tick is added.
//   - `p.then(f)` is an ordinary method, so `f` is wrapped.
//
// `await 5` and a thenable read nothing of ours; `--app` builds rewrite those to a native promise
// (`async-context-await.ts` in `@gjsify/rolldown-plugin-gjsify`).

/** Immutable by convention: a change makes a new map, so captures stay valid. */
export type AsyncContext = ReadonlyMap<object, unknown> | undefined;

interface AsyncContextState {
    /** What the running code sees. */
    current: AsyncContext;
    /** What the innermost callback on the stack was entered with: a job in a nested main loop ends here. */
    base: AsyncContext;
    /** Set once the promise hooks are installed; ends the current context with the running job. */
    queueReset?: () => void;
}

// On the global, so that two copies of this module in one bundle share one context.
const STATE = Symbol.for('gjsify.asyncContext');
const host = globalThis as unknown as { [STATE]?: AsyncContextState };
const state: AsyncContextState = (host[STATE] ??= { current: undefined, base: undefined });

export function getAsyncContext(): AsyncContext {
    return state.current;
}

/** Replace the context for the rest of the running job (`AsyncLocalStorage.enterWith`). */
export function setAsyncContext(context: AsyncContext): void {
    state.current = context;
    state.queueReset?.();
}

/** Call `fn` inside `context`, restoring the caller's context afterwards. */
export function runInAsyncContext<R>(context: AsyncContext, fn: () => R): R {
    const { current, base } = state;
    state.current = state.base = context;
    try {
        return fn();
    } finally {
        state.current = current;
        state.base = base;
    }
}

/** `fn`, to be called later in the context of now. Returns `fn` itself while nothing uses contexts. */
export function bindAsyncContext<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
    if (!state.queueReset) return fn;
    const context = state.current;
    return function (this: unknown, ...args: A): R {
        return runInAsyncContext(context, () => fn.apply(this, args));
    };
}

/**
 * Carry the context across promises and the host's timers from here on. Called by the first `AsyncLocalStorage`, so a
 * program without one keeps the engine's untouched promise fast paths.
 */
export function installAsyncContextHooks(): void {
    if (state.queueReset) return;

    const NativePromise = Promise;
    const proto = NativePromise.prototype;
    const nativeThen = proto.then;
    const nativeResolve = NativePromise.resolve;
    const settled = NativePromise.resolve();

    // Set while one of OUR calls makes the engine read `constructor`, which is then no `await`.
    let ownRead = false;
    const withoutAwaitHook = <R>(call: () => R): R => {
        ownRead = true;
        try {
            return call();
        } finally {
            ownRead = false;
        }
    };

    // A job outside every wrapped callback has to start without a store. The reset goes to the end
    // of the queue, behind the continuation it cleans up after.
    let resetQueued = false;
    const reset = (): void => {
        resetQueued = false;
        state.current = state.base;
    };
    const queueReset = (): void => {
        if (resetQueued) return;
        resetQueued = true;
        withoutAwaitHook(() => nativeThen.call(settled, reset));
    };
    state.queueReset = queueReset;

    const constructorDescriptor = {
        configurable: true,
        enumerable: false,
        get(this: unknown): PromiseConstructor {
            if (ownRead) {
                ownRead = false;
                return NativePromise;
            }
            const context = state.current;
            const enter = (): void => {
                state.current = context;
                queueReset();
            };
            try {
                withoutAwaitHook(() => nativeThen.call(this as Promise<unknown>, enter, enter));
            } catch {
                // Not a promise: `Promise.prototype.constructor` itself, or an object inheriting it.
            }
            return NativePromise;
        },
        // `Sub.prototype.constructor = Sub` shadows a data property; an accessor has to do it by hand.
        set(this: object, value: unknown): void {
            Object.defineProperty(this, 'constructor', {
                value,
                configurable: true,
                enumerable: true,
                writable: true,
            });
        },
    };

    const bind = (callback: unknown): unknown =>
        typeof callback === 'function' ? bindAsyncContext(callback as (value: unknown) => unknown) : callback;
    function then(this: Promise<unknown>, onFulfilled: unknown, onRejected: unknown): Promise<unknown> {
        return withoutAwaitHook(() =>
            nativeThen.call(this, bind(onFulfilled) as () => unknown, bind(onRejected) as () => unknown),
        );
    }
    function resolve(this: PromiseConstructor, value?: unknown): Promise<unknown> {
        return withoutAwaitHook(() => nativeResolve.call(this, value));
    }

    const method = { configurable: true, enumerable: false, writable: true };
    Object.defineProperty(proto, 'constructor', constructorDescriptor);
    // oxlint-disable-next-line unicorn/no-thenable -- the prototype of Promise is thenable already
    Object.defineProperty(proto, 'then', { ...method, value: then });
    Object.defineProperty(NativePromise, 'resolve', { ...method, value: resolve });

    // The host's own in a browser and NativeScript, `@gjsify/node-globals`' under GJS.
    const globals = globalThis as unknown as Record<string, unknown>;
    for (const name of ['setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask']) {
        const schedule = globals[name];
        if (typeof schedule !== 'function') continue;
        globals[name] = (callback: unknown, ...args: unknown[]): unknown =>
            schedule.call(globalThis, bind(callback), ...args);
    }
}
