// Client for the `gjsify-sherpa-tts` helper (@gjsify/sherpa-tts, GPL-3.0-or-later).
//
// The helper is a SEPARATE PROCESS and this file is the whole interface to it: JSON lines
// over stdin/stdout, nothing linked, nothing imported from the GPL package. One request at
// a time; audio arrives as WAV files the helper writes (`<out>-<n>.wav`, one per sentence),
// never as bytes on the pipe.
//
//   stdout  {"event":"ready","rate":22050,"voice":"de","sid_count":1}
//   stdin   {"id":1,"text":"…","out":"/tmp/x","sid":0,"speed":1}
//   stdout  {"id":1,"event":"sentence","index":0,"file":"/tmp/x-0.wav","samples":…,"rate":…,"ms":…}
//   stdout  {"id":1,"event":"done","sentences":1,"samples":…,"rate":…,"ms":…}   | {"id","event":"error","message"}
//   stdin   {"cmd":"quit"}

import { spawn, type ChildProcess } from 'node:child_process';

export interface SherpaHelperSpawn {
    command: string;
    args: string[];
}

export interface SherpaSentence {
    index: number;
    file: string;
    samples: number;
    rate: number;
    ms: number;
}

export interface SherpaDone {
    sentences: number;
    samples: number;
    rate: number;
    ms: number;
}

export interface SynthesizeOptions {
    /** Path prefix: sentence N is written to `<out>-<N>.wav`. */
    out: string;
    speed?: number;
    sid?: number;
    onSentence?: (sentence: SherpaSentence) => void;
}

interface Pending {
    id: number;
    options: SynthesizeOptions;
    resolve: (done: SherpaDone) => void;
    reject: (error: Error) => void;
}

export class SherpaHelper {
    #spawn: SherpaHelperSpawn;
    #proc: ChildProcess | null = null;
    #ready: Promise<void> | null = null;
    #buffer = '';
    #stderr = '';
    #pending: Pending | null = null;
    #nextId = 1;
    #chain: Promise<unknown> = Promise.resolve();

    constructor(spawnSpec: SherpaHelperSpawn) {
        this.#spawn = spawnSpec;
    }

    /** Synthesise `text`; resolves after the `done` event. Requests queue, one at a time. */
    synthesize(text: string, options: SynthesizeOptions): Promise<SherpaDone> {
        const run = () => this.#run(text, options);
        const result = this.#chain.then(run, run);
        this.#chain = result.catch(() => undefined);
        return result;
    }

    /** Stop the helper now; an in-flight request rejects. The next request starts a fresh process. */
    kill(): void {
        const proc = this.#proc;
        this.#die(new Error('sherpa helper stopped'));
        try {
            proc?.kill('SIGKILL');
        } catch {
            // already gone
        }
    }

    /** Ask the helper to quit, then forget it. */
    close(): void {
        const proc = this.#proc;
        if (!proc) return;
        try {
            proc.stdin?.write('{"cmd":"quit"}\n');
            proc.stdin?.end();
        } catch {
            this.kill();
            return;
        }
        this.#proc = null;
        this.#ready = null;
    }

    async #run(text: string, options: SynthesizeOptions): Promise<SherpaDone> {
        await this.#start();
        const proc = this.#proc;
        if (!proc?.stdin) throw new Error('sherpa helper is not running');
        const id = this.#nextId++;
        return new Promise<SherpaDone>((resolve, reject) => {
            this.#pending = { id, options, resolve, reject };
            const request = { id, text, out: options.out, sid: options.sid ?? 0, speed: options.speed ?? 1 };
            proc.stdin!.write(`${JSON.stringify(request)}\n`, (error?: Error | null) => {
                if (error) this.#die(error);
            });
        });
    }

    #start(): Promise<void> {
        if (this.#ready) return this.#ready;
        this.#buffer = '';
        this.#stderr = '';
        const proc = spawn(this.#spawn.command, this.#spawn.args, { stdio: ['pipe', 'pipe', 'pipe'] });
        this.#proc = proc;
        const ready = new Promise<void>((resolve, reject) => {
            this.#onReady = { resolve, reject };
        });
        // A rejection nobody awaited yet must not become an unhandled one.
        ready.catch(() => undefined);
        this.#ready = ready;
        proc.stdout?.setEncoding('utf8');
        proc.stdout?.on('data', (chunk: string) => this.#feed(chunk));
        proc.stderr?.on('data', (chunk: unknown) => {
            this.#stderr = (this.#stderr + String(chunk)).slice(-2000);
        });
        proc.on('error', (error: Error) => this.#die(error, proc));
        proc.on('exit', (code: number | null, signal: string | null) =>
            this.#die(
                new Error(`sherpa helper exited (${code ?? signal})${this.#stderr ? `: ${this.#stderr.trim()}` : ''}`),
                proc,
            ),
        );
        return ready;
    }

    #onReady: { resolve: () => void; reject: (error: Error) => void } | null = null;

    #feed(chunk: string): void {
        this.#buffer += chunk;
        let newline: number;
        while ((newline = this.#buffer.indexOf('\n')) >= 0) {
            const line = this.#buffer.slice(0, newline).trim();
            this.#buffer = this.#buffer.slice(newline + 1);
            if (line !== '') this.#handle(line);
        }
    }

    #handle(line: string): void {
        let message: Record<string, any>;
        try {
            message = JSON.parse(line);
        } catch {
            return; // not ours: ignore noise rather than fail a request over it
        }
        if (message.event === 'ready') {
            this.#onReady?.resolve();
            this.#onReady = null;
            return;
        }
        const pending = this.#pending;
        if (!pending || message.id !== pending.id) return;
        if (message.event === 'sentence') {
            pending.options.onSentence?.({
                index: message.index,
                file: message.file,
                samples: message.samples,
                rate: message.rate,
                ms: message.ms,
            });
        } else if (message.event === 'done') {
            this.#pending = null;
            pending.resolve({
                sentences: message.sentences,
                samples: message.samples,
                rate: message.rate,
                ms: message.ms,
            });
        } else if (message.event === 'error') {
            this.#pending = null;
            pending.reject(new Error(String(message.message ?? 'sherpa helper error')));
        }
    }

    #die(error: Error, proc?: ChildProcess): void {
        // An exit event of an already replaced process must not take down its successor.
        if (proc && proc !== this.#proc) return;
        this.#proc = null;
        this.#ready = null;
        this.#onReady?.reject(error);
        this.#onReady = null;
        const pending = this.#pending;
        this.#pending = null;
        pending?.reject(error);
    }
}
