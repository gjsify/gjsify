// Keyword text -> sherpa-onnx keyword format. No model, no prebuild: the
// sentencepiece scores are built in memory as the protobuf `bpe.model` uses.

import { describe, expect, it } from '@gjsify/unit';

import { createKeywordEncoder, parseSentencePieceScores, parseTokenPieces } from './keywords.js';

function varint(n: number): number[] {
    const out: number[] = [];
    while (n > 0x7f) {
        out.push((n & 0x7f) | 0x80);
        n = Math.floor(n / 128);
    }
    out.push(n);
    return out;
}

/** A ModelProto with `pieces` (field 1: piece = 1, score = 2, type = 3). */
function modelProto(pieces: Array<[string, number, number]>): Uint8Array {
    const bytes: number[] = [];
    for (const [piece, score, type] of pieces) {
        const text = Array.from(new TextEncoder().encode(piece));
        const f = new Uint8Array(4);
        new DataView(f.buffer).setFloat32(0, score, true);
        const body = [0x0a, ...varint(text.length), ...text, 0x15, ...f, 0x18, ...varint(type)];
        bytes.push(0x0a, ...varint(body.length), ...body);
    }
    return Uint8Array.from(bytes);
}

const PIECES: Array<[string, number, number]> = [
    ['<unk>', 0, 2],
    ['\u2581HE', -3, 1],
    ['\u2581H', -4, 1],
    ['E', -5, 1],
    ['LL', -3, 1],
    ['L', -4, 1],
    ['O', -2, 1],
    ['\u2581WORLD', -4, 1],
    ['\u2581W', -5, 1],
    ['ORLD', -6, 1],
    ['\u2581UP', -3, 1],
    ['\u2581', -9, 1],
];

const TOKENS = ['<unk> 0', ...PIECES.slice(1).filter(([p]) => p !== 'ORLD').map(([p], i) => `${p} ${i + 1}`)].join('\n');

function encoder() {
    return createKeywordEncoder(parseSentencePieceScores(modelProto(PIECES)), parseTokenPieces(TOKENS));
}

export default async () => {
    await describe('parseSentencePieceScores', async () => {
        await it('reads normal pieces and skips control pieces', async () => {
            const scores = parseSentencePieceScores(modelProto(PIECES));
            expect(scores.has('<unk>')).toBe(false);
            expect(scores.get('\u2581HE')).toBe(-3);
            expect(scores.get('O')).toBe(-2);
        });
        await it('rejects a truncated model', async () => {
            expect(() => parseSentencePieceScores(Uint8Array.from([0x0a]))).toThrow();
        });
    });

    await describe('parseTokenPieces', async () => {
        await it('takes the first column and ignores blank lines', async () => {
            const pieces = parseTokenPieces('<blk> 0\n\u2581HE 1\n\nLL 2\n');
            expect(pieces.has('\u2581HE')).toBe(true);
            expect(pieces.has('LL')).toBe(true);
            expect(pieces.has('1')).toBe(false);
            expect(pieces.size).toBe(3);
        });
    });

    await describe('keyword encoder', async () => {
        await it('splits text into the best-scoring pieces, upper-cased', async () => {
            expect(encoder().encode('hello world')).toBe('\u2581HE LL O \u2581WORLD');
        });
        await it('only uses pieces the tokens file knows', async () => {
            // Spellable with the full token set, not once ▁WORLD is missing from tokens.txt.
            expect(encoder().encode('world')).toBe('▁WORLD');
            const scores = parseSentencePieceScores(modelProto(PIECES));
            const without = createKeywordEncoder(scores, parseTokenPieces(TOKENS.replace('▁WORLD', '▁WORLDX')));
            expect(() => without.encode('world')).toThrow();
        });
        await it('throws for a word it cannot spell and for empty input', async () => {
            expect(() => encoder().encode('xyzzy')).toThrow();
            expect(() => encoder().encode('   ')).toThrow();
        });
        await it('formats a keyword list in sherpa-onnx file format', async () => {
            const text = encoder().format([
                'hello',
                { phrase: 'up', boost: 1.5, threshold: 0.2, name: 'light up' },
            ]);
            expect(text).toBe('\u2581HE LL O\n\u2581UP :1.5 #0.2 @light_up');
        });
    });
};
