// WHATWG Blob/File polyfill for GJS
// Reference: Node.js lib/buffer.js (Blob), refs/deno/ext/web/09_file.js
// Node.js exports Blob from 'node:buffer' since v18.
// On GJS, globalThis.Blob is not available — this provides a minimal polyfill.

// Lazily instantiated — a top-level `new TextEncoder()` crashes the bundle on
// the NativeScript V8 runtime, where the global is registered after module eval.
// See buffer-codec.ts for the full rationale. No behaviour change elsewhere.
let _encoderInstance: TextEncoder | undefined;
const _encoder = (): TextEncoder => (_encoderInstance ??= new TextEncoder());

class BlobPolyfill implements Blob {
    _parts: BlobPart[];
    readonly size: number;
    readonly type: string;

    constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
        this._parts = parts || [];
        this.type = options?.type || '';
        this.size = this._parts.reduce((acc: number, part: BlobPart) => {
            if (typeof part === 'string') return acc + _encoder().encode(part).byteLength;
            if (part instanceof ArrayBuffer) return acc + part.byteLength;
            if (ArrayBuffer.isView(part)) return acc + part.byteLength;
            if (part && typeof (part as Blob).size === 'number') return acc + (part as Blob).size;
            return acc;
        }, 0);
    }

    async bytes(): Promise<Uint8Array<ArrayBuffer>> {
        const ab = await this.arrayBuffer();
        return new Uint8Array(ab);
    }

    async text(): Promise<string> {
        return new TextDecoder().decode(await this.arrayBuffer());
    }

    async arrayBuffer(): Promise<ArrayBuffer> {
        const chunks: Uint8Array[] = [];
        for (const part of this._parts) {
            if (typeof part === 'string') chunks.push(_encoder().encode(part));
            else if (part instanceof ArrayBuffer) chunks.push(new Uint8Array(part));
            else if (ArrayBuffer.isView(part))
                chunks.push(new Uint8Array(part.buffer as ArrayBuffer, part.byteOffset, part.byteLength));
            else if (part && typeof (part as Blob).arrayBuffer === 'function') {
                const ab = await (part as Blob).arrayBuffer();
                chunks.push(new Uint8Array(ab));
            }
        }
        const total = chunks.reduce((a, c) => a + c.byteLength, 0);
        const result = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
            result.set(c, offset);
            offset += c.byteLength;
        }
        return result.buffer as ArrayBuffer;
    }

    slice(start = 0, end = this.size, type = ''): Blob {
        const at = (index: number) => (index < 0 ? Math.max(this.size + index, 0) : Math.min(index, this.size));
        const from = at(start);
        const to = Math.max(at(end), from);
        const parts: BlobPart[] = [];
        let offset = 0;
        for (const part of this._parts) {
            // A nested Blob slices itself, so nothing has to be read here.
            const piece =
                typeof part === 'string'
                    ? _encoder().encode(part)
                    : ArrayBuffer.isView(part)
                      ? new Uint8Array(part.buffer as ArrayBuffer, part.byteOffset, part.byteLength)
                      : part;
            const size = 'size' in piece ? piece.size : piece.byteLength;
            const first = Math.max(from - offset, 0);
            const last = Math.min(to - offset, size);
            if (first < last) parts.push(piece.slice(first, last));
            offset += size;
        }
        return new BlobPolyfill(parts, { type });
    }

    /** What tells a Blob from any other object, for `fetch` and for libraries (Web IDL class string). */
    get [Symbol.toStringTag](): string {
        return 'Blob';
    }

    stream(): ReadableStream<Uint8Array<ArrayBuffer>> {
        // Bare `ReadableStream` is legitimate here: `--globals auto` registers it
        // from `@gjsify/web-streams`. One chunk on `pull` then close — chunking an
        // already in-memory blob buys no memory back.
        const blob = this;
        return new ReadableStream<Uint8Array<ArrayBuffer>>({
            async pull(controller) {
                const ab = await blob.arrayBuffer();
                controller.enqueue(new Uint8Array(ab));
                controller.close();
            },
        });
    }
}

class FilePolyfill extends BlobPolyfill {
    readonly name: string;
    readonly lastModified: number;
    readonly webkitRelativePath: string = '';

    constructor(parts: BlobPart[], name: string, options?: FilePropertyBag) {
        super(parts, options);
        this.name = name;
        this.lastModified = options?.lastModified ?? Date.now();
    }

    get [Symbol.toStringTag](): string {
        return 'File';
    }
}

/** Module-local typed view of the globals this file reads. `File` exists
 *  on lib.dom but not on the GJS lib.* base — `globalThis.File` is
 *  populated by `@gjsify/formdata/register`. Read through a typed view
 *  rather than `(globalThis as any).File`. */
interface _FilePolyfillHost {
    File?: typeof FilePolyfill;
}

// Use native if available, polyfill otherwise
const Blob = globalThis.Blob ?? BlobPolyfill;
const File = (globalThis as unknown as _FilePolyfillHost).File ?? FilePolyfill;

export { Blob, File };
