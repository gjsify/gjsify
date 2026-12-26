/**
 * Sends one value at a time. What arrives while one is still leaving replaces what waits, so a peer
 * that asks without reading the answers cannot make them pile up here.
 */
export class NewestOnly<T> {
    #isLeaving = false;
    #next: { value: T } | undefined;

    constructor(private readonly send: (value: T, onSent: () => void) => void) {}

    push(value: T): void {
        if (this.#isLeaving) {
            this.#next = { value };
            return;
        }
        this.#isLeaving = true;
        this.send(value, () => {
            this.#isLeaving = false;
            const next = this.#next;
            this.#next = undefined;
            if (next) this.push(next.value);
        });
    }
}
