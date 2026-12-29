// Long main-loop work in turns that end on the clock.
//
// A turn of N steps is always the wrong size: the cost of a step depends on the widget, the theme,
// the data and the machine. What the loop needs is a bound in time, whatever that is in steps.

import { bindAsyncContext } from './async-context.js';
import { glib, monotonicMs, trackRequest, untrackRequest } from './main-loop.js';

export interface TurnOptions {
    /** Time one turn may take, in ms. The step that crosses it still finishes. Default 4, a quarter frame at 60 Hz. */
    budgetMs?: number;
}

/** Stops the work: no further step runs, and neither does `done`. Harmless when it is over. */
export type CancelWork = () => void;

const DEFAULT_BUDGET_MS = 4;

/**
 * Call `turn` once the loop has nothing more urgent. Under GJS that is an idle source, below input
 * and GTK's layout and redraw (110 and 120), so a frame can be drawn between two turns.
 */
function onNextTurn(turn: () => void): CancelWork {
    let isPending = true;
    // Like a timer, a waiting turn keeps a program that would exit when idle.
    trackRequest();
    const settle = (): void => {
        isPending = false;
        untrackRequest();
    };
    const bound = bindAsyncContext(turn);
    const run = (): void => {
        settle();
        bound();
    };

    let remove: () => void;
    const GLib = glib();
    if (GLib) {
        const id = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            run();
            return GLib.SOURCE_REMOVE;
        });
        remove = () => void GLib.source_remove(id);
    } else {
        const timer = setTimeout(run, 0);
        remove = () => clearTimeout(timer);
    }
    return () => {
        if (!isPending) return;
        settle();
        remove();
    };
}

/**
 * Run `steps` in order without holding the main loop for longer than a budget at a time.
 *
 * The first turn runs before this returns, so a view is never painted empty when there was time to
 * fill it; short work is over by then, `done` included. A step that throws ends the work: out of
 * this call in the first turn, to the host's handler for uncaught errors in a later one.
 *
 *     let cancel = () => {};
 *     function show(rows: Row[]) {
 *         cancel();
 *         cancel = runChunked(rows.map((row) => () => list.append(createRow(row))));
 *     }
 */
export function runChunked(
    steps: ReadonlyArray<() => void>,
    done?: () => void,
    { budgetMs = DEFAULT_BUDGET_MS }: TurnOptions = {},
): CancelWork {
    let position = 0;
    let isCancelled = false;
    let cancelTurn: CancelWork | undefined;

    const turn = (): void => {
        const endsAt = monotonicMs() + budgetMs;
        while (position < steps.length) {
            steps[position++]();
            if (isCancelled) return;
            if (position < steps.length && monotonicMs() >= endsAt) {
                cancelTurn = onNextTurn(turn);
                return;
            }
        }
        done?.();
    };
    turn();

    return () => {
        isCancelled = true;
        cancelTurn?.();
    };
}

/**
 * `items` in slices, with a turn of the main loop between two of them. A slice is lazy and ends on
 * the clock, so the work belongs INSIDE the inner loop: collecting a slice first would measure the
 * collecting. `break` out of the outer loop to stop.
 *
 *     for await (const slice of sliced(ids)) {
 *         for (const id of slice) model.append(readMessage(id));
 *     }
 */
export async function* sliced<T>(
    items: Iterable<T>,
    { budgetMs = DEFAULT_BUDGET_MS }: TurnOptions = {},
): AsyncGenerator<Iterable<T>, void, void> {
    const iterator = items[Symbol.iterator]();
    let next = iterator.next();

    function* slice(endsAt: number): Generator<T, void, void> {
        while (!next.done) {
            const { value } = next;
            // Before the `yield`: a consumer that leaves the slice there has had this item.
            next = iterator.next();
            yield value;
            if (monotonicMs() >= endsAt) return;
        }
    }

    try {
        while (!next.done) {
            yield slice(monotonicMs() + budgetMs);
            if (!next.done) await new Promise<void>((resolve) => void onNextTurn(resolve));
        }
    } finally {
        iterator.return?.();
    }
}
