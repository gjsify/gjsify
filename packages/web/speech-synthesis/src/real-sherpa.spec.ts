// One test against the REAL helper and voice. Audio goes to a WAV file under the temp dir and is
// inspected as bytes: nothing here opens a sound device. Skips without the helper or the model.

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';

import { describe, expect, it } from '@gjsify/unit';

import { findSherpaHelper } from './sherpa-engine.js';
import { SherpaHelper } from './sherpa-helper.js';
import { locateSynthesisModel } from './tts-models.js';

/** `GJSIFY_TEST_TTS_MODEL_DIR` points at a directory holding the three model files, for machines whose cache is empty. */
function modelPaths() {
    const dir = process.env.GJSIFY_TEST_TTS_MODEL_DIR;
    if (dir) {
        const model = join(dir, 'de_DE-thorsten-medium.onnx');
        if (existsSync(model)) return { model, tokens: join(dir, 'tokens.txt'), config: `${model}.json` };
    }
    return locateSynthesisModel();
}

export default async () => {
    await describe('sherpa helper (real voice, WAV file only)', async () => {
        await it('synthesises German text into a non-silent WAV, or skips', async () => {
            const command = findSherpaHelper();
            const model = modelPaths();
            if (!command || !model) {
                console.log(`SKIP: ${command ? 'voice not downloaded' : 'no sherpa-tts helper installed'}`);
                return;
            }
            const out = mkdtempSync(join(tmpdir(), 'gjsify-sherpa-real-'));
            const helper = new SherpaHelper({
                command,
                args: [
                    '--model',
                    model.model,
                    '--tokens',
                    model.tokens,
                    '--espeak-data',
                    join(dirname(command), 'espeak-ng-data'),
                    '--config',
                    model.config,
                    '--threads',
                    '2',
                ],
            });
            try {
                const files: string[] = [];
                const done = await helper.synthesize('Guten Morgen. Das ist ein Test.', {
                    out: join(out, 'u'),
                    onSentence: (s) => files.push(s.file),
                });
                expect(done.sentences).toBe(2);
                expect(done.rate).toBe(22050);
                for (const file of files) {
                    const bytes = readFileSync(file);
                    expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
                    expect(bytes.subarray(8, 12).toString('latin1')).toBe('WAVE');
                    let peak = 0;
                    for (let i = 44; i + 1 < bytes.length; i += 2)
                        peak = Math.max(peak, Math.abs(bytes.readInt16LE(i)));
                    expect(peak > 500).toBe(true);
                }
            } finally {
                helper.close();
                rmSync(out, { recursive: true, force: true });
            }
        });
    });
};
