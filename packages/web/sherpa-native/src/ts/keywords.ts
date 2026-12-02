// Keyword text -> the token pieces sherpa-onnx's keyword spotter wants.
//
// sherpa-onnx's C API takes keywords ALREADY split into the model's
// sentencepiece pieces (`▁HE LL O ▁WORLD`); only its Python CLI can do the
// splitting. The KWS models ship `bpe.model`, which is a sentencepiece UNIGRAM
// model despite the name — measured: greedy and merge-order BPE reproduce 4 and
// 5 of the 9 reference keywords in the gigaspeech model's `keywords.txt`, the
// highest-scoring segmentation reproduces all 9. So this reads the piece
// scores out of the protobuf and runs a Viterbi pass, restricted to pieces the
// model's tokens.txt knows (a piece outside it would make sherpa-onnx refuse
// the whole keyword set).

import GLib from 'gi://GLib?version=2.0';

/** One keyword, optionally tuned. `phrase` is plain text ("hey computer"). */
export interface KeywordSpec {
    phrase: string;
    /** Name reported on a hit (no spaces; they become `_`). Defaults to the phrase, upper-cased. */
    name?: string;
    /** Per-keyword boost (sherpa-onnx `:`); higher fires more easily. */
    boost?: number;
    /** Per-keyword threshold (sherpa-onnx `#`); higher is more conservative. */
    threshold?: number;
}

export type Keyword = string | KeywordSpec;

const MARK = '\u2581'; // ▁ — sentencepiece's word-start marker

/** Piece -> log-probability score, from a sentencepiece `.model` file's bytes. */
export function parseSentencePieceScores(bytes: Uint8Array): Map<string, number> {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const scores = new Map<string, number>();
    let pos = 0;

    const varint = (): number => {
        let result = 0;
        let shift = 0;
        let byte: number;
        do {
            if (pos >= bytes.length) throw new Error('truncated sentencepiece model');
            byte = bytes[pos++];
            result += (byte & 0x7f) * 2 ** shift;
            shift += 7;
        } while (byte & 0x80);
        return result;
    };
    const skip = (wire: number): void => {
        if (wire === 0) varint();
        else if (wire === 1) pos += 8;
        else if (wire === 2) pos += varint();
        else if (wire === 5) pos += 4;
        else throw new Error(`unsupported protobuf wire type ${wire}`);
    };
    const decoder = new TextDecoder();

    while (pos < bytes.length) {
        const tag = varint();
        // ModelProto.pieces (field 1): { piece = 1, score = 2, type = 3 }
        if (tag >> 3 !== 1 || (tag & 7) !== 2) {
            skip(tag & 7);
            continue;
        }
        const end = pos + varint();
        let piece = '';
        let score = 0;
        let type = 1; // NORMAL
        while (pos < end) {
            const inner = varint();
            const field = inner >> 3;
            const wire = inner & 7;
            if (field === 1 && wire === 2) {
                const length = varint();
                piece = decoder.decode(bytes.subarray(pos, pos + length));
                pos += length;
            } else if (field === 2 && wire === 5) {
                score = view.getFloat32(pos, true);
                pos += 4;
            } else if (field === 3 && wire === 0) {
                type = varint();
            } else {
                skip(wire);
            }
        }
        // NORMAL (1) and USER_DEFINED (4) pieces can appear in a segmentation.
        if (type === 1 || type === 4) scores.set(piece, score);
    }
    return scores;
}

/** The pieces named in a sherpa-onnx `tokens.txt` (`<piece> <id>` per line). */
export function parseTokenPieces(tokensText: string): Set<string> {
    const pieces = new Set<string>();
    for (const line of tokensText.split('\n')) {
        const piece = line.trim().split(/\s+/)[0];
        if (piece) pieces.add(piece);
    }
    return pieces;
}

export interface KeywordEncoder {
    /** `"hello world"` -> `"▁HE LL O ▁WORLD"`. Throws when a word cannot be spelled. */
    encode(phrase: string): string;
    /** Render a keyword list in sherpa-onnx's keyword-file format, one per line. */
    format(keywords: readonly Keyword[]): string;
}

export function createKeywordEncoder(scores: Map<string, number>, pieces: Set<string>): KeywordEncoder {
    const usable = (piece: string) => scores.has(piece) && pieces.has(piece);

    const encodeWord = (word: string): string[] => {
        const chars = [...(MARK + word)];
        const best: Array<{ score: number; pieces: string[] } | null> = Array.from(
            { length: chars.length + 1 },
            () => null,
        );
        best[0] = { score: 0, pieces: [] };
        for (let from = 0; from < chars.length; from++) {
            const head = best[from];
            if (!head) continue;
            for (let to = from + 1; to <= chars.length; to++) {
                const piece = chars.slice(from, to).join('');
                if (!usable(piece)) continue;
                const score = head.score + scores.get(piece)!;
                const current = best[to];
                if (!current || score > current.score) best[to] = { score, pieces: [...head.pieces, piece] };
            }
        }
        const result = best[chars.length];
        if (!result) throw new Error(`cannot spell "${word}" with this model's tokens`);
        return result.pieces;
    };

    const encode = (phrase: string): string => {
        const words = phrase.trim().toUpperCase().split(/\s+/).filter(Boolean);
        if (words.length === 0) throw new Error('empty keyword');
        return words.flatMap(encodeWord).join(' ');
    };

    const format = (keywords: readonly Keyword[]): string =>
        keywords
            .map((keyword) => {
                const spec: KeywordSpec = typeof keyword === 'string' ? { phrase: keyword } : keyword;
                let line = encode(spec.phrase);
                if (spec.boost !== undefined) line += ` :${spec.boost}`;
                if (spec.threshold !== undefined) line += ` #${spec.threshold}`;
                if (spec.name !== undefined) line += ` @${spec.name.trim().replace(/\s+/g, '_')}`;
                return line;
            })
            .join('\n');

    return { encode, format };
}

function readFile(path: string): Uint8Array {
    const [ok, contents] = GLib.file_get_contents(path);
    if (!ok) throw new Error(`cannot read ${path}`);
    return contents;
}

/** Build an encoder from a model's `bpe.model` and `tokens.txt`. */
export function loadKeywordEncoder(bpeModelPath: string, tokensPath: string): KeywordEncoder {
    return createKeywordEncoder(
        parseSentencePieceScores(readFile(bpeModelPath)),
        parseTokenPieces(new TextDecoder().decode(readFile(tokensPath))),
    );
}
