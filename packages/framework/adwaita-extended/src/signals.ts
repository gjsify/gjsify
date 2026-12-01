import type GObject from '@girs/gobject-2.0';

/**
 * Custom signals registered through `registerClass` are not in the generated `SignalSignatures`
 * of the base class, so `emit`/`connect` reject them at compile time; these two name the gap once.
 */
export function emitSignal(object: GObject.Object, name: string, ...args: unknown[]): void {
    (object as unknown as { emit(name: string, ...args: unknown[]): void }).emit(name, ...args);
}

/**
 * GObject hands the emitter in first, so the callback's first parameter is typed as that: a handler
 * written `(id: string)` where it gets `(self, id)` does not compile. Two did, and forwarded the
 * emitting widget where a card id belonged.
 */
export function onSignal<A extends unknown[]>(
    object: GObject.Object,
    name: string,
    callback: (self: GObject.Object, ...args: A) => void,
): number {
    return (object as unknown as { connect(name: string, cb: (...args: never[]) => void): number }).connect(
        name,
        callback as unknown as (...args: never[]) => void,
    );
}
