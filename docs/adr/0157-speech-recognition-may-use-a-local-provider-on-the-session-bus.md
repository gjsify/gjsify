# 157. `SpeechRecognition` may use a local provider on the session bus

- Status: **Accepted** (2026-12-15)
- Date: 2026-12-15
- Deciders: Pascal Garber
- Amends: [ADR 0127](0127-speech-recognition-on-local-engines.md) decision 3 and decision 4
- Related: [ADR 0121](0121-speech-synthesis-on-gjs-via-libspiel.md) (the synthesis provider
  interface this one mirrors), [ADR 0132](0132-ai-capabilities-share-one-shape.md);
  `packages/web/speech-recognition`

## Context

ADR 0127 decision 3 says "Nothing in gjsify talks to a recognition service". It was written
against cloud services, and that stays true. It also rules out something it did not mean to: a
recognizer that another process on the same machine already runs, with models the user
installed once for every app.

`org.atollos.Speech.Recognizer` (from [atoll-os/atoll](https://github.com/atoll-os/atoll)) is such an
interface. It is the recognition counterpart of libspiel's `org.freedesktop.Speech.Provider`: a
provider is a session-bus service, one `Recognize` call is one recognition, and audio and results
travel over file descriptors the caller passes, so nothing the user says is broadcast on the bus.
Its contract says recognition is on the device and a provider never sends audio or text to a
network service. Apps (Curlew, Lotsman) should recognise speech on any Linux, with or without
a distribution that ships a provider.

## Decision

1. **A local provider on the session bus is an allowed engine.** A provider is a well-known name
   ending in `Speech.Recognizer`, with the object path `/` plus the name with dots as slashes.
   The interface XML is copied into the package; its owner stays atoll-os/atoll.
2. **`processLocally` stays `true`.** The provider interface obliges a provider to recognise on
   the device. gjsify still talks to no recognition *service*; the rest of ADR 0127 decision 3
   stands, including that `processLocally = false` throws.
3. **The provider wins only when it covers the language.** `SpeechRecognition` asks the session
   bus for a provider whose `Models` property has a model for `lang` (exact tag first, then the
   same language). Without one, or without a session bus, the in-process sherpa engine runs as
   before. An `engine` passed in `SpeechRecognitionInit` skips the lookup.
4. **The seam is extended, not faked.** A provider endpoints and decides turns itself, so it is
   not a `RecognizerEngine` ("feed samples, read the hypothesis"). The session has a second path
   that streams PCM to the descriptor and turns result lines into the same events. It uses no
   VAD, no model cache and no sherpa prebuild.
5. **`available()` and `install()` count a provider.** A language a provider covers is
   `available`, and `install()` has nothing to fetch for it. Languages the provider does not
   cover are judged by the sherpa engine, as before.
6. **A provider that fails to start is an error, not a fallback.** A `Recognize` call that the
   provider refuses fires `service-not-allowed`. Silently switching engines mid-session would
   hide a broken provider and change the recognition quality under the app.

## Consequences

- The package needs the `Gio`, `GioUnix` and `GLib` typelibs, which GJS always has. The Linux
  `osNotes` say a provider needs nothing else; macOS and Windows have no session bus provider
  today and keep `unavailable`.
- Discovery reads `ListNames` and `ListActivatableNames` and a provider's properties, which can
  start an activatable service. `available()` is therefore no longer free of side effects when a
  provider is only activatable.
- The tests export a fake provider on a private bus (`Gio.TestDBus`); they skip with a message
  where `dbus-daemon` is absent.
