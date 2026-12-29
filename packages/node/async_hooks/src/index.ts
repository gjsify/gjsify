// Reference: Node.js lib/async_hooks.js
// Reimplemented for GJS

import {
    type AsyncContext,
    getAsyncContext,
    installAsyncContextHooks,
    runInAsyncContext,
    setAsyncContext,
} from '@gjsify/utils/core';

let _id = 1;

export function executionAsyncId(): number {
    return _id;
}

export function triggerAsyncId(): number {
    return 0;
}

interface HookCallbacks {
    init?(asyncId: number, type: string, triggerAsyncId: number, resource: object): void;
    before?(asyncId: number): void;
    after?(asyncId: number): void;
    destroy?(asyncId: number): void;
    promiseResolve?(asyncId: number): void;
}

interface AsyncHook {
    enable(): AsyncHook;
    disable(): AsyncHook;
}

export function createHook(_callbacks: HookCallbacks): AsyncHook {
    return {
        enable() {
            return this;
        },
        disable() {
            return this;
        },
    };
}

export class AsyncResource {
    private _type: string;
    private _asyncId: number;
    private _triggerAsyncId: number;
    private _context: AsyncContext = getAsyncContext();

    constructor(
        type: string,
        triggerAsyncIdOrOpts?: number | { triggerAsyncId?: number; requireManualDestroy?: boolean },
    ) {
        this._type = type;
        this._asyncId = _id++;
        if (typeof triggerAsyncIdOrOpts === 'number') {
            this._triggerAsyncId = triggerAsyncIdOrOpts;
        } else if (triggerAsyncIdOrOpts && typeof triggerAsyncIdOrOpts.triggerAsyncId === 'number') {
            this._triggerAsyncId = triggerAsyncIdOrOpts.triggerAsyncId;
        } else {
            this._triggerAsyncId = executionAsyncId();
        }
    }

    runInAsyncScope<T>(fn: (...args: unknown[]) => T, thisArg?: unknown, ...args: unknown[]): T {
        return runInAsyncContext(this._context, () => fn.apply(thisArg, args));
    }

    emitDestroy(): this {
        return this;
    }

    asyncId(): number {
        return this._asyncId;
    }

    triggerAsyncId(): number {
        return this._triggerAsyncId;
    }

    bind<Func extends (...args: unknown[]) => unknown>(fn: Func): Func {
        return ((...args: unknown[]) => {
            return this.runInAsyncScope(fn, undefined, ...args);
        }) as unknown as Func;
    }

    static bind<Func extends (...args: unknown[]) => unknown>(fn: Func, type?: string): Func {
        const resource = new AsyncResource(type || fn.name || 'bound-anonymous-fn');
        return resource.bind(fn);
    }
}

/** `context` with `storage` set to `store`, as a new map: whoever captured the old one keeps it. */
function withStore(context: AsyncContext, storage: object, store: unknown): AsyncContext {
    return new Map(context).set(storage, store);
}

export class AsyncLocalStorage<T = unknown> {
    constructor() {
        installAsyncContextHooks();
    }

    getStore(): T | undefined {
        return getAsyncContext()?.get(this) as T | undefined;
    }

    run<R>(store: T, callback: (...args: unknown[]) => R, ...args: unknown[]): R {
        return runInAsyncContext(withStore(getAsyncContext(), this, store), () => callback(...args));
    }

    exit<R>(callback: (...args: unknown[]) => R, ...args: unknown[]): R {
        return this.run(undefined as T, callback, ...args);
    }

    enterWith(store: T): void {
        setAsyncContext(withStore(getAsyncContext(), this, store));
    }

    disable(): void {
        setAsyncContext(withStore(getAsyncContext(), this, undefined));
    }

    static bind<Func extends (...args: unknown[]) => unknown>(fn: Func): Func {
        return AsyncResource.bind(fn);
    }

    static snapshot(): <R>(fn: (...args: unknown[]) => R, ...args: unknown[]) => R {
        const context = getAsyncContext();
        return (fn, ...args) => runInAsyncContext(context, () => fn(...args));
    }
}

export default {
    executionAsyncId,
    triggerAsyncId,
    createHook,
    AsyncResource,
    AsyncLocalStorage,
};
