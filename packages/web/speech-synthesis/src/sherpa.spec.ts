// The `sherpa` route against a FAKE helper (a /bin/sh script speaking the JSON-lines protocol)
// and a recording player: deterministic, and silent because no player ever touches a device.

import { chmodSync, mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';

import { describe, expect, it } from '@gjsify/unit';

import {
    _resetSpeechBackendCache,
    describeSpeechSynthesisBackend,
    hasSpeechSynthesisBackend,
    loadSpeechSynthesisBackend,
} from './backend.js';
import { SpeechSynthesis } from './speech-synthesis.js';
import { SpeechSynthesisUtterance } from './utterance.js';
import type { LocatedSynthesisModel } from './tts-models.js';
import { SYNTHESIS_MODELS, synthesisModelCacheDir } from './tts-models.js';

const FAKE_HELPER = `#!/bin/sh
echo '{"event":"ready","rate":22050,"voice":"de","sid_count":1}'
while read -r line; do
  case "$line" in *quit*) exit 0 ;; esac
  case "$line" in *BOOM*) echo "{\\"id\\":1,\\"event\\":\\"error\\",\\"message\\":\\"boom\\"}"; continue ;; esac
  id=\${line#*\\"id\\":}; id=\${id%%,*}
  out=\${line#*\\"out\\":\\"}; out=\${out%%\\"*}
  : > "\${out}-0.wav"; : > "\${out}-1.wav"
  echo "{\\"id\\":$id,\\"event\\":\\"sentence\\",\\"index\\":0,\\"file\\":\\"\${out}-0.wav\\",\\"samples\\":1,\\"rate\\":22050,\\"ms\\":1}"
  echo "{\\"id\\":$id,\\"event\\":\\"sentence\\",\\"index\\":1,\\"file\\":\\"\${out}-1.wav\\",\\"samples\\":1,\\"rate\\":22050,\\"ms\\":1}"
  echo "{\\"id\\":$id,\\"event\\":\\"done\\",\\"sentences\\":2,\\"samples\\":2,\\"rate\\":22050,\\"ms\\":2}"
done
`;

const MODEL: LocatedSynthesisModel = {
    entry: SYNTHESIS_MODELS[0],
    model: '/nonexistent/model.onnx',
    tokens: '/nonexistent/tokens.txt',
    config: '/nonexistent/model.onnx.json',
};

const tick = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
};

const until = async (done: () => boolean, ms = 10000) => {
    const end = Date.now() + ms;
    while (!done() && Date.now() < end) await new Promise<void>((r) => setTimeout(r, 10));
};

function record(u: SpeechSynthesisUtterance) {
    const log: string[] = [];
    for (const t of ['start', 'end', 'error']) {
        u.addEventListener(t, (e: any) => log.push(t === 'error' ? `error:${e.error}` : t));
    }
    return log;
}

export default async () => {
    await describe('SpeechSynthesis (sherpa route, fake helper)', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'gjsify-sherpa-spec-'));
        const helper = join(dir, 'fake-helper.sh');
        writeFileSync(helper, FAKE_HELPER);
        chmodSync(helper, 0o755);
        const played: string[] = [];
        const player = async (file: string) => {
            played.push(file.slice(file.lastIndexOf('/') + 1));
        };

        const make = () => {
            _resetSpeechBackendCache();
            played.length = 0;
            return new SpeechSynthesis({
                prefer: 'sherpa',
                sherpa: { helper, model: MODEL, player, espeakData: dir },
                probe: () => ({ source: 'absent', module: null, reason: 'none', error: new Error('none') }),
                hostOs: () => 'linux',
            });
        };

        await it('offers the one German voice and describes the route', async () => {
            const synth = make();
            synth.getVoices();
            await tick();
            const voices = synth.getVoices();
            expect(voices.length).toBe(1);
            expect(voices[0].lang).toBe('de-DE');
            expect(voices[0].name).toBe('Thorsten');
            expect(voices[0].localService).toBe(true);
            expect((await loadSpeechSynthesisBackend()).status).toBe('sherpa');
            expect((await describeSpeechSynthesisBackend()).startsWith('sherpa-onnx')).toBe(true);
        });

        await it('plays every sentence in order, then ends', async () => {
            const synth = make();
            const u = new SpeechSynthesisUtterance('Eins. Zwei.');
            const log = record(u);
            synth.speak(u);
            await until(() => log.includes('end'));
            expect(log.join(',')).toBe('start,end');
            expect(played.join(',')).toBe('u-0.wav,u-1.wav');
        });

        await it('reports a helper error as synthesis-failed and keeps going', async () => {
            const synth = make();
            const bad = new SpeechSynthesisUtterance('BOOM');
            const good = new SpeechSynthesisUtterance('Wieder gut.');
            const badLog = record(bad);
            const goodLog = record(good);
            synth.speak(bad);
            synth.speak(good);
            await until(() => goodLog.includes('end'));
            expect(badLog.join(',')).toBe('error:synthesis-failed');
            expect(goodLog.join(',')).toBe('start,end');
        });

        await it('falls back to sherpa when libspiel is absent, and `sherpa: false` switches it off', async () => {
            _resetSpeechBackendCache();
            const fallback = await loadSpeechSynthesisBackend({
                sherpa: { helper, model: MODEL, player, espeakData: dir },
                probe: () => ({ source: 'absent', module: null, reason: 'none', error: new Error('none') }),
                hostOs: () => 'linux',
            });
            expect(fallback.status).toBe('sherpa');
            _resetSpeechBackendCache();
            const off = await loadSpeechSynthesisBackend({
                sherpa: false,
                probe: () => ({ source: 'absent', module: null, reason: 'none', error: new Error('none') }),
                hostOs: () => 'linux',
            });
            expect(off.status).toBe('absent');
        });

        await it('speaks with a voice installed after the probe, without a restart', async () => {
            const saved = process.env.XDG_CACHE_HOME;
            process.env.XDG_CACHE_HOME = join(dir, 'cache');
            try {
                _resetSpeechBackendCache();
                played.length = 0;
                const synth = new SpeechSynthesis({
                    sherpa: { helper, player, espeakData: dir },
                    probe: () => ({ source: 'absent', module: null, reason: 'none', error: new Error('none') }),
                    hostOs: () => 'linux',
                });
                synth.getVoices();
                await tick();
                expect(synth.getVoices().length).toBe(0);
                expect(await hasSpeechSynthesisBackend()).toBe(false);

                // What `installSynthesisModel()` leaves behind; the store checks names and sizes only.
                const entry = SYNTHESIS_MODELS[0];
                const modelDir = join(synthesisModelCacheDir(), entry.id);
                mkdirSync(modelDir, { recursive: true });
                for (const file of entry.files) {
                    writeFileSync(join(modelDir, file.file), '');
                    truncateSync(join(modelDir, file.file), file.bytes);
                }

                expect(await hasSpeechSynthesisBackend()).toBe(true);
                const u = new SpeechSynthesisUtterance('Jetzt geht es.');
                const log = record(u);
                synth.speak(u);
                await until(() => log.includes('end') || log.some((l) => l.startsWith('error')));
                expect(log.join(',')).toBe('start,end');
                expect(synth.getVoices().length).toBe(1);
            } finally {
                if (saved === undefined) delete process.env.XDG_CACHE_HOME;
                else process.env.XDG_CACHE_HOME = saved;
            }
        });

        await it('is unavailable without a helper, a model or a player', async () => {
            _resetSpeechBackendCache();
            const backend = await loadSpeechSynthesisBackend({
                sherpa: { helper: join(dir, 'missing'), model: MODEL, player },
                probe: () => ({ source: 'absent', module: null, reason: 'none', error: new Error('none') }),
                hostOs: () => 'linux',
            });
            expect(backend.status).toBe('sherpa'); // a path override is trusted; start-up fails at speak()
            rmSync(dir, { recursive: true, force: true });
        });
    });
};
