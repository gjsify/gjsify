# @gjsify/speech-synthesis

The W3C Web Speech synthesis API for GJS: `speechSynthesis`, `SpeechSynthesis`, `SpeechSynthesisUtterance`, `SpeechSynthesisVoice`, `SpeechSynthesisEvent`, `SpeechSynthesisErrorEvent`. The backend is [libspiel](https://project-spiel.org) (`gi://Spiel?version=1.0`) and its speech providers. Linux only. Tier 3 (experimental, [ADR 0003](../../../docs/adr/0003-package-tiering.md)) until promoted. See [ADR 0121](../../../docs/adr/0121-speech-synthesis-on-gjs-via-libspiel.md).

Part of the [gjsify](https://github.com/gjsify/gjsify) project — Node.js and Web APIs for GJS (GNOME JavaScript).

## Installation

```bash
gjsify install @gjsify/speech-synthesis
```

## Usage

```typescript
import '@gjsify/speech-synthesis/register';

speechSynthesis.addEventListener('voiceschanged', () => {
    const voice = speechSynthesis.getVoices().find((v) => v.lang.startsWith('de'));
    const utterance = new SpeechSynthesisUtterance('Hallo Welt');
    if (voice) utterance.voice = voice;
    speechSynthesis.speak(utterance);
});
speechSynthesis.getVoices(); // starts the probe; [] until `voiceschanged`
```

## Without a speech stack

The W3C API cannot tell "no voices" from "no libspiel". Without the typelib or a provider, `getVoices()` returns `[]` and `speak()` fires an `error` event with `error: 'synthesis-unavailable'`. Ask why with the non-standard pair:

```typescript
import { hasSpeechSynthesisBackend, describeSpeechSynthesisBackend } from '@gjsify/speech-synthesis';

if (!hasSpeechSynthesisBackend()) console.log(describeSpeechSynthesisBackend());
```

Install voices with the Spiel Installer flatpak `org.project_spiel.SpielInstaller`.

## Local German voice (`sherpa` route)

Without libspiel or a speech provider, a Linux host (x64 or arm64) can still speak German: `@gjsify/sherpa-tts-linux-<arch>` is an optional dependency that ships a helper process (sherpa-onnx + espeak-ng, Piper voice `thorsten-medium`, CC0). Install the 63 MB voice once, then `speak()` works:

```typescript
import { installSynthesisModel, speechSynthesis } from '@gjsify/speech-synthesis';

await installSynthesisModel(); // sha256-verified download through @gjsify/model-store
speechSynthesis.speak(new SpeechSynthesisUtterance('Guten Morgen.'));
```

The default order is Spiel first, `sherpa` as the fallback; `new SpeechSynthesis({ prefer: 'sherpa' })` flips it and `sherpa: false` switches it off. Text is synthesised per sentence into WAV files and played with `pw-play`, `paplay` or `aplay` (inject your own `player` through `sherpa`). `cancel()` stops the helper; `pause()` has no effect on this route. Real-time factor about 0.05 on an x86-64 desktop.

**Licence boundary.** The helper links espeak-ng and is GPL-3.0-or-later (`@gjsify/sherpa-tts`). This package is MIT and only starts it as a child process (JSON lines on stdin/stdout); no code crosses that line. Not installing the optional dependency leaves everything here GPL-free.

## Notes

- `voiceURI` is `<provider>#<voice>`; the first voice is `default`.
- `rate` 0.1–10, `pitch` 0–2, `volume` 0–1 are clamped by this package.
- `cancel()` fires `error` with `canceled`; Spiel `word-started` becomes a `boundary` event.
- No cloud voices; apps bring their own.
- `src/backend.ts` asks `probeSpiel()` from `@gjsify/spiel-native`: the host's libspiel wins, the bundled prebuild is the fallback, and `describeSpeechSynthesisBackend()` says which one answered.

## License

MIT. The optional `@gjsify/sherpa-tts-linux-*` helper packages are GPL-3.0-or-later (see above).
