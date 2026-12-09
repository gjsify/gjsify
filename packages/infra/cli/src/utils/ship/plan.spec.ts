// SPDX-License-Identifier: MIT
// What lands where, and — the half that matters — what is REFUSED.
//
// The planner is pure so these cases can be written without building an app,
// and the refusals are the reason it is pure at all: an icon whose size cannot
// be told, two icons colliding on one destination, a schema named so it would
// collide with another package's in the one shared system directory, and an
// `extraFiles` destination climbing out of the prefix. Every one of those
// produces a package that INSTALLS and is wrong, which is the class this
// project pays the most for.

import { describe, expect, it } from '@gjsify/unit';
import { gunzip } from '@gjsify/tar';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { assertOverlayIsLicensed, iconThemeDir, planOverlay, planStage, type StageInputs } from './plan.js';
import { FORMATS } from './formats.js';
import { renderLauncher } from './launcher.js';
import { LAYOUTS } from './layout.js';
import type { ShipSettings } from './types.js';

function settings(overrides: Partial<ShipSettings> = {}): ShipSettings {
    return {
        projectDir: '/project',
        appId: 'org.example.Hello',
        name: 'Hello',
        binaryName: 'hello',
        version: '1.0.0',
        release: '1',
        maintainer: 'Dev <dev@example.org>',
        summary: 'A demo',
        description: ['A demo'],
        license: 'MIT',
        homepage: 'https://example.org',
        section: 'gnome',
        group: 'Applications/System',
        kind: 'app',
        mimeTypes: [],
        extraDepends: { deb: [], rpm: [], apk: [] },
        bundlePath: '/project/dist/gjs.js',
        bundleDir: '/project/dist',
        iconFiles: [],
        schemaFiles: [],
        typelibFiles: [],
        formatFiles: {},
        localeFiles: [],
        fontFiles: [],
        extraFiles: {},
        extraExecutables: [],
        execArgs: [],
        desktopExecArgs: [],
        executables: [],
        outDir: 'ship',
        arch: 'x64',
        app: 'gjs' as const,
        layoutOs: 'linux',
        minGjsVersion: '1.86',
        minNodeVersion: '24',
        ...overrides,
    };
}

function inputs(overrides: Partial<StageInputs> = {}): StageInputs {
    return {
        bundleFiles: ['gjs.js'],
        launcher: '#!/bin/sh\n',
        metainfo: '<component/>\n',
        desktopEntry: '[Desktop Entry]\n',
        // 2026-09-05T12:34:56Z — a fixed build stamp, so the changelog trailer below
        // is an equality rather than an "is a date" shape check.
        mtime: 1_788_611_696,
        ...overrides,
    };
}

/** The message an awaited rejection carried, or `''` when it resolved. */
async function rejection(promise: Promise<unknown>): Promise<string> {
    try {
        await promise;
        return '';
    } catch (error) {
        return (error as Error).message;
    }
}

export default async () => {
    await describe('planStage', async () => {
        await it('places the launcher, the bundle and the metadata', async () => {
            const paths = planStage(settings(), inputs()).map((file) => file.path);
            expect(paths).toStrictEqual([
                'bin/hello',
                'lib/hello/gjs.js',
                'share/applications/org.example.Hello.desktop',
                'share/metainfo/org.example.Hello.metainfo.xml',
            ]);
        });

        await it('stages a further executable as bin/<name>, sharing the one bundle', async () => {
            const exes = [{ name: 'hello-bridge', entry: 'bridge.mjs', gui: false }];
            const files = planStage(
                settings({ executables: exes }),
                inputs({
                    bundleFiles: ['gjs.js', 'bridge.mjs'],
                    executableLaunchers: { 'hello-bridge': '#!/bin/sh\nB\n' },
                }),
            );
            const bridge = files.find((file) => file.path === 'bin/hello-bridge');
            expect(bridge?.mode).toBe(0o755);
            expect(files.filter((file) => file.path.startsWith('lib/hello/')).length).toBe(2);
        });

        await it('refuses a further executable whose entry is not in the bundle', async () => {
            const exes = [{ name: 'hello-bridge', entry: 'missing.mjs', gui: false }];
            let message = '';
            try {
                planStage(settings({ executables: exes }), inputs({ executableLaunchers: { 'hello-bridge': 'x' } }));
            } catch (error) {
                message = (error as Error).message;
            }
            expect(message).toContain('missing.mjs');
        });

        await it('makes the launcher executable and the data not', async () => {
            const files = planStage(settings(), inputs());
            expect(files.find((file) => file.path === 'bin/hello')?.mode).toBe(0o755);
            expect(files.find((file) => file.path === 'lib/hello/gjs.js')?.mode).toBe(0o644);
        });

        await it('keeps a native module executable', async () => {
            const files = planStage(settings(), inputs({ bundleFiles: ['gjs.js', 'native.node'] }));
            expect(files.find((file) => file.path === 'lib/hello/native.node')?.mode).toBe(0o755);
        });

        await it('stages neither desktop entry nor icon for a cli app', async () => {
            const paths = planStage(
                settings({ kind: 'cli', iconFiles: ['/project/data/icon.svg'] }),
                inputs({ desktopEntry: undefined }),
            ).map((file) => file.path);
            expect(paths).toStrictEqual([
                'bin/hello',
                'lib/hello/gjs.js',
                'share/metainfo/org.example.Hello.metainfo.xml',
            ]);
        });

        await it('renames icons after the app id, into their size directory', async () => {
            const paths = planStage(
                settings({
                    iconFiles: ['/project/data/icons/hicolor/128x128/apps/whatever.png', '/project/data/logo.svg'],
                }),
                inputs(),
            ).map((file) => file.path);
            expect(paths).toContain('share/icons/hicolor/128x128/apps/org.example.Hello.png');
            expect(paths).toContain('share/icons/hicolor/scalable/apps/org.example.Hello.svg');
        });

        await it('stages the app icon PAIR a GNOME app ships, symbolic one included', async () => {
            // The two files a modern GNOME app installs, spelled exactly as its own
            // meson does (measured in Learn6502's `data/icons/meson.build`). Before
            // `isSymbolicIcon` they planned onto ONE destination and `ship` refused
            // to run — so this case is the consumer report, not a variation on the
            // one above it. Why `symbolic` is a directory rather than a size, and
            // why the suffix survives the rename: `isSymbolicIcon` in `plan.ts`.
            const paths = planStage(
                settings({
                    iconFiles: [
                        '/project/data/icons/hicolor/scalable/apps/org.example.Hello.svg',
                        '/project/data/icons/hicolor/symbolic/apps/org.example.Hello-symbolic.svg',
                    ],
                }),
                inputs(),
            ).map((file) => file.path);
            expect(paths).toContain('share/icons/hicolor/scalable/apps/org.example.Hello.svg');
            expect(paths).toContain('share/icons/hicolor/symbolic/apps/org.example.Hello-symbolic.svg');
        });

        await it('renames a symbolic icon after the app id and KEEPS the suffix', async () => {
            // The rename is the point — `Icon=` and the MetaInfo `<id>` name the app
            // id, not the author's basename — but for a symbolic icon the name GTK
            // looks up is `<id>-symbolic`. Source basename discarded, suffix kept.
            const paths = planStage(
                settings({ iconFiles: ['/project/data/icons/hicolor/symbolic/apps/whatever-symbolic.svg'] }),
                inputs(),
            ).map((file) => file.path);
            expect(paths).toContain('share/icons/hicolor/symbolic/apps/org.example.Hello-symbolic.svg');
        });

        await it('refuses two icons that would install as the same file', async () => {
            expect(() => planStage(settings({ iconFiles: ['/a/icon-64.png', '/b/other-64.png'] }), inputs())).toThrow(
                'both install as',
            );
        });

        await it('still refuses two SYMBOLIC icons that would install as the same file', async () => {
            // The collision check has to survive the new destination: two symbolic
            // SVGs now agree on `symbolic/apps/<id>-symbolic.svg` the same way two
            // 64px PNGs agree on `64x64/apps/<id>.png`. A context that silently
            // overwrote would be the defect this fix exists to remove, one directory
            // over.
            expect(() =>
                planStage(settings({ iconFiles: ['/a/one-symbolic.svg', '/b/two-symbolic.svg'] }), inputs()),
            ).toThrow('both install as');
        });

        await it('refuses a schema whose name does not start with the app id', async () => {
            expect(() =>
                planStage(settings({ schemaFiles: ['/project/data/settings.gschema.xml'] }), inputs()),
            ).toThrow('must be named');
        });

        await it('stages bundled typelibs beside the bundle, in gi/', async () => {
            // gjsify's own GI libraries arrive as npm prebuilds, so an app using one must CARRY it:
            // there is no `gir1.2-…` to depend on. A typelib without its shared library installs
            // and then dies at the first import, so both are staged from the same directory.
            const files = planStage(
                { ...settings(), typelibFiles: ['/p/Gwebgl-0.1.typelib', '/p/libgwebgl.so'] },
                inputs(),
            );
            const staged = files.map((file) => file.path);
            expect(staged.includes('lib/hello/gi/Gwebgl-0.1.typelib')).toBe(true);
            expect(staged.includes('lib/hello/gi/libgwebgl.so')).toBe(true);
        });

        await it('stages catalogues into share/locale, layout preserved', async () => {
            // The LAYOUT is the point: `bindtextdomain` looks in
            // `<dir>/<lang>/LC_MESSAGES/<domain>.mo` and nowhere else, so a catalogue staged by
            // basename alone would install and never be found.
            const files = planStage(
                settings({
                    localeFiles: [
                        { rel: 'de/LC_MESSAGES/hello.mo', abs: '/p/dist/locale/de/LC_MESSAGES/hello.mo' },
                        { rel: 'fr/LC_MESSAGES/hello.mo', abs: '/p/dist/locale/fr/LC_MESSAGES/hello.mo' },
                    ],
                }),
                inputs(),
            );
            const staged = files.map((file) => file.path);
            expect(staged.includes('share/locale/de/LC_MESSAGES/hello.mo')).toBe(true);
            expect(staged.includes('share/locale/fr/LC_MESSAGES/hello.mo')).toBe(true);
            expect(files.find((f) => f.path === 'share/locale/de/LC_MESSAGES/hello.mo')?.mode).toBe(0o644);
        });

        await it('stages faces under the app id, basenames untouched', async () => {
            // The app id is what keeps a face called `Regular.ttf` from being one of two files
            // claiming a path on a `/usr` prefix, with install order deciding the winner — the same
            // argument that already puts it on the schema and the mime document (ADR 0038). Unlike
            // those two the basename is the foundry's and is left alone.
            const staged = planStage(
                settings({ fontFiles: ['/p/data/fonts/Brand-Regular.ttf', '/p/data/fonts/mono/Brand-Mono.otf'] }),
                inputs(),
            ).map((file) => file.path);
            expect(staged.includes('share/fonts/org.example.Hello/Brand-Regular.ttf')).toBe(true);
            expect(staged.includes('share/fonts/org.example.Hello/Brand-Mono.otf')).toBe(true);
        });

        await it('refuses two faces that would install as the same file', async () => {
            // `discoverFonts` walks subdirectories, so two families can legitimately arrive
            // carrying the same basename — and flattening them means one silently does not ship.
            // The symptom of a missing face is a SUBSTITUTED typeface at exit 0, never an error,
            // which is why this is a refusal and not a last-one-wins.
            expect(() =>
                planStage(
                    settings({ fontFiles: ['/p/data/fonts/sans/Regular.ttf', '/p/data/fonts/mono/Regular.ttf'] }),
                    inputs(),
                ),
            ).toThrow('both install as');
        });

        await it('refuses an extra file that escapes the prefix', async () => {
            expect(() => planStage(settings({ extraFiles: { '../etc/passwd': '/project/evil' } }), inputs())).toThrow(
                'escapes the install prefix',
            );
        });

        await it('stages an executable extra file 0755 and the rest 0644', async () => {
            const files = planStage(
                settings({
                    extraFiles: { 'lib/hello/h/tool': '/p/tool', 'lib/hello/h/data': '/p/data' },
                    extraExecutables: ['lib/hello/h/tool'],
                }),
                inputs(),
            );
            expect(files.find((file) => file.path === 'lib/hello/h/tool')?.mode).toBe(0o755);
            expect(files.find((file) => file.path === 'lib/hello/h/data')?.mode).toBe(0o644);
        });

        await it('lets an extra file override a staged default', async () => {
            const files = planStage(settings({ extraFiles: { 'lib/hello/gjs.js': '/project/other.js' } }), inputs());
            const bundle = files.find((file) => file.path === 'lib/hello/gjs.js');
            expect(bundle?.source).toStrictEqual({ kind: 'file', path: '/project/other.js' });
        });
    });

    await describe('renderLauncher', async () => {
        // `LAYOUTS.linux`, because these two cases are about the INTERPRETER, which
        // `settings.app` decides on every layout — the three FORMS have their own
        // suite in `launcher.spec.ts`.
        await it('execs the interpreter this target resolved to, and only that one', async () => {
            // `gjs` needs `-m` for an ES module; `node` decides from the
            // extension and REJECTS the flag, so this is not a name swap.
            expect(renderLauncher(settings(), 'app.gjs.js', LAYOUTS.linux)).toContain(
                'exec gjs -m "$prefix"/lib/hello/app.gjs.js',
            );
            expect(renderLauncher(settings({ app: 'node' }), 'app.node.mjs', LAYOUTS.linux)).toContain(
                'exec node "$prefix"/lib/hello/app.node.mjs',
            );
            // `not.toContain('gjs')` would be the wrong assertion and was: the
            // generated header line reads "Generated by `gjsify ship`". The claim
            // is about the exec line, so that is what the check names.
            expect(renderLauncher(settings({ app: 'node' }), 'app.node.mjs', LAYOUTS.linux)).not.toContain('exec gjs');
        });

        await it('keeps the prefix derived and the user args last, on both branches', async () => {
            // A baked path would force one payload per format (ADR 0024 § 3);
            // dropping `"$@"` would silently swallow every argument the user typed.
            for (const app of ['gjs', 'node'] as const) {
                const launcher = renderLauncher(settings({ app }), 'a.mjs', LAYOUTS.linux);
                expect(launcher).toContain('prefix=$(dirname "$(dirname "$self")")');
                expect(launcher.trimEnd().endsWith('"$@"')).toBe(true);
            }
        });
    });

    await describe('planOverlay', async () => {
        await it('adds the files of gjsify.ship.formats.<id> to that format only', async () => {
            const dir = mkdtempSync(join(tmpdir(), 'gjsify-overlay-'));
            try {
                for (const name of ['Gda-6.0.typelib', 'libgda-6.0.so.6.0.0', 'p.so'])
                    writeFileSync(join(dir, name), name);
                const withFormat = {
                    ...settings(),
                    formatFiles: {
                        deb: {
                            typelibFiles: [join(dir, 'Gda-6.0.typelib'), join(dir, 'libgda-6.0.so.6.0.0')],
                            extraFiles: { 'lib/hello/gda/lib/providers/p.so': join(dir, 'p.so') },
                        },
                    },
                };
                const debFiles = await planOverlay(withFormat, FORMATS.deb, inputs({ licenseText: 'MIT\n' }));
                const deb = debFiles.map((f) => f.path);
                expect(deb.includes('lib/hello/gi/Gda-6.0.typelib')).toBe(true);
                expect(deb.includes('lib/hello/gi/libgda-6.0.so.6.0.0')).toBe(true);
                expect(deb.includes('lib/hello/gda/lib/providers/p.so')).toBe(true);
                // Rendered bytes, the only thing a stage manifest may carry.
                expect(debFiles.every((f) => f.source.kind !== 'file')).toBe(true);
                const rpmFiles = await planOverlay(withFormat, FORMATS.rpm, inputs({ licenseText: 'MIT\n' }));
                expect(rpmFiles.some((f) => /gda/i.test(f.path))).toBe(false);
            } finally {
                rmSync(dir, { recursive: true, force: true });
            }
        });

        await it('does the same for the appimage, whose files reach the AppDir through the overlay', async () => {
            // THE THIRD KEY `gjsify.ship.formats` takes, and it needed no staging mechanism of its
            // own: this plan is prefix-relative like every other format's, and the appimage branch
            // maps it through `appDirPayload`, which puts the whole prefix under `usr/` (its own
            // suite asserts that half). What used to block it was the key check in `discover.ts`
            // and this function's cast, not the path.
            const dir = mkdtempSync(join(tmpdir(), 'gjsify-overlay-appimage-'));
            try {
                for (const name of ['Gda-6.0.typelib', 'p.so']) writeFileSync(join(dir, name), name);
                const withFormat = {
                    ...settings(),
                    formatFiles: {
                        appimage: {
                            typelibFiles: [join(dir, 'Gda-6.0.typelib')],
                            extraFiles: { 'lib/hello/gda/lib/providers/p.so': join(dir, 'p.so') },
                        },
                    },
                };
                const files = (await planOverlay(withFormat, FORMATS.appimage, inputs({ licenseText: 'MIT\n' }))).map(
                    (f) => f.path,
                );
                // `lib/<binaryName>/gi/` — where the shared launcher's guarded block looks, and
                // under the AppDir that is `usr/lib/hello/gi/`, which is what the launcher computes
                // from its own resolved path.
                expect(files.includes('lib/hello/gi/Gda-6.0.typelib')).toBe(true);
                expect(files.includes('lib/hello/gda/lib/providers/p.so')).toBe(true);
                // Still that format ALONE: the `.deb` has no entry and carries nothing of it.
                const debFiles = await planOverlay(withFormat, FORMATS.deb, inputs({ licenseText: 'MIT\n' }));
                expect(debFiles.some((f) => /gda/i.test(f.path))).toBe(false);
            } finally {
                rmSync(dir, { recursive: true, force: true });
            }
        });

        await it('refuses a format file that escapes the prefix', async () => {
            const bad = { ...settings(), formatFiles: { deb: { typelibFiles: [], extraFiles: { '../x': '/p/x' } } } };
            expect(await rejection(planOverlay(bad, FORMATS.deb, inputs({ licenseText: 'MIT\n' })))).toContain(
                'escapes the install prefix',
            );
        });

        await it('writes Debian machine-readable copyright, with blank lines escaped', async () => {
            const overlay = await planOverlay(settings(), FORMATS.deb, inputs({ licenseText: 'MIT\n\nPermission…\n' }));
            expect(overlay[0]?.path).toBe('share/doc/hello/copyright');
            const text = overlay[0]?.source.kind === 'text' ? overlay[0].source.text : '';
            expect(text).toContain('Format: https://www.debian.org/doc/packaging-manuals/copyright-format/1.0/');
            // A truly blank line would end the field and truncate the licence.
            expect(text).toContain('\n .\n');
        });

        await it('copies the licence verbatim for rpm', async () => {
            const overlay = await planOverlay(settings(), FORMATS.rpm, inputs({ licenseText: 'MIT\n\nPermission…\n' }));
            expect(overlay.length).toBe(1);
            expect(overlay[0]?.path).toBe('share/licenses/hello/LICENSE');
            expect(overlay[0]?.source.kind === 'text' ? overlay[0].source.text : '').toBe('MIT\n\nPermission…\n');
        });

        // Debian Policy § 4.4, the last error-severity lintian tag the hand-written
        // writer had left: `E: no-changelog usr/share/doc/gjsify/changelog.Debian.gz
        // (non-native package)`. GZIPPED HERE and not at pack time, because
        // `--from-stage` rehydrates these bytes out of the sidecar and packs them.
        await it('gzips a Debian changelog beside the copyright', async () => {
            const overlay = await planOverlay(settings(), FORMATS.deb, inputs({ licenseText: 'MIT\n' }));
            expect(overlay.length).toBe(2);
            expect(overlay[1]?.path).toBe('share/doc/hello/changelog.Debian.gz');
            const data = overlay[1]?.source.kind === 'bytes' ? overlay[1].source.data : new Uint8Array();
            // The gzip magic, and a zeroed header stamp — two hosts packing one stage
            // have to produce the same bytes (utils/ship/gzip.ts).
            expect([data[0], data[1]]).toStrictEqual([0x1f, 0x8b]);
            expect([data[4], data[5], data[6], data[7]]).toStrictEqual([0, 0, 0, 0]);
            // XFL = 2, the byte Policy § 4.4's `gzip -9` is READ from: lintian raises
            // `changelog-not-compressed-with-max-compression` off this one alone, and
            // `file` prints it as "max compression". It is set by the compressor and
            // NOT stamped here — `utils/ship/gzip.ts` has the measurement behind that.
            expect(data[8]).toBe(2);
            expect(new TextDecoder().decode(await gunzip(data))).toBe(
                'hello (1.0.0-1) unstable; urgency=medium\n' +
                    '\n' +
                    '  * Release 1.0.0. See https://example.org for the upstream changes.\n' +
                    '\n' +
                    ' -- Dev <dev@example.org>  Sat, 05 Sep 2026 12:34:56 +0000\n',
            );
        });

        await it('leaves rpm without one, because rpm requires none', async () => {
            const overlay = await planOverlay(settings(), FORMATS.rpm, inputs({ licenseText: 'MIT\n' }));
            expect(overlay.map((file) => file.path)).toStrictEqual(['share/licenses/hello/LICENSE']);
        });

        // This case USED to assert `.length === 0`, and that empty overlay is
        // precisely what shipped gjsify's own 0.42.0 `.deb` with no
        // `/usr/share/doc/gjsify/copyright`. The package installed; only a real
        // `lintian` on a bare-ubuntu leg ever said otherwise.
        await it('refuses a project with no licence file, naming the file that would be missing', async () => {
            expect(await rejection(planOverlay(settings(), FORMATS.deb, inputs()))).toContain(
                'share/doc/hello/copyright',
            );
            expect(await rejection(planOverlay(settings(), FORMATS.rpm, inputs()))).toContain(
                'share/licenses/hello/LICENSE',
            );
        });
    });

    await describe('assertOverlayIsLicensed', async () => {
        // The `--from-stage` half. `planOverlay` never runs there, so without this
        // a manifest carrying `"overlay": {"deb": []}` packs an unlicensed .deb at
        // exit 0 — the shape `readStageManifest` accepts as structurally valid.
        await it('refuses an empty overlay and points the fix at the assembling host', async () => {
            expect(() => assertOverlayIsLicensed('deb', 'hello', [])).toThrow(/assembling host/);
        });

        await it('passes an overlay that carries a licence', async () => {
            const overlay = await planOverlay(settings(), FORMATS.deb, inputs({ licenseText: 'MIT\n' }));
            assertOverlayIsLicensed('deb', 'hello', overlay);
        });
    });

    await describe('iconThemeDir', async () => {
        await it('reads the size from the path, the filename, or the extension', async () => {
            expect(iconThemeDir('/a/hicolor/256x256/apps/x.png')).toBe('256x256');
            expect(iconThemeDir('/a/icon-48.png')).toBe('48x48');
            expect(iconThemeDir('/a/icon.svg')).toBe('scalable');
        });

        await it('refuses an icon whose size it cannot tell', async () => {
            expect(() => iconThemeDir('/a/icon.png')).toThrow('cannot tell what size');
        });

        await it('answers `symbolic` for the context directory, which is not a size', async () => {
            // The scalable row is asserted beside it on purpose: `symbolic` being a
            // separate answer is only meaningful if the ordinary SVG still gets the
            // old one. Both sides in one case, so a rule that swallowed every SVG
            // into `symbolic/` could not pass here either.
            expect(iconThemeDir('/a/hicolor/symbolic/apps/x-symbolic.svg')).toBe('symbolic');
            expect(iconThemeDir('/a/hicolor/scalable/apps/x.svg')).toBe('scalable');
        });

        await it('takes either signal — the directory the author used, or the name', async () => {
            // One case per signal, each with the OTHER absent: a file in `symbolic/`
            // that is not named `-symbolic`, and one named `-symbolic` sitting
            // nowhere in particular. Testing a path that carries both would pass for
            // an implementation reading only one of them.
            expect(iconThemeDir('/a/hicolor/symbolic/apps/plain.svg')).toBe('symbolic');
            expect(iconThemeDir('/a/anywhere/app-symbolic.svg')).toBe('symbolic');
        });

        await it('leaves a PNG out of the symbolic context, which is Type=Scalable', async () => {
            // The boundary `isSymbolicIcon` draws at the extension, from both sides:
            // a `-symbolic` PNG in a sized directory still answers the size, and one
            // with no size to read is still refused rather than quietly becoming a
            // scalable icon that does not scale.
            expect(iconThemeDir('/a/icons/16x16/status/x-symbolic.png')).toBe('16x16');
            expect(() => iconThemeDir('/a/x-symbolic.png')).toThrow('cannot tell what size');
        });
    });
};
