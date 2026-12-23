# @gjsify/install

Install npm packages into a directory your application owns, without npm on the machine. Resolves dependencies, verifies integrity, skips packages for other platforms, and writes bin launchers. It is the installer behind `gjsify install`. Runs on both Node.js (24 or newer) and GJS.

Part of the [gjsify](https://github.com/gjsify/gjsify) project — Node.js and Web APIs for GJS (GNOME JavaScript).

## Installation

```bash
gjsify install @gjsify/install
```

## Usage

```typescript
import { install, installedVersion, uninstall } from '@gjsify/install';

const prefix = '/home/me/.local/share/my-app/tools'; // holds node_modules/ and gjsify-lock.json
const binDir = `${prefix}/bin`;

const { installed, bins, refusedBins, skippedScripts } = await install(['pi-acp'], {
    prefix,
    binDir,
    signal: AbortSignal.timeout(120_000),
    progress: {
        beginPhase: (phase, total) => console.log(phase, total), // 'resolve', then 'download'
        update: ({ current, total, name }) => console.log(`${current}/${total} ${name ?? ''}`),
        endPhase: () => {},
    },
});
installed; // [{ name: 'pi-acp', version: '…' }]
bins; // [{ name: 'pi-acp', target: '…/pi-acp/dist/index.js', link: '…/bin/pi-acp' }]
refusedBins; // launchers not written, because binDir holds someone else's file of that name
skippedScripts; // [{ name, version, script }] of packages whose install script did not run

installedVersion('pi-acp', prefix); // '0.1.0', or null
await install(['pi-acp@0.2.0'], { prefix, binDir }); // update to a pinned version
await uninstall(['pi-acp'], { prefix, binDir }); // offline
```

- **Several packages can share a prefix.** Installing or updating one leaves the others at their version, and each keeps the dependency versions it needs.
- **Specs** are `name`, `name@1.2.3`, `name@^1` or `name@tag`. A tag or range picks the newest match on every call. Git, file and tarball URL specs are not supported.
- **A failed or cancelled install** leaves the packages and the lockfile as they were. Everything is downloaded and extracted before the first package is replaced, and a launcher that cannot be written undoes the update.
- **Every tarball is verified** against the strongest hash the registry names, or its `shasum`. One with neither is refused.
- **Registry**: `registry` is used for every package and wins over any `.npmrc`, its `@scope:registry` lines included. Without `npmrc` (a config from `parseNpmrc()`), `~/.npmrc` and `<prefix>/.npmrc` are merged, the prefix's keys winning.
- **Lifecycle scripts never run**, so a package that needs its `postinstall` will not work. `skippedScripts` names those with no native binary for this platform.
- **A launcher never replaces a file it does not own** in `binDir`. `refusedBins` lists those.
- **A launcher runs the bin's own interpreter.** A package with a `#!/usr/bin/env node` bin still needs Node at run time.
- Warnings, such as a peer dependency conflict, go to `console.warn`.

The subpath exports (`@gjsify/install/platform-check`, …) are the building blocks `@gjsify/cli` uses.

## License

MIT
