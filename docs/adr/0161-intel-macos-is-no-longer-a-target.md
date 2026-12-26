# 161. Intel macOS is no longer a target

- Status: **Accepted** (2026-12-25)
- Date: 2026-12-25
- Deciders: Pascal Garber
- Related: [ADR 0017](0017-native-package-distribution.md) (per-target packages),
  [ADR 0018](0018-os-axis-declaration.md) (the target set this amends),
  [ADR 0024](0024-ship-installable-artifacts.md) (`gjsify ship`),
  [ADR 0074](0074-one-declared-macos-floor.md) (the macOS floor, which foresaw this),
  [ADR 0101](0101-portals-are-the-platform-seam-below-the-gtk-api.md) (a missing backend is an error that
  names itself)

## Context

`darwin-x64` was a target because it could be tested without buying hardware: Intel macOS runs in a
VM on a Linux workstation, and GitHub had an Intel runner. Both reasons are going away.

- **Homebrew no longer bottles x86_64 macOS** (Tier 3). Every darwin leg takes GTK from Homebrew, so
  each `brew install` on an Intel runner began to compile its dependencies. #2878 had already made
  the Intel prebuild leg `continue-on-error`, which means a release could ship stale Intel binaries.
- **GitHub's last Intel image, `macos-15-intel`, ends in 2027.** ADR 0074 recorded that x64 goes when
  the image does.
- Intel jobs take slots from the macOS pool that the Apple-silicon legs need.

## Decision

1. **`darwin-x64` is removed from the target set.** The set is `linux-x64`, `linux-arm64`,
   `darwin-arm64`, `win32-x64` and `win32-arm64`.
2. **`darwin-arm64` keeps every leg it has**, on GitHub's arm64 runners. No step ran on Intel only.
   What is lost is the second brew prefix (`/usr/local`): code that hardcodes `/opt/homebrew` is no
   longer caught by a red Intel leg. The relocation checks derive the prefix, and the synthetic
   Mach-O tests keep their x64 images, because telling architectures apart is what they test.
3. **The 16 `@gjsify/*-darwin-x64` packages leave the repository** together with their
   `gjsify.platforms` and `optionalDependencies` entries, their CI legs and their place in the
   release train. Third-party packages for Intel macOS (esbuild, sharp, llama.cpp) are not ours to
   drop and stay in the lockfile and in the tables that name them.
4. **An Intel Mac that reaches a removed native part fails and is told why.** Without this, an
   optional bridge would read as absent and the app would go on without raw mode, OCSP or HTTP/2.
   The message names the target, this ADR and the last version that has the binaries.

| Where an Intel Mac arrives | What happens |
|---|---|
| An app on GJS that loads one of gjsify's optional bridges (`loadOptionalNativeModule`, `sab-native`) | `RetiredTargetError`. `@gjsify/process` loads the terminal bridge, so nearly every app stops at start |
| `@gjsify/gamepad` | Reported as a fault, not as a host without a backend |
| `@gjsify/webgl`, `webrtc-native`, `http-soup-bridge` | Never optional: girepository's own "Typelib file for namespace … not found" |
| `npm install @gjsify/node-gi` | The install script fails instead of starting a source build |
| `import '@gjsify/node-gi'`, and `gjsify showcase --runtime node` through it | Throws |
| `gjsify ship darwin --arch x64` | Refuses to pack. `--stage` warns that nothing can pack the stage |
| A `gjsify.ship.giCompanions."darwin-x64"` key | Fails the run, also when packing arm64 |

A bridge or addon somebody built on their own Intel Mac still loads. gjsify does not test it.

## What Intel users keep and lose

- **Keep:** everything published. No version is unpublished or deprecated. `0.64.75` is the last
  release with Intel binaries, and a project that pins every `@gjsify/*` package to it works as it
  does today. An app already packed for Intel is not affected.
- **Keep:** the pure JavaScript packages, and the CLI under Node for `--app browser` and other builds
  that need no gjsify binary.
- **Lose:** every later release for GJS and node-gi apps, including security fixes.

## Consequences

- An app that ships an Intel build must stay on `0.64.75` or drop that build before it updates.
- The macOS floor stays 15.0 (ADR 0074). Its bound is now `macos-15`, the oldest arm64 image.
- A target can be retired again the same way: `retired-targets.ts` in `@gjsify/utils` is a table.
- Coming back would need bottles from Homebrew or our own GTK build for x86_64, and a runner.
