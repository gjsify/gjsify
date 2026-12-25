// Registers: process, for NativeScript, whose runtimes ship none.
//
// Deliberately minimal and dependency-free: what dependencies read off the global
// (`env`, `nextTick`, `platform`). `import process from 'process'` still resolves to
// `@gjsify/process`, which is too heavy to force on every app.

const g = globalThis as { process?: unknown; NSObject?: unknown };

if (typeof g.process === 'undefined') {
    Object.defineProperty(globalThis, 'process', {
        value: {
            env: {} as Record<string, string | undefined>,
            argv: [] as string[],
            versions: {} as Record<string, string>,
            platform: typeof g.NSObject === 'undefined' ? 'android' : 'ios',
            cwd: () => '/',
            nextTick: (fn: (...args: unknown[]) => void, ...args: unknown[]) => queueMicrotask(() => fn(...args)),
        },
        writable: true,
        configurable: true,
    });
}
