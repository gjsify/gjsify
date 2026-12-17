// process.stdin / process.stdout / process.stderr — terminal-aware streams
// backed by Gio.{,Unix}{Input,Output}Stream on GJS. ANSI escape sequences
// stay readable thanks to write_all (no LF appended). Native terminal info
// (isTTY, columns, rows, raw mode) comes from @gjsify/terminal-native when
// installed; otherwise GLib + env fallbacks handle the readable cases.

import { EventEmitter } from '@gjsify/events';
import { ensureMainLoop, quitMainLoop } from '@gjsify/utils/core';
import { nativeIsTty, nativeSetRawMode, nativeTerminalSize, noteRawMode } from '@gjsify/terminal-native';
import { StringDecoder } from '@gjsify/string_decoder';
import { getGjsGlobal, getGioNamespace } from './internal/gjs.js';

const _encoder = new TextEncoder();

export class ProcessWriteStream extends EventEmitter {
    readonly fd: number;
    // Required by Stream.pipe(): without this, pipe skips dest.write() entirely.
    writable = true;
    // oxlint-disable-next-line typescript/no-explicit-any -- GI introspection boundary: Gio/GLib namespaces and stream/result instances are runtime-injected via globalThis.imports.gi and would require @girs/* imports to type statically (coupling this file's TS compile to GJS); matches the gioAsync per-line-disable convention noted in AGENTS.md
    private _outGio: any = null;

    constructor(fd: number) {
        super();
        this.fd = fd;
        const gio = getGioNamespace();
        if (gio) {
            const Cls = gio.UnixOutputStream ?? gio.OutputStream;
            if (Cls) {
                try {
                    this._outGio = Cls.new(this.fd, false);
                } catch {
                    /* fallback */
                }
            }
        }
    }

    write(
        data: string | Uint8Array,
        encodingOrCallback?: unknown,
        maybeCallback?: (error?: Error | null) => void,
    ): boolean {
        // Node's `write(chunk[, encoding][, callback])`: the callback fires once the chunk is
        // handled. The write is synchronous here, so it fires on the next microtask; dropping it
        // left `flushed([process.stdout])` (@gjsify/unit) pending forever on GJS.
        const callback = typeof encodingOrCallback === 'function' ? encodingOrCallback : maybeCallback;
        const done = (): boolean => {
            if (typeof callback === 'function') queueMicrotask(() => callback(null));
            return true;
        };
        if (this._outGio) {
            try {
                const bytes = typeof data === 'string' ? _encoder.encode(data) : data;
                this._outGio.write_all(bytes, null);
                return done();
            } catch {
                /* fall through to console fallback */
            }
        }
        // Fallback: console adds a trailing newline which breaks terminal UI,
        // but is acceptable when Gio streams are unavailable.
        if (this.fd === 2) {
            console.error(data);
        } else {
            console.log(data);
        }
        return done();
    }

    get isTTY(): boolean {
        const isTty = nativeIsTty(this.fd);
        if (isTty !== null) return isTty;
        try {
            const GLib = getGjsGlobal().imports?.gi?.GLib;
            if (GLib) return !!(GLib as Record<string, Function>).log_writer_supports_color(this.fd);
        } catch {
            /* ignore */
        }
        return false;
    }

    get columns(): number {
        const size = nativeTerminalSize(this.fd);
        if (size) return size.columns;
        try {
            const GLib = getGjsGlobal().imports?.gi?.GLib;
            if (GLib) {
                const c = parseInt((GLib as Record<string, Function>).getenv('COLUMNS') ?? '0', 10);
                if (c > 0) return c;
            }
        } catch {
            /* ignore */
        }
        return 80;
    }

    // stdout/stderr must never be closed — the process owns the fds.
    // pipe() calls end() when its source emits 'end' (e.g. MuteStream); no-op here.
    end(): void {}
    destroy(): void {}

    get rows(): number {
        const size = nativeTerminalSize(this.fd);
        if (size) return size.rows;
        try {
            const GLib = getGjsGlobal().imports?.gi?.GLib;
            if (GLib) {
                const r = parseInt((GLib as Record<string, Function>).getenv('LINES') ?? '0', 10);
                if (r > 0) return r;
            }
        } catch {
            /* ignore */
        }
        return 24;
    }
}

export class ProcessReadStream extends EventEmitter {
    readonly fd: number;
    isRaw = false;
    // Do NOT expose `readableFlowing` as an instance property: @inquirer/core uses
    // `'readableFlowing' in input` to defer startCycle() via setImmediate. In GJS,
    // setImmediate fires as a microtask — the property must stay absent so
    // @inquirer/core calls startCycle() synchronously on its own schedule.

    // oxlint-disable-next-line typescript/no-explicit-any -- GI introspection boundary: Gio/GLib namespaces and stream/result instances are runtime-injected via globalThis.imports.gi and would require @girs/* imports to type statically (coupling this file's TS compile to GJS); matches the gioAsync per-line-disable convention noted in AGENTS.md
    private _gio: any = null;
    // oxlint-disable-next-line typescript/no-explicit-any -- GI introspection boundary: Gio/GLib namespaces and stream/result instances are runtime-injected via globalThis.imports.gi and would require @girs/* imports to type statically (coupling this file's TS compile to GJS); matches the gioAsync per-line-disable convention noted in AGENTS.md
    private _stdinGio: any = null;
    private _reading = false;
    private _flowing = false;
    private _mainLoopHeld = false;
    // True while a read_bytes_async is in-flight. Prevents a second concurrent
    // read from starting when pause()+resume() fires between GLib iterations.
    private _pendingRead = false;
    // Set by setEncoding(): when present, 'data' emits decoded strings (Node
    // contract) instead of Buffers. A StringDecoder buffers partial multi-byte
    // sequences split across reads, so a UTF-8 char straddling two 4 KiB chunks
    // is never mangled.
    private _decoder: InstanceType<typeof StringDecoder> | null = null;

    constructor(fd: number) {
        super();
        this.fd = fd;
        // GioUnix.InputStream (GJS ≥ 1.88) supersedes Gio.UnixInputStream; fall back to Gio.
        this._gio = getGioNamespace();
    }

    get isTTY(): boolean {
        return nativeIsTty(this.fd) ?? false;
    }

    setRawMode(mode: boolean): this {
        // The transition and the debt it creates are ONE call now
        // (`noteRawMode`), because one call taking two paths and only ONE of
        // them remembering to be undone is what stranded the terminal on
        // every host with the prebuild installed — the normal case. The undo
        // goes through the same accessor, so it cannot throw where the setter
        // succeeded. Its verdict is the return, so the fallback below can take
        // it without asking the terminal twice: `null` (no native module, or
        // one whose calls throw) and `false` (the call ran and refused) both
        // mean the terminal did NOT change either way, and both fall through
        // to stty — a refusal here is often a piped stdin, not a TTY at all.
        if (noteRawMode(this.fd, mode, (enable) => nativeSetRawMode(this.fd, enable) === true)) {
            this.isRaw = mode;
            return this;
        }
        // Fallback: spawn `stty raw -echo` / `stty sane` with stdin inherited so it
        // sees the real terminal and the setting persists in the kernel tty driver.
        // Only works when fd 0 is actually a TTY.
        //
        // `noteRawMode` is the same rule the native branch obeys, and it needs a
        // verdict from here too — `Gio.Subprocess.get_successful()` is it, so a
        // fallback that changed nothing claims nothing. The hook this path used to
        // register reached for `globalThis.process` through an optional chain inside
        // an empty `catch`, so on any host where that global was absent the cleanup
        // silently did not exist — the same terminal, restored by luck.
        noteRawMode(this.fd, mode, (enable) => {
            return this._setRawModeViaStty(enable);
        });
        this.isRaw = mode;
        return this;
    }

    /** Whether the spawn left the terminal in the state asked for, which is what
     * makes a claim on it honest: `stty` exits non-zero without touching a
     * descriptor that is not a TTY, and that must claim nothing. */
    private _setRawModeViaStty(mode: boolean): boolean {
        try {
            const _gi: Record<string, unknown> | undefined = (
                globalThis as { imports?: { gi?: Record<string, unknown> } }
            ).imports?.gi;
            // oxlint-disable-next-line typescript/no-explicit-any -- GI introspection boundary: Gio/GLib namespaces and stream/result instances are runtime-injected via globalThis.imports.gi and would require @girs/* imports to type statically (coupling this file's TS compile to GJS); matches the gioAsync per-line-disable convention noted in AGENTS.md
            const Gio: any = _gi?.Gio ?? _gi?.['Gio'];
            if (!Gio) return false;
            // G_SUBPROCESS_FLAGS_STDIN_INHERIT = 1 << 1 = 2
            // Makes stty inherit our fd 0 (the real TTY) so tcsetattr targets the same tty.
            const STDIN_INHERIT = Gio.SubprocessFlags?.STDIN_INHERIT ?? 2;
            // Match the termios settings from GjsifyTerminal's set_raw_mode:
            //   c_lflag &= ~(ICANON | ECHO | ISIG)  →  -icanon -echo -isig
            //   c_iflag &= ~ICRNL                   →  -icrnl
            //   VMIN=1, VTIME=0                      →  min 1 time 0
            // -isig keeps Ctrl-C a keystroke (\x03) the prompt restores from,
            // rather than a SIGINT that would leave the tty in raw mode.
            const argv = mode
                ? ['stty', '-icanon', '-echo', '-icrnl', '-isig', 'min', '1', 'time', '0']
                : ['stty', 'icanon', 'echo', 'icrnl', 'isig'];
            const launcher = new Gio.SubprocessLauncher({ flags: STDIN_INHERIT });
            const proc = launcher.spawnv(argv);
            proc.wait(null);
            return proc.get_successful();
        } catch {
            /* stty not available or not a TTY */
            return false;
        }
    }

    // Node contract: after setEncoding(enc), 'data' events emit decoded STRINGS
    // (not Buffers). Previously this was a no-op stub that silently ignored the
    // encoding while `_pushData` always emitted a Buffer — so any consumer that
    // relied on `setEncoding('utf-8')` (e.g. a raw-mode TTY reader iterating
    // chars) received bytes and broke (`ch === '\r'` never matched). Now we
    // honour it via StringDecoder, exactly as Node's Readable does internally.
    setEncoding(enc: string): this {
        this._decoder = new StringDecoder(enc);
        return this;
    }

    // Single emit path shared by the real Gio read callback AND the test
    // harness. Applies the StringDecoder set by setEncoding() — emit a decoded
    // string when an encoding is active, otherwise the raw Buffer. An empty
    // decoded string (a chunk that is only the tail of a split multi-byte
    // sequence) is held back, never emitted as `''`.
    protected _pushData(buf: Buffer): void {
        if (this._decoder) {
            const str = this._decoder.write(buf);
            if (str.length > 0) this.emit('data', str);
        } else {
            this.emit('data', buf);
        }
    }

    // Node contract: attaching a 'data' listener switches a Readable to flowing
    // mode automatically (no explicit .resume() needed). The MCP SDK's
    // StdioServerTransport and many other stdin-driven libraries rely on this.
    // We override the listener-management methods to enforce the Node semantics:
    //   - first 'data' listener added  → resume()
    //   - last 'data' listener removed → pause()

    override on(type: string | symbol, listener: (...args: unknown[]) => void): this {
        const wasEmpty = type === 'data' && this.listenerCount('data') === 0;
        super.on(type, listener);
        if (wasEmpty && type === 'data') this.resume();
        return this;
    }

    override addListener(type: string | symbol, listener: (...args: unknown[]) => void): this {
        return this.on(type, listener);
    }

    override once(type: string | symbol, listener: (...args: unknown[]) => void): this {
        // super.once() calls this.on() internally (via _onceWrap), so our on()
        // override already handles the resume() call for 'data' events.
        super.once(type, listener);
        return this;
    }

    override removeListener(type: string | symbol, listener: (...args: unknown[]) => void): this {
        super.removeListener(type, listener);
        if (type === 'data' && this.listenerCount('data') === 0) this.pause();
        return this;
    }

    override off(type: string | symbol, listener: (...args: unknown[]) => void): this {
        return this.removeListener(type, listener);
    }

    override removeAllListeners(type?: string | symbol): this {
        const hadData = type === undefined || type === 'data' ? this.listenerCount('data') > 0 : false;
        super.removeAllListeners(type);
        if (hadData && this.listenerCount('data') === 0) this.pause();
        return this;
    }

    resume(): this {
        this._flowing = true;
        if (this._gio && this.fd === 0 && !this._reading) {
            this._startReading();
        }
        return this;
    }

    pause(): this {
        this._flowing = false;
        this._reading = false;
        if (this._mainLoopHeld) {
            this._mainLoopHeld = false;
            // Defer the quit via GLib idle so microtask continuations run first.
            // If the next prompt's Interface calls resume() before this idle fires,
            // it sets _mainLoopHeld = true again and the quit is skipped.
            // This mirrors Node.js libuv unref: pausing stdin allows the event loop
            // to drain when no more prompts follow, but not between sequential prompts.
            const _gi: Record<string, unknown> | undefined = (
                globalThis as { imports?: { gi?: Record<string, unknown> } }
            ).imports?.gi;
            // oxlint-disable-next-line typescript/no-explicit-any -- GI introspection boundary: Gio/GLib namespaces and stream/result instances are runtime-injected via globalThis.imports.gi and would require @girs/* imports to type statically (coupling this file's TS compile to GJS); matches the gioAsync per-line-disable convention noted in AGENTS.md
            const GLib: any = _gi?.GLib ?? _gi?.['GLib'];
            if (GLib?.idle_add) {
                GLib.idle_add(300 /* PRIORITY_LOW */, () => {
                    if (!this._mainLoopHeld) quitMainLoop();
                    return false; // SOURCE_REMOVE
                });
            } else {
                quitMainLoop();
            }
        }
        return this;
    }

    read(): null {
        return null;
    }

    // Node's Readable is async-iterable and `for await (const chunk of process.stdin)` is the
    // idiom for "read all of stdin". This class is not a Readable, so it carries its own
    // iterator over the 'data'/'end'/'error' events. Attaching the 'data' listener starts the
    // read; leaving the loop early detaches it again, which pauses stdin (see removeListener).
    [Symbol.asyncIterator](): AsyncIterableIterator<Buffer | string> {
        const queue: Array<Buffer | string> = [];
        let ended = false;
        let failure: Error | null = null;
        let wake: (() => void) | null = null;
        const notify = (): void => {
            const w = wake;
            wake = null;
            w?.();
        };
        const onData = (chunk: unknown): void => {
            queue.push(chunk as Buffer | string);
            notify();
        };
        const onEnd = (): void => {
            ended = true;
            notify();
        };
        const onError = (err: unknown): void => {
            failure = err instanceof Error ? err : new Error(String(err));
            notify();
        };
        const stop = (): void => {
            this.off('data', onData);
            this.off('end', onEnd);
            this.off('error', onError);
        };
        this.on('error', onError);
        this.on('end', onEnd);
        this.on('data', onData);

        return {
            next: async (): Promise<IteratorResult<Buffer | string>> => {
                for (;;) {
                    if (queue.length > 0) return { value: queue.shift()!, done: false };
                    if (failure) {
                        stop();
                        throw failure;
                    }
                    if (ended) {
                        stop();
                        return { value: undefined, done: true };
                    }
                    await new Promise<void>((resolve) => {
                        wake = resolve;
                    });
                }
            },
            return: async (): Promise<IteratorResult<Buffer | string>> => {
                stop();
                return { value: undefined, done: true };
            },
            [Symbol.asyncIterator]() {
                return this;
            },
        };
    }

    private _startReading(): void {
        if (!this._gio || this._reading) return;

        // If a read_bytes_async is already in-flight from the previous loop cycle
        // (queued before pause() set _reading = false), don't start a second
        // concurrent read on the same fd. Just re-enable _reading so the pending
        // callback continues the loop when it fires.
        if (this._pendingRead) {
            this._reading = true;
            if (!this._mainLoopHeld) {
                this._mainLoopHeld = true;
                ensureMainLoop();
            }
            return;
        }

        this._reading = true;
        // Keep the GLib main loop alive while waiting for stdin — same as
        // http.Server.listen() does for network sockets. Without this, gjs -m
        // exits as soon as module evaluation completes even though read_bytes_async
        // is pending, because GJS only stays alive when runAsync() registered a hook.
        if (!this._mainLoopHeld) {
            this._mainLoopHeld = true;
            ensureMainLoop();
        }

        if (!this._stdinGio) {
            // GioUnix: class is `InputStream`. Gio: concrete class is `UnixInputStream`;
            // `InputStream` is abstract. The ?? chain picks the right one for each namespace.
            const Cls = this._gio.UnixInputStream ?? this._gio.InputStream;
            if (!Cls) {
                this._reading = false;
                return;
            }
            try {
                this._stdinGio = Cls.new(this.fd, false);
            } catch {
                this._reading = false;
                return;
            }
        }

        const loop = () => {
            if (!this._reading) {
                this._pendingRead = false;
                return;
            }
            this._pendingRead = true;
            // oxlint-disable-next-line typescript/no-explicit-any -- GI introspection boundary: Gio/GLib namespaces and stream/result instances are runtime-injected via globalThis.imports.gi and would require @girs/* imports to type statically (coupling this file's TS compile to GJS); matches the gioAsync per-line-disable convention noted in AGENTS.md
            this._stdinGio.read_bytes_async(4096, 0, null, (src: any, res: any) => {
                this._pendingRead = false;
                try {
                    const bytes = src.read_bytes_finish(res);
                    const data: Uint8Array | null = bytes?.get_data?.() ?? null;
                    if (data && data.byteLength > 0) {
                        this._pushData(Buffer.from(data));
                    } else if (data !== null && data.byteLength === 0) {
                        this._reading = false;
                        // Flush any buffered partial multi-byte sequence before end.
                        if (this._decoder) {
                            const tail = this._decoder.end();
                            if (tail.length > 0) this.emit('data', tail);
                        }
                        this.emit('end');
                        return;
                    }
                } catch {
                    this._reading = false;
                    return;
                }
                if (this._reading) loop();
            });
        };
        loop();
    }
}
