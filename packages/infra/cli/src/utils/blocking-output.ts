// Under Node a write to a pipe is asynchronous, and `process.exit(…)` drops
// what is still queued. Nearly every command here ends in `process.exit(…)`
// (`spawn.ts` says why), so a reader that lags (a CI log collector, a pager)
// got the first 64 KiB, one pipe buffer, and no error. A failing `gjsify
// foreach test` lost its last lines, the ones that name the failed test.
//
// Blocking pipes make a write complete before it returns, on every exit path.
// GJS already writes this way, so both hosts now share the rule in
// `prefixed-output.ts`: never write live from parallel children into a pipe.

interface PipeStream {
    isTTY?: boolean;
    _handle?: { setBlocking?: (blocking: boolean) => unknown } | null;
}

/**
 * Make piped stdout and stderr write synchronously. Files and terminals
 * already do, and under GJS there is no `_handle` to switch.
 */
export function blockPipedOutput(
    streams: readonly PipeStream[] = [process.stdout, process.stderr] as PipeStream[],
): void {
    for (const stream of streams) {
        if (!stream.isTTY) stream._handle?.setBlocking?.(true);
    }
}
