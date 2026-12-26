// E2E test for the macOS `<App>.app` and its zip — ADR 0024 stage 4, issue #1354 M2a.
//
// WHAT M1 LEFT AND THIS CLOSES. `gjsify ship darwin --stage` already wrote
// `<App>.app/Contents/{MacOS,Resources,native}` — and no `Contents/Info.plist`,
// so the tree was a directory whose name ends in `.app`. LaunchServices reads that
// file to learn which binary under `Contents/MacOS` to exec; without it the Finder
// shows a folder. Every assertion in this file exists because that hole was
// invisible to M1's suite: `tests/e2e/ship-layout` compares the three layouts
// against each other, and a file that no layout produces is a file no comparison
// between them can miss.
//
// THE ORACLES ARE NOT OURS, and both were chosen against a plausible alternative
// that measures nothing:
//
//   * `Contents/Info.plist` → CPython's `plistlib`, via
//     `.github/ship-oracle/verify-app-plist.py`. NOT `plistutil`, which accepts a
//     `<dict>` whose `<key>` has no value and prints `<dict/>` at exit 0; NOT
//     `xmllint --valid`, which exits 4 on a CORRECT plist because the DTD is a
//     remote URL. `plutil` is macOS-only. Measured on Fedora 44, all four.
//   * the zip → `zipinfo -l`, via `.github/ship-oracle/verify-app-zip.sh`. NOT
//     `unzip -Z1`, which prints names only and is therefore blind to the single
//     failure this format has: a launcher that extracts 0644 and will not run.
//
// AND EVERY ORACLE IS WATCHED RED HERE. Each `verify-*` run below has a sibling
// that mutates a COPY of the artifact and asserts the script exits 1 — a plist
// with one wrong character, a plist truncated mid-`<dict>`, a bundle with no
// plist at all (which is exactly what M1 staged), an archive whose launcher was
// planned 0644, and an archive that carries 0755 under a DOS version-made-by, so
// the mode is in the file and no reader will ever read it AS a mode. Without
// those, a `verify-*` script that returned 0 unconditionally would leave this
// whole file green.
//
// WHY THE FIXTURE IS `--app node`. The two macOS rows are `interpreters: ['node']`
// and that is a measured limit, not caution: there is no relocatable GJS to put
// inside a bundle a stranger downloads (ADR 0024 § 4, stage 7). So
// `assertFormatCanRunInterpreter` refuses the `--app gjs` project every other ship
// suite uses, and this one declares its own interpreter. The scaffold itself is
// shared — a second definition of "a shippable project" is two definitions that
// drift, and the drifted one keeps passing.
//
// WHAT THIS SUITE DOES NOT CLAIM. Nothing here runs the bundle. M2a assembles the
// SHAPE of a macOS application on Linux and stops; staging an interpreter and a
// GTK closure into it — and therefore "unzip it on macos-latest and open a
// window" — is M2b, whose work is the runtime, not the leg.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    realpathSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { runCli, runCliSync } from '../mock-registry.mjs';
import {
    APP_ID,
    CLI_ENTRY,
    listFiles,
    listPayload,
    MONOREPO_ROOT,
    NODE_BUNDLE,
    oracle,
    oracleExpectingFailure,
    probe,
    scaffold,
    sha256,
    shipExpectingFailure,
    STAGE_MANIFEST_FILE,
} from '../ship/fixture.mjs';

// Hermetic: never download a GTK closure for a target this suite does not install one for.
process.env.GJSIFY_GTK_RUNTIME_FETCH = '0';
// These suites pack containers around a small fixture on purpose; see assertRuntimeComplete.
process.env.GJSIFY_SHIP_ALLOW_MISSING_RUNTIME = '1';

/** The display name the shared scaffold declares — and therefore the bundle's own directory. */
const APP_NAME = 'Ship Demo';
const BINARY = 'ship-demo';
/**
 * The arch the two artifacts are labelled for.
 *
 * Passed explicitly rather than defaulted to the host, because the label is in
 * the zip's FILENAME: letting it follow `process.arch` would make every assertion
 * about that name true only on an x64 runner.
 */
const ARCH = 'arm64';
const ZIP_NAME = `${BINARY}-1.2.3-1.macos.${ARCH}.zip`;

/** The ZIP writer itself, for the two red runs no CLI invocation can produce. */
const { buildZip } = await import(
    pathToFileURL(join(MONOREPO_ROOT, 'packages', 'infra', 'cli', 'lib', 'utils', 'ship', 'zip.js')).href
);

/**
 * `defaultFormatIds`, for the assertion that a bare `gjsify ship` follows THIS
 * host rather than a hardcoded one. This suite runs on whatever
 * `macos-suites.yml` and a developer's own Mac give it — `process.platform` is
 * `darwin` on both — and on `ubuntu-latest` it is `linux`; a test that assumed
 * one of the two would be asserting a host it never ran on.
 */
const { defaultFormatIds } = await import(
    pathToFileURL(join(MONOREPO_ROOT, 'packages', 'infra', 'cli', 'lib', 'utils', 'ship', 'formats.js')).href
);

/** The `--app node` project both phases of this suite pack. */
function scaffoldNodeApp(dir, mutate) {
    return scaffold(dir, (pkg, at) => {
        pkg.gjsify.app = 'node';
        pkg.gjsify.main = 'dist/app.node.mjs';
        pkg.main = 'dist/app.node.mjs';
        writeFileSync(join(at, 'dist', 'app.node.mjs'), NODE_BUNDLE);
        if (mutate) mutate(pkg, at);
    });
}

describe('CLI ship macOS bundle E2E', { timeout: 10 * 60 * 1000 }, () => {
    let tmpDir;
    let projectDir;
    /** `<name>.app` as `gjsify ship` wrote it, and the zip beside it. */
    let bundle;
    let zip;
    let stageDir;

    before(() => {
        if (!existsSync(CLI_ENTRY)) throw new Error(`CLI entry not built: ${CLI_ENTRY}`);
        // A REQUIRED reader on Linux, and the reason is the one `fixture.mjs`'s
        // `probe()` states: every plist assertion below sits behind `python3`, so
        // a silent skip would leave this suite green having parsed nothing. Both
        // are baked into `.docker/ci-fedora.Dockerfile`.
        for (const tool of ['python3', 'zipinfo']) {
            if (!probe(tool) && process.platform === 'linux') {
                throw new Error(`${tool} is not on PATH, and it is how this suite reads the artifact back`);
            }
        }
        tmpDir = mkdtempSync(join(tmpdir(), 'gjsify-e2e-ship-macos-'));
        projectDir = scaffoldNodeApp(join(tmpDir, 'app'));
        runCliSync(CLI_ENTRY, ['ship', 'darwin', '--skip-build', '--arch', ARCH], { cwd: projectDir });
        stageDir = join(projectDir, 'ship', 'stage');
        bundle = join(projectDir, 'ship', 'out', `${APP_NAME}.app`);
        zip = join(projectDir, 'ship', 'out', ZIP_NAME);
    });

    after(() => {
        if (!process.env.GJSIFY_E2E_KEEP_TEMP) rmSync(tmpDir, { recursive: true, force: true });
    });

    // ── the staged bundle ─────────────────────────────────────────────────

    it('stages the two files that make the directory a bundle', () => {
        const staged = listPayload(stageDir);
        assert.ok(staged.includes(`${APP_NAME}.app/Contents/Info.plist`), 'no Info.plist — this is what M1 staged');
        assert.ok(staged.includes(`${APP_NAME}.app/Contents/PkgInfo`));
        // At the BUNDLE root's `Contents/`, which is the seam `place()`
        // structurally cannot provide: every prefix-relative plan entry maps into
        // one of the four `LayoutDirs`, and `Contents/` is none of them.
        assert.ok(!staged.some((rel) => rel.endsWith('/Contents/Contents/Info.plist')));
    });

    it('compiles gschemas.compiled into the stage, because there is no install step', () => {
        // The defect this closes is not cosmetic and `payload.ts` classified it as
        // `aborts` before anything fixed it: every launcher exports
        // `XDG_DATA_DIRS` at the staged `share/`, and `g_settings_new()` ABORTS on
        // a schema directory holding a `.gschema.xml` with no compiled cache. On
        // Linux the `.deb`/`.rpm` postinst runs `glib-compile-schemas` at install;
        // a `.app` has no postinst and nothing else was going to run it.
        const cache = join(stageDir, `${APP_NAME}.app`, 'Contents', 'Resources', 'share', 'glib-2.0', 'schemas');
        assert.ok(
            existsSync(join(cache, 'gschemas.compiled')),
            'the staged bundle would abort at its first Gio.Settings.new()',
        );
        // GVDB, read as bytes rather than as a filename: a zero-length or
        // truncated file would satisfy `existsSync` and abort just the same.
        const head = readFileSync(join(cache, 'gschemas.compiled')).subarray(0, 8).toString('latin1');
        assert.equal(head, 'GVariant', 'the compiled cache does not start with the GVDB signature');
    });

    it('the Linux layout still gets NO compiled cache, because its install step writes one', () => {
        // The other half of the same decision, and the one that would rot
        // silently: on Linux the postinst compiles the SYSTEM schema directory,
        // where this app's schemas merge with every other package's. A prebuilt
        // cache shipped there is a file the install step overwrites — and if it
        // were not overwritten it would be WRONG, because it would describe one
        // package's schemas as the whole directory's.
        runCliSync(CLI_ENTRY, ['ship', 'linux', '--skip-build', '--stage', '--out', 'ship-linux'], { cwd: projectDir });
        const staged = listPayload(join(projectDir, 'ship-linux', 'stage'));
        assert.ok(staged.includes(`share/glib-2.0/schemas/${APP_ID}.gschema.xml`));
        assert.ok(!staged.some((rel) => rel.endsWith('gschemas.compiled')));
    });

    it('says the schema directory is INERT now, where it used to say ABORTS', async () => {
        // M1's suite asserts the opposite string, and this is the assertion that
        // keeps the warning honest rather than merely quieter: the classifier's
        // `aborts` branch is still REACHABLE (a stage whose cache was deleted
        // classifies as `aborts` again), so what changed is the tree, not the
        // rule.
        const { status, stderr } = await runCli(
            CLI_ENTRY,
            ['ship', 'darwin', '--skip-build', '--stage', '--arch', ARCH, '--out', 'ship-notice'],
            { cwd: projectDir },
        );
        assert.equal(status, 0);
        assert.match(stderr, /whose Linux correctness comes from a package install step/);
        assert.doesNotMatch(stderr, /ABORTS:/);
        assert.match(stderr, /`gschemas\.compiled` is staged beside it/);
    });

    // ── the `.app` artifact, read back by CPython plistlib ────────────────

    it('packs a bundle and not a directory containing one', () => {
        // MEASURED AS A DEFECT, at exit 0, with the zip beside it correct the
        // whole time. `writePayload` was handed the staged paths verbatim, and
        // every one of them already begins with `<App>.app/` — so the artifact
        // came out as `out/Ship Demo.app/Ship Demo.app/Contents/…`: a plain folder
        // holding a real bundle one level down, which the Finder does not treat as
        // an application and which no tree walk looking for `Contents/` notices.
        assert.ok(existsSync(join(bundle, 'Contents', 'Info.plist')));
        assert.ok(!existsSync(join(bundle, `${APP_NAME}.app`)), 'the .app is nested inside itself');
    });

    it('reads Info.plist and PkgInfo back with CPython plistlib', () => {
        const out = oracle('verify-app-plist.py', [bundle, join(stageDir, STAGE_MANIFEST_FILE)]);
        // The count is the oracle's, printed from what it parsed — not a number
        // this file also knows. Twelve keys, each cited to a file in `refs/node`
        // in `utils/ship/plist.ts`.
        assert.match(out, /plistlib parsed 13 key\(s\), all agreeing with the stage manifest/);
        assert.match(out, /APPL\?\?\?\? \(8 bytes, no terminator\)/);
    });

    it('carries the icon in both halves: the .icns and the key that names it', () => {
        // THE FINDER DEFECT, closed and judged. Measured on the released 0.8.0
        // bundle of one app (macOS 15.7): no `CFBundleIconFile`, no `.icns`, the
        // generic icon. The fixture declares one scalable SVG; the `.icns` is
        // rendered from it at stage time (`utils/ship/icons.ts`, `icns.ts`) and
        // the oracle walks its element table with CPython, inflating every PNG.
        // That is ONE independent family on Linux — `icns2png` parses three of
        // the ten element types and Pillow is not in the CI image — and the
        // reader with authority, `iconutil`, is a run on a Mac.
        const out = oracle('verify-app-plist.py', [bundle, join(stageDir, STAGE_MANIFEST_FILE)]);
        assert.match(out, new RegExp(`icon: ${BINARY}\\.icns with 10 PNG elements \\(16\\.\\.1024 px\\)`));
        const icns = join(bundle, 'Contents', 'Resources', `${BINARY}.icns`);
        assert.ok(existsSync(icns));
        assert.equal(readFileSync(icns).subarray(0, 4).toString('latin1'), 'icns');
    });

    for (const [what, mutate, expected] of [
        [
            'one wrong character in CFBundleIdentifier',
            (at) => {
                const info = join(at, 'Contents', 'Info.plist');
                writeFileSync(info, readFileSync(info, 'utf-8').replace(APP_ID, `${APP_ID}X`));
            },
        ],
        [
            'a plist truncated mid-<dict>',
            (at) => writeFileSync(join(at, 'Contents', 'Info.plist'), '<plist version="1.0">\n<dict>\n<key>A</key>\n'),
        ],
        ['no Info.plist at all, which is what M1 staged', (at) => rmSync(join(at, 'Contents', 'Info.plist'))],
        [
            // THE KEY WITHOUT THE FILE: the dangling reference the Finder answers
            // with the generic icon and no diagnostic.
            'an .icns the plist names but the bundle does not carry',
            (at) => rmSync(join(at, 'Contents', 'Resources', `${BINARY}.icns`)),
            /does not exist — a dangling reference/,
        ],
        [
            // THE FILE WITHOUT THE KEY: bytes nothing reads — the released-0.8.0
            // shape with the file added and the key forgotten.
            'a plist with no CFBundleIconFile',
            (at) => {
                const info = join(at, 'Contents', 'Info.plist');
                writeFileSync(
                    info,
                    readFileSync(info, 'utf-8').replace(
                        /\t<key>CFBundleIconFile<\/key>\n\t<string>[^<]*<\/string>\n/,
                        '',
                    ),
                );
            },
            /carries no CFBundleIconFile/,
        ],
        [
            // Both halves present and the container broken: one element's PNG
            // signature off by a byte. The plist and the file listing are fine;
            // only the inflate says otherwise.
            'an .icns whose 128 px element is not a PNG',
            (at) => {
                const file = join(at, 'Contents', 'Resources', `${BINARY}.icns`);
                const bytes = readFileSync(file);
                const element = bytes.indexOf(Buffer.from('ic07', 'latin1'), 8 + 8 + 8 * 10);
                assert.ok(element > 0, 'the .icns carries no ic07 element to corrupt');
                bytes[element + 8 + 1] = 0x51;
                writeFileSync(file, bytes);
            },
            /element ic07 does not start with the PNG signature/,
        ],
    ]) {
        it(`RED: the plist oracle refuses ${what}`, () => {
            // A COPY, so the green run above and the runs below keep their subject.
            const copy = join(tmpDir, `red-plist-${createHash('sha256').update(what).digest('hex').slice(0, 8)}.app`);
            cpSync(bundle, copy, { recursive: true });
            mutate(copy);
            const output = oracleExpectingFailure('verify-app-plist.py', [copy, join(stageDir, STAGE_MANIFEST_FILE)]);
            assert.match(output, /::error title=Ship \.app::/);
            if (expected !== undefined) assert.match(output, expected);
        });
    }

    // ── the zip, read back by zipinfo ─────────────────────────────────────

    it('reads the archive back with zipinfo, modes included', () => {
        const out = oracle('verify-app-zip.sh', [zip, bundle]);
        assert.match(out, /round-tripped byte for byte, 1 executable, modes read as POSIX/);
        // The one line `unzip -Z1` cannot produce, quoted here so a reader of this
        // suite can see WHY the oracle is `zipinfo`: the launcher's `x` bits are
        // the whole difference between an app and an archive of one.
        assert.match(out, new RegExp(`^-rwxr-xr-x .*${APP_NAME}\\.app/Contents/MacOS/${BINARY}$`, 'm'));
    });

    it('RED: the zip oracle refuses an archive whose launcher was planned 0644', () => {
        // The failure this format has, produced deliberately. `actions/upload-artifact`
        // has already proven the class inside this repository — it stores no POSIX
        // mode — so an archive built from a stage that lost its modes is not a
        // hypothetical.
        const bad = join(tmpDir, 'red-mode.zip');
        writeFileSync(bad, buildZip(bundleEntries().map(flatten0644), 1_700_000_000));
        const output = oracleExpectingFailure('verify-app-zip.sh', [bad, bundle]);
        assert.match(output, /is 644 in the archive and 755 in the \.app artifact/);
    });

    it('RED: the zip oracle refuses 0755 written under a DOS version-made-by', () => {
        // The subtler half, and the reason `VERSION_MADE_BY` is `0x0314`. The mode
        // is IN the archive here — the external attributes are byte-identical to
        // the green run's — but `unzip` reads that field as POSIX bits only when
        // the high byte says Unix. Under the DOS value every file extracts at the
        // umask default, and a reader that only compared permission strings would
        // pass: `zipinfo` renders DOS attribute bits in the same column.
        const bad = join(tmpDir, 'red-dos.zip');
        writeFileSync(bad, dosMadeBy(buildZip(bundleEntries(), 1_700_000_000)));
        const output = oracleExpectingFailure('verify-app-zip.sh', [bad, bundle]);
        assert.match(output, /reports host system `fat`, not `unx`/);
    });

    it('the archive expands to <App>.app/, never to a bare Contents/', () => {
        // A zip whose entries start at `Contents/` unpacks into whatever directory
        // the user happened to be in, scattering `MacOS/` and `Resources/` across
        // it — and it is the natural mistake, because the `.app` packer needs the
        // opposite rebase.
        const names = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf-8' }).trim().split('\n');
        assert.ok(names.length > 0);
        for (const name of names) assert.ok(name.startsWith(`${APP_NAME}.app/`), `${name} escapes the bundle`);
    });

    // ── a stage without its runtime never becomes an artifact ─────────────

    it('RED: refuses to pack without the GTK closure, directly and from a stage (curlew#597)', () => {
        // This suite waives the refusal for its small fixture; here it is NOT waived.
        const strict = { ...process.env };
        delete strict.GJSIFY_SHIP_ALLOW_MISSING_RUNTIME;
        const dir = scaffoldNodeApp(join(tmpDir, 'no-runtime'));

        const direct = shipExpectingFailure(['ship', 'darwin', '--skip-build', '--arch', ARCH], dir, strict);
        assert.match(direct, /refusing to pack/);
        assert.match(direct, /no GTK closure/);
        assert.match(direct, /GJSIFY_GTK_RUNTIME/);
        assert.ok(!existsSync(join(dir, 'ship', 'out', ZIP_NAME)), 'a zip without GTK was written');

        // Staging alone still warns and succeeds; the refusal is at the artifact.
        runCliSync(CLI_ENTRY, ['ship', 'darwin', '--skip-build', '--arch', ARCH, '--stage', '--out', 'strict-stage'], {
            cwd: dir,
            env: strict,
        });
        const fromStage = shipExpectingFailure(
            ['ship', '--from-stage', join(dir, 'strict-stage', 'stage'), '--expect-target', `darwin-${ARCH}`],
            dir,
            strict,
        );
        assert.match(fromStage, /refusing to pack/);
        assert.match(fromStage, /no GTK closure/);
    });

    // ── determinism ───────────────────────────────────────────────────────

    it('packs the same stage to the same bytes twice', () => {
        // `mtime` comes from the stage manifest and never from `Date.now()` — the
        // rule `buildTimestamp` and `gzipDeterministic` already follow, restated
        // for a writer that has its own clock field. Two packs of one stage
        // disagreeing is how a "reproducible" claim dies quietly.
        const first = sha256(zip);
        runCliSync(CLI_ENTRY, ['ship', '--from-stage', stageDir, '--out', 'again'], { cwd: projectDir });
        assert.equal(sha256(join(projectDir, 'again', 'out', ZIP_NAME)), first);
    });

    it('packs from a stage with no project in reach, and the bundle still parses', () => {
        // The two-phase split (ADR 0024 § A2) applied to the new rows: the stage
        // plus its sidecar is the whole closure. `--expect-target` is passed
        // because a darwin stage packed on a Linux host is the supported path and
        // the flag is what makes the leg say which one it is.
        const away = join(tmpDir, 'elsewhere');
        cpSync(stageDir, join(away, 'stage'), { recursive: true });
        runCliSync(CLI_ENTRY, ['ship', '--from-stage', join(away, 'stage'), '--expect-target', `darwin-${ARCH}`], {
            cwd: away,
        });
        const packed = join(away, 'out', `${APP_NAME}.app`);
        oracle('verify-app-plist.py', [packed, join(away, 'stage', STAGE_MANIFEST_FILE)]);
        oracle('verify-app-zip.sh', [join(away, 'out', ZIP_NAME), packed]);
    });

    // ── what the two rows must NOT have changed ───────────────────────────

    it(`a bare \`gjsify ship\` still defaults to exactly this host's own two rows (${process.platform})`, () => {
        // The regression this row set is most able to cause. Every macOS and
        // Windows row is ALSO `finishOn: 'any'`, so on that criterion alone a
        // bare `gjsify ship` would emit every row that wraps a layout that
        // `hostLayout()` did not choose; `defaultFormatIds` filters on
        // `layoutOs` as a second criterion, which is what keeps this list at
        // two. A bare `gjsify ship` has no `<os>` positional, so
        // `commands/ship.ts` resolves the layout with `hostLayout()` —
        // `process.platform` — and NOT with the `linux` this file happened to
        // run on when it was written: on a real Mac (this suite's own
        // `macos-suites.yml` leg, or a developer running it directly) that is
        // `darwin`, and the two rows are `macos-app`/`macos-app-zip`, never
        // `deb`/`rpm`. `defaultFormatIds(process.platform)` is the same
        // function the command calls, so this asserts the CLI's own claim
        // rather than a second, hand-copied one that can drift from it.
        // `tests/e2e/ship-layout` asserts the same thing on a `--app gjs`
        // project, and this one adds the `--app node` half — the interpreter
        // filter added for the darwin rows runs on the linux list too.
        runCliSync(CLI_ENTRY, ['ship', '--skip-build', '--stage', '--out', 'ship-default'], { cwd: projectDir });
        const manifest = JSON.parse(
            readFileSync(join(projectDir, 'ship-default', 'stage', STAGE_MANIFEST_FILE), 'utf-8'),
        );
        assert.deepEqual(manifest.formats, defaultFormatIds(process.platform));
    });

    it('tells a stage with NO recorded formats what could pack it', () => {
        // A REACHED "UNREACHABLE" BRANCH. `assertPackable`'s last throw is
        // commented "UNREACHABLE FROM THE THREE LAYOUTS THAT EXIST … a layout
        // added without a `FORMATS` row", and this is the two-command route into
        // it: a `--app node` project whose `gjsify.ship.targets` name only Linux
        // formats stages darwin with `formats: []`, and the finishing host has
        // nothing but that empty list. MEASURED before the fix — three false
        // sentences in one message:
        //
        //     gjsify ship: no format wraps the darwin layout, so there is nothing
        //     to pack. This stage carries the darwin layout and nothing here can
        //     wrap it … Keep it for the milestone that packs it … Every layout
        //     this gjsify knows has one, so this is a layout added without a
        //     `FORMATS` row.
        //
        // Three rows wrap darwin, the milestone that packs them landed, and the
        // real cause — a configured target list for another layout — is nowhere in
        // it. `packages/infra/cli/package.json` carries exactly that key, so this
        // is reachable from inside this repository.
        const dir = scaffoldNodeApp(join(tmpDir, 'targets-elsewhere'), (pkg) => {
            pkg.gjsify.ship.targets = ['deb', 'rpm'];
        });
        runCliSync(CLI_ENTRY, ['ship', 'darwin', '--skip-build', '--arch', ARCH, '--stage'], { cwd: dir });
        const manifest = JSON.parse(readFileSync(join(dir, 'ship', 'stage', STAGE_MANIFEST_FILE), 'utf-8'));
        assert.deepEqual(manifest.formats, []);

        const refusal = shipExpectingFailure(['ship', '--from-stage', 'ship/stage'], dir);
        assert.doesNotMatch(refusal, /no format wraps the darwin layout/);
        assert.doesNotMatch(refusal, /layout added without a `FORMATS` row/);
        assert.match(refusal, /records no formats/);
        // The three that DO wrap it, named — which is the only thing this host can
        // say, since the reason the list is empty stayed on the assembling host.
        assert.match(refusal, /macos-app, macos-app-dmg, macos-app-zip/);
        assert.match(refusal, /--stage --target/);
    });

    it('names an EMPTY staged format list as empty, not as an blank gap', () => {
        // The same stage one flag over. `assertFormatsStaged` renders
        // `manifest.formats.join(', ')` straight into a sentence, so an empty list
        // printed as nothing: MEASURED before the fix, `gjsify ship --from-stage
        // ship/stage --target macos-app` began "this stage was assembled for , and
        // --target names macos-app". The advice on the end was right; the clause
        // that says WHY was a comma after a space.
        const dir = scaffoldNodeApp(join(tmpDir, 'targets-elsewhere-target'), (pkg) => {
            pkg.gjsify.ship.targets = ['deb', 'rpm'];
        });
        runCliSync(CLI_ENTRY, ['ship', 'darwin', '--skip-build', '--arch', ARCH, '--stage'], { cwd: dir });

        const refusal = shipExpectingFailure(['ship', '--from-stage', 'ship/stage', '--target', 'macos-app'], dir);
        assert.doesNotMatch(refusal, /assembled for , and/);
        assert.match(refusal, /assembled for no format at all/);
        assert.match(refusal, /gjsify ship --stage --target macos-app/);
    });

    it('refuses a `--app gjs` project by name, and still stages its layout', () => {
        // BOTH HALVES, because the first cut of these rows got the second one
        // exactly wrong: `assertFormatCanRunInterpreter` ran over the DERIVED
        // default set, so `gjsify ship darwin --stage` began exiting 1 for every
        // `--app gjs` project — which is every project this command has, and the
        // whole audience of the layout M1 added. A typed `--target` is a claim
        // about this run and is still refused; a derived default is not, and is
        // filtered with the reason printed.
        const gjsProject = scaffold(join(tmpDir, 'app-gjs'));
        const refusal = shipExpectingFailure(
            ['ship', 'darwin', '--skip-build', '--stage', '--target', 'macos-app'],
            gjsProject,
        );
        assert.match(refusal, /the macos-app runtime cannot run it — it provides node/);
        // The row's own sentence, not the Flatpak paragraph this refusal used to
        // carry hardcoded — which told the first `.app` author about
        // `org.freedesktop.Sdk.Extension.node2x`.
        assert.match(refusal, /no relocatable GJS/);
        assert.doesNotMatch(refusal, /org\.gnome\.Platform/);

        runCliSync(CLI_ENTRY, ['ship', 'darwin', '--skip-build', '--stage', '--out', 'staged'], { cwd: gjsProject });
        const staged = listFiles(join(gjsProject, 'staged', 'stage'));
        assert.ok(staged.includes(`${APP_NAME}.app/Contents/Info.plist`));
        const manifest = JSON.parse(readFileSync(join(gjsProject, 'staged', 'stage', STAGE_MANIFEST_FILE), 'utf-8'));
        assert.deepEqual(manifest.formats, [], 'a stage nothing can pack must record that, not a format it cannot use');
    });

    // ── helpers that build the two RED archives ───────────────────────────

    /** The packed bundle as `ZipEntry[]`, so a red run differs from the green one in ONE field. */
    function bundleEntries() {
        return listFiles(bundle).map((rel) => ({
            path: `${APP_NAME}.app/${rel}`,
            mode: statSync(join(bundle, rel)).mode & 0o7777,
            data: readFileSync(join(bundle, rel)),
        }));
    }

    /** What a stage that crossed an artifact upload looks like: the `x` bits gone. */
    function flatten0644(entry) {
        return entry.path.includes('/Contents/MacOS/') ? { ...entry, mode: 0o644 } : entry;
    }

    /**
     * Rewrite every central-directory header's `version made by` to the DOS value.
     *
     * A surgical byte edit rather than a second writer: the point is that
     * EVERYTHING ELSE is the green archive, so the run below can only be reacting
     * to this field.
     */
    function dosMadeBy(bytes) {
        const buf = Buffer.from(bytes);
        const signature = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
        let at = 0;
        let rewritten = 0;
        while ((at = buf.indexOf(signature, at)) !== -1) {
            buf.writeUInt16LE(0x0014, at + 4);
            at += 4;
            rewritten += 1;
        }
        // A search that matched nothing would produce a byte-identical archive and
        // a red run that never reds — the discriminator failing open.
        assert.ok(rewritten > 0, 'no central-directory header was found, so this red run would be the green one');
        return buf;
    }
});

// ── M2b: the runtime the bundle CARRIES ───────────────────────────────────────
//
// WHAT M2a COULD NOT CLAIM, in its own words: "Nothing here runs the bundle. M2a
// assembles the SHAPE of a macOS application on Linux and stops; staging an
// interpreter and a GTK closure into it — and therefore 'unzip it on macos-latest
// and open a window' — is M2b, whose work is the runtime, not the leg."
//
// THIS HALF IS THE LINUX HALF, AND IT IS NOT A CLAIM ABOUT macOS. Everything
// below reads the staged tree with `manifest-conformance/lib/binary.mjs`'s
// `readLibrary()`, which parses a Mach-O from any host and is what ADR 0024 § A4
// used to count 106 of 106 signed images and 0 unresolved non-system dependencies
// in the real closure. A green run here says the wiring is right — the layout, the
// modes, the launcher, the arch label. It does NOT say dyld resolves any of it:
// that is the same assertion on a different OS, and it lives in
// `.github/workflows/node-gi.yml`'s `macos-app-selfcontained` leg, which unzips
// this artifact on a runner with no Homebrew GTK and no Node on `PATH`.
//
// THE FIXTURE CLOSURE IS SYNTHETIC AND ITS DEPENDENCIES ARE REAL. Each staged
// image names its backers the way a relocated one does — `@loader_path/<leaf>`,
// `@loader_path/../../../<leaf>` from four levels down, `@rpath/<leaf>` against an
// `LC_RPATH` of `@loader_path/gtk/lib` — so "every dependency resolves inside the
// staged tree" is FALSE the moment the tree is flattened. That is what makes this
// a measurement of the staging rather than of a path string.

import { createRequire } from 'node:module';

import { machO, LC_CODE_SIGNATURE, LC_ID_DYLIB, LC_LOAD_DYLIB, LC_RPATH, SYSTEM_DYLIB } from '../macho.mjs';

/** The real package, whose `exports` map this suite holds the staging rule against. */
const NODE_GI_DIR = join(MONOREPO_ROOT, 'packages', 'node-gi', 'node-gi');

const BINARY_READER = join(MONOREPO_ROOT, 'packages', 'infra', 'manifest-conformance', 'lib', 'binary.mjs');
const { readLibrary } = await import(pathToFileURL(BINARY_READER).href);

/**
 * Where the staged runtime lives inside the bundle — node-gi's own sibling layout.
 *
 * `Contents/Resources/native`, NOT Apple's `Contents/Frameworks`: `codesign` scans
 * that directory for nested code and reads a version-named directory inside it as a
 * versioned nested bundle, so `girepository-1.0`, `gdk-pixbuf-2.0` and
 * `lib/gstreamer-1.0` — three of which this very closure carries — make the bundle
 * SEAL fail. Measured on darwin-arm64; `utils/ship/layout.ts` carries the
 * reproduction, and `tests/e2e/ship-signing`'s darwin half holds it.
 */
const NATIVE = `${APP_NAME}.app/Contents/Resources/native/node-gi/prebuilds/darwin-${ARCH}`;

/**
 * The closure, as a map of bundle-relative path → bytes.
 *
 * Every Mach-O here is `arm64`, which is what `ARCH` labels the stage, and every
 * one of its non-system dependencies is expressed relative to the image that
 * loads it. The deepest is the point: `libpixbufloader-svg.so` sits four levels
 * under `gtk/` and reaches `libglib-2.0.0.dylib` with `@loader_path/../../../` —
 * a reference that is correct in the tree and nonsense in a flattened copy.
 */
function closureFiles() {
    const dylib = (leaf, deps, extra = []) =>
        machO(
            [
                { cmd: LC_ID_DYLIB, str: `@loader_path/${leaf}` },
                ...deps.map((str) => ({ cmd: LC_LOAD_DYLIB, str })),
                SYSTEM_DYLIB,
                ...extra,
                // Ad-hoc signed at bundle-build time, because `install_name_tool`
                // invalidates the original and Apple silicon requires it — ADR 0024
                // § A4 read that off all 106 images of the real closure.
                { cmd: LC_CODE_SIGNATURE },
            ],
            { arch: ARCH },
        );
    return {
        'gtk/lib/libglib-2.0.0.dylib': dylib('libglib-2.0.0.dylib', []),
        'gtk/lib/libgtk-4.1.dylib': dylib('libgtk-4.1.dylib', ['@loader_path/libglib-2.0.0.dylib']),
        'gtk/lib/gdk-pixbuf-2.0/2.10.0/loaders/libpixbufloader-svg.so': dylib('libpixbufloader-svg.so', [
            '@loader_path/../../../libglib-2.0.0.dylib',
        ]),
        // Toplevel-relative, exactly as `scripts/pixbuf-loader-cache.mjs` writes it.
        'gtk/lib/gdk-pixbuf-2.0/2.10.0/loaders.cache': Buffer.from(
            '"@loader_path/../../../gdk-pixbuf-2.0/2.10.0/loaders/libpixbufloader-svg.so"\n"svg" 4 "gdk-pixbuf" "" ""\n',
        ),
        'gtk/girepository-1.0/Gtk-4.0.typelib': Buffer.from('GOBJ\nMETA'),
        // Extensionless, and a PROGRAM: GStreamer forks it out-of-process so a
        // plugin that crashes on load cannot take the app down with it.
        'gtk/libexec/gstreamer-1.0/gst-plugin-scanner': dylib('gst-plugin-scanner', []),
        'gtk/share/glib-2.0/schemas/gschemas.compiled': Buffer.from('GVariant fixture'),
        'gtk/manifest.json': Buffer.from(JSON.stringify({ platform: `darwin-${ARCH}`, windowing: true }, null, 2)),
        // `@rpath` against `@loader_path/gtk/lib` — the addon's real link shape, and
        // the reason the addon and the closure have to stay SIBLINGS.
        'node_gi.node': machO(
            [
                { cmd: LC_LOAD_DYLIB, str: '@rpath/libgtk-4.1.dylib' },
                SYSTEM_DYLIB,
                { cmd: LC_RPATH, str: '@loader_path/gtk/lib' },
                { cmd: LC_CODE_SIGNATURE },
            ],
            { arch: ARCH },
        ),
    };
}

/**
 * Plant the three packages a self-contained `.app` needs in a project's own
 * `node_modules`, and nothing else.
 *
 * BY NAME, through the consumer's tree — the contract `docs/publishing.md` states
 * and `website/src/content/docs/ship/index.mdx` now spells out for app authors:
 * `@gjsify/gtk-runtime-*` and `@gjsify/node-runtime-*` carry no
 * `optionalDependencies` edge anywhere, so whoever SHIPS declares them. A fixture
 * that reached into this monorepo's own packages would prove the resolution works
 * HERE and say nothing about a stranger's project.
 */
function installRuntimePackages(projectDir, { closure = true, interpreter = true, addon = true } = {}) {
    const modules = join(projectDir, 'node_modules', '@gjsify');
    const manifest = (dir, name, exports) => {
        mkdirSync(dir, { recursive: true });
        writeFileSync(
            join(dir, 'package.json'),
            JSON.stringify({
                name,
                version: '0.44.0',
                type: 'module',
                main: './index.js',
                ...(exports ? { exports } : {}),
            }),
        );
        writeFileSync(join(dir, 'index.js'), 'export default {};\n');
    };
    const write = (root, rel, data) => {
        const target = join(root, ...rel.split('/'));
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, data);
    };

    // The closure and the addon come out of ONE package here, which is node-gi's
    // own `prebuilds/<target>/` sibling layout and the shape `node-gi.yml`'s macOS
    // legs assemble by hand before every conformance run.
    const nodeGi = join(modules, 'node-gi');
    // The `exports` map matters: `@gjsify/node-gi/gi` is what a `--app node` bundle
    // `require`s, and it is the map — not a filename — that resolves it.
    manifest(nodeGi, '@gjsify/node-gi', { '.': './index.js', './gi': './gi.js', './globals': './globals.js' });
    writeFileSync(join(nodeGi, 'gi.js'), 'export const requireGi = () => ({});\n');
    writeFileSync(join(nodeGi, 'globals.js'), 'export default {};\n');
    const files = closureFiles();
    for (const [rel, data] of Object.entries(files)) {
        if (!closure && rel.startsWith('gtk/')) continue;
        if (!addon && rel === 'node_gi.node') continue;
        write(nodeGi, `prebuilds/darwin-${ARCH}/${rel}`, data);
    }

    if (interpreter) {
        const runtime = join(modules, `node-runtime-darwin-${ARCH}`);
        manifest(runtime, `@gjsify/node-runtime-darwin-${ARCH}`);
        write(runtime, 'bin/node', machO([SYSTEM_DYLIB, { cmd: LC_CODE_SIGNATURE }], { arch: ARCH }));
        write(runtime, 'bin/LICENSE', Buffer.from('Node.js is licensed for use as follows:\n'));
    }
    return projectDir;
}

/**
 * Resolve one recorded dependency against the STAGED tree.
 *
 * `@loader_path` is the directory of the image that records it and `@rpath` is
 * each `LC_RPATH` expanded the same way — which is dyld's own rule, and the whole
 * reason a relocated closure survives being moved. Absolute paths under
 * `/usr/lib` and `/System` are macOS's own and are reported as system rather than
 * resolved: `binary.mjs`'s `SYSTEM_DYLIB_ROOTS` draws exactly that line.
 */
function resolveDependency(dep, imageRel, searchPaths) {
    const dir = posixDirname(imageRel);
    if (dep.startsWith('/usr/lib/') || dep.startsWith('/System/')) return { kind: 'system' };
    const expand = (spec) => normalisePosix(spec.replace('@loader_path', dir));
    if (dep.startsWith('@loader_path/')) return { kind: 'file', path: expand(dep) };
    if (dep.startsWith('@rpath/')) {
        const leaf = dep.slice('@rpath/'.length);
        return { kind: 'candidates', paths: searchPaths.map((rpath) => `${expand(rpath)}/${leaf}`) };
    }
    return { kind: 'foreign', path: dep };
}

const posixDirname = (rel) => rel.split('/').slice(0, -1).join('/');

function normalisePosix(rel) {
    const out = [];
    for (const part of rel.split('/')) {
        if (part === '.' || part === '') continue;
        if (part === '..') out.pop();
        else out.push(part);
    }
    return out.join('/');
}

describe('CLI ship macOS self-contained runtime E2E', { timeout: 10 * 60 * 1000 }, () => {
    let tmpDir;
    let projectDir;
    let stageDir;
    let bundle;
    let shipOutput;

    before(() => {
        if (!existsSync(CLI_ENTRY)) throw new Error(`CLI entry not built: ${CLI_ENTRY}`);
        tmpDir = mkdtempSync(join(tmpdir(), 'gjsify-e2e-ship-runtime-'));
        projectDir = installRuntimePackages(scaffoldNodeApp(join(tmpDir, 'app')));
        // `runCliSync` returns stdout as a STRING (`encoding: 'utf8'`), so this is
        // the whole of what the command said on that channel — the `carries its
        // own …` lines this suite reads back are `console.log`.
        shipOutput = runCliSync(CLI_ENTRY, ['ship', 'darwin', '--skip-build', '--arch', ARCH], { cwd: projectDir });
        stageDir = join(projectDir, 'ship', 'stage');
        bundle = join(projectDir, 'ship', 'out', `${APP_NAME}.app`);
    });

    after(() => {
        if (!process.env.GJSIFY_E2E_KEEP_TEMP) rmSync(tmpDir, { recursive: true, force: true });
    });

    it("stages the closure in node-gi's sibling layout, at every original depth", () => {
        const staged = listPayload(stageDir);
        for (const rel of Object.keys(closureFiles())) {
            assert.ok(staged.includes(`${NATIVE}/${rel}`), `${rel} is not staged where node-gi looks for it`);
        }
        // The probe `resolveGtkRuntimeBundle()` runs before it will use a directory
        // at all: `<dir>/lib` AND `<dir>/girepository-1.0`. A staging that produced
        // neither would pass every other assertion in this file.
        assert.ok(staged.some((rel) => rel.startsWith(`${NATIVE}/gtk/lib/`)));
        assert.ok(staged.some((rel) => rel.startsWith(`${NATIVE}/gtk/girepository-1.0/`)));
        // SIBLINGS. The addon's `LC_RPATH` is `@loader_path/gtk/lib`, so anything
        // that separated these two would break the link with both files present.
        assert.ok(staged.includes(`${NATIVE}/node_gi.node`));
        // The depth that carries a reference: four levels, not a basename.
        assert.ok(
            staged.includes(`${NATIVE}/gtk/lib/gdk-pixbuf-2.0/2.10.0/loaders/libpixbufloader-svg.so`),
            'the loader was flattened, and `loaders.cache` now points three levels above it',
        );
    });

    it('stages the JavaScript the bundle `require`s, where Node looks for it', () => {
        // NOT an afterthought and not a convenience: `@gjsify/node-gi/*` is EXTERNAL
        // in every `--app node` bundle by design (`rolldown-plugin-gjsify`'s
        // `app/node.ts` — the reverse-bridge modules "must resolve at runtime
        // against the consumer's node_modules"), so a `gi://Gtk` import compiles to
        // `require('@gjsify/node-gi/gi')` in the shipped file. A `.app` has no
        // consumer node_modules.
        const staged = listPayload(stageDir);
        const pkg = `${APP_NAME}.app/Contents/Resources/lib/node_modules/@gjsify/node-gi`;
        assert.ok(staged.includes(`${pkg}/package.json`));
        assert.ok(staged.includes(`${pkg}/gi.js`));
        // Resolved for real, by Node's own resolver, from the staged bundle's own
        // directory — the question a path assertion only approximates.
        //
        // `startsWith(<the bundle>)` rather than "it resolved", and the difference is
        // the whole assertion. `require` walks `node_modules` UPWARD, so a bare
        // "it resolved" would be a statement about every directory above the bundle
        // as much as about the bundle — and this repository has a tree where that
        // matters: `node-gi.yml`'s consumer jobs link `@gjsify/node-gi` at the
        // workspace root. Nothing outside the `.app` can satisfy the predicate below,
        // so the answer is a fact about the STAGING and not about the machine.
        const bundleFile = join(stageDir, `${APP_NAME}.app`, 'Contents', 'Resources', 'lib', 'app.node.mjs');
        const resolved = createRequire(bundleFile).resolve('@gjsify/node-gi/gi');
        // `realpathSync`, not the raw join, on the EXPECTED prefix: Node's own
        // resolver returns a REALPATH, and on macOS `os.tmpdir()` answers
        // `/var/folders/…`, itself a symlink to `/private/var/folders/…` — so
        // `resolved` reads back `/private/var/…` while `stageDir` never had
        // that prefix, and a literal `startsWith` failed on a bundle that
        // resolved exactly where it should. Linux's `/tmp` is no symlink, so
        // `realpathSync` here is a no-op there — the same call either way,
        // never a platform branch.
        const bundlePrefix = realpathSync(join(stageDir, `${APP_NAME}.app`));
        assert.ok(resolved.startsWith(bundlePrefix), `resolved outside the bundle: ${resolved}`);
    });

    it("holds the staging rule against the REAL package's exports map", () => {
        // THE MECHANISM, not the fix. `resolveNodeGiPackage` stages `package.json`,
        // the root `.js` and `overrides/` — a rule derived from what
        // `require('@gjsify/node-gi/<subpath>')` can reach, not from the `files`
        // list (which also carries `src/`, `binding.gyp` and `scripts/install.mjs`,
        // inputs to a `node-gyp` run a `.app` never performs). A node-gi release
        // that added an export outside that set would ship a `.app` failing at
        // `require` on a stranger's Mac; it fails here instead.
        const manifest = JSON.parse(readFileSync(join(NODE_GI_DIR, 'package.json'), 'utf-8'));
        const targets = [];
        const collect = (value) => {
            if (typeof value === 'string') targets.push(value);
            else if (value && typeof value === 'object') for (const nested of Object.values(value)) collect(nested);
        };
        collect(manifest.exports);
        assert.ok(targets.length > 0, 'node-gi declares no exports, so this gate would check nothing');
        for (const target of targets) {
            const rel = target.replace(/^\.\//, '');
            assert.ok(
                rel === 'package.json' || rel.endsWith('.d.ts') || (!rel.includes('/') && rel.endsWith('.js')),
                `${target} is an exports target the staging rule does not copy — see resolveNodeGiPackage`,
            );
        }
    });

    it('stages the interpreter under Contents/Helpers, named after the app, with its licence', () => {
        // NOT `Contents/MacOS/node`: that directory already holds the launcher at
        // `BINARY`, and APFS is case-insensitive by default, so no capitalisation
        // of the binary name can share it. Named after the DISPLAY name — the
        // same string Activity Monitor and System Events read back — not left as
        // `node`.
        const staged = listPayload(stageDir);
        assert.ok(staged.includes(`${APP_NAME}.app/Contents/Helpers/${APP_NAME}`));
        // Redistribution with no terms attached is what `ResolvedNodeRuntime` makes
        // structurally hard by carrying the licence in the same result.
        assert.ok(staged.includes(`${APP_NAME}.app/Contents/Resources/share/licenses/node/LICENSE`));
        assert.equal(statSync(join(bundle, 'Contents', 'Helpers', APP_NAME)).mode & 0o777, 0o755);
    });

    it('reads every staged Mach-O back with binary.mjs, from Linux', () => {
        // ADR 0024 § A4's own instrument, pointed at the tree this milestone
        // produces. Three numbers, each printed from what was parsed rather than
        // restated here: how many images, how many the reader could not parse, and
        // how many non-system dependencies do not resolve INSIDE the bundle.
        const staged = listPayload(stageDir);
        const images = [];
        for (const rel of staged) {
            const info = readLibrary(join(stageDir, rel));
            if (info !== null) images.push({ rel, info });
        }
        // The fixture closure plus the addon plus the interpreter.
        assert.equal(images.length, 6, `expected 6 Mach-O images in the stage, read ${images.length}`);
        for (const { rel, info } of images) {
            assert.equal(info.format, 'macho', `${rel} is not a Mach-O`);
            assert.equal(info.os, 'darwin', `${rel} is not a darwin image`);
            assert.equal(info.arch, ARCH, `${rel} is ${info.arch}, and the stage is labelled ${ARCH}`);
        }
        const unresolved = [];
        const present = new Set(staged);
        for (const { rel, info } of images) {
            for (const dep of info.needed) {
                const resolved = resolveDependency(dep, rel, info.searchPaths);
                if (resolved.kind === 'system') continue;
                if (resolved.kind === 'file' && present.has(resolved.path)) continue;
                if (resolved.kind === 'candidates' && resolved.paths.some((path) => present.has(path))) continue;
                unresolved.push(`${rel} → ${dep}`);
            }
        }
        assert.deepEqual(unresolved, [], 'a staged image names a library the bundle does not carry');
    });

    it('RED: the same reader finds the dependencies UNRESOLVED once the tree is flattened', () => {
        // The discriminator for the assertion above, and the reason it is a
        // measurement rather than a restatement. Flattening every staged path to
        // its basename is exactly what `gjsify.ship.bundledTypelibs` does
        // (`plan.ts`: `posix.join(libDir, 'gi', basename(file))`), and it is the
        // design this module exists to refuse. Without this run, "0 unresolved"
        // would also be the answer for a tree with no `@loader_path` in it at all.
        const staged = listPayload(stageDir).filter((rel) => rel.startsWith(`${NATIVE}/`));
        const flattened = new Set(staged.map((rel) => `${NATIVE}/${rel.split('/').pop()}`));
        const unresolved = [];
        for (const rel of staged) {
            const info = readLibrary(join(stageDir, rel));
            if (info === null) continue;
            const flatRel = `${NATIVE}/${rel.split('/').pop()}`;
            for (const dep of info.needed) {
                const resolved = resolveDependency(dep, flatRel, info.searchPaths);
                if (resolved.kind === 'system') continue;
                if (resolved.kind === 'file' && flattened.has(resolved.path)) continue;
                if (resolved.kind === 'candidates' && resolved.paths.some((path) => flattened.has(path))) continue;
                unresolved.push(`${rel} → ${dep}`);
            }
        }
        // The deep loader escapes the bundle entirely and the addon's `@rpath` no
        // longer names a directory that exists.
        assert.ok(unresolved.length > 0, 'flattening the tree broke nothing, so the tree was never load-bearing');
        assert.ok(
            unresolved.some((line) => line.includes('libpixbufloader-svg.so')),
            unresolved.join('\n'),
        );
        assert.ok(
            unresolved.some((line) => line.includes('node_gi.node')),
            unresolved.join('\n'),
        );
    });

    it('writes a launcher that names what the bundle carries, and no DYLD variable', () => {
        const launcher = readFileSync(join(bundle, 'Contents', 'MacOS', BINARY), 'utf-8');
        // `../Helpers/<display name>`, not `node`: the interpreter is staged under
        // Contents/Helpers and named after the app, not left at the MacOS-colliding,
        // generic `node`.
        assert.match(
            launcher,
            new RegExp(
                `^exec "\\$here/\\.\\./Helpers/${APP_NAME}" "\\$contents/Resources/lib/app\\.node\\.mjs" "\\$@"$`,
                'm',
            ),
        );
        assert.match(
            launcher,
            new RegExp(`^GJSIFY_GTK_RUNTIME="\\$contents/Resources/native/node-gi/prebuilds/darwin-${ARCH}/gtk"$`, 'm'),
        );
        assert.match(
            launcher,
            new RegExp(
                `^NODE_GI_NATIVE="\\$contents/Resources/native/node-gi/prebuilds/darwin-${ARCH}/node_gi\\.node"$`,
                'm',
            ),
        );
        // The rule, with the reason that holds: under hardened runtime a
        // Developer-ID-signed main executable is restricted and dyld strips every
        // `DYLD_*`, so a launcher depending on one works unsigned and breaks the
        // day it is signed (ADR 0024 § A4, § A16 — #1354 M6).
        assert.doesNotMatch(launcher, /DYLD_/);
    });

    it('says what it carries, and drops the gap it no longer has', async () => {
        const output = shipOutput;
        assert.match(output, /carries its own interpreter from @gjsify\/node-runtime-darwin-arm64/);
        assert.match(output, /carries its own GTK closure from @gjsify\/node-gi\/prebuilds\/darwin-arm64/);
        assert.match(output, /carries its own node-gi addon from @gjsify\/node-gi/);
        assert.match(output, /carries its own node-gi runtime \(\d+ file\(s\)\) from @gjsify\/node-gi/);
        // `Layout.runtimeGap` says "the staged launcher execs an interpreter off
        // `PATH`, which a downloaded `.app` cannot assume". Printing that over a
        // tree that carries its own interpreter would be the command telling the
        // author something untrue about what it had just written.
        //
        // Asserted over BOTH channels, through a second run, because the gap is a
        // `console.warn` and this file's `shipOutput` holds stdout alone — an
        // absence assertion against the wrong stream is the emptiest kind of green.
        const both = await runCli(
            CLI_ENTRY,
            ['ship', 'darwin', '--skip-build', '--stage', '--arch', ARCH, '--out', 'ship-gap'],
            {
                cwd: projectDir,
            },
        );
        assert.equal(both.status, 0);
        assert.doesNotMatch(`${both.stdout}${both.stderr}`, /execs an interpreter off `PATH`/);
        assert.match(`${both.stdout}${both.stderr}`, /carries its own GTK closure/);
    });

    it('the zip carries the interpreter executable, read back by zipinfo', () => {
        const zip = join(projectDir, 'ship', 'out', ZIP_NAME);
        const out = oracle('verify-app-zip.sh', [zip, bundle]);
        // SEVEN, and the number is the oracle's own count of entries whose Unix
        // mode has an execute bit: the launcher under `Contents/MacOS`, the
        // interpreter it execs — now under `Contents/Helpers` — plus the five
        // staged images that arrive without one whenever the closure crossed an
        // `actions/upload-artifact`.
        assert.match(out, /round-tripped byte for byte, 7 executable, modes read as POSIX/);
        assert.match(out, new RegExp(`^-rwxr-xr-x .*${APP_NAME}\\.app/Contents/Helpers/${APP_NAME}$`, 'm'));
    });

    it('RED: refuses an Intel closure labelled arm64, naming the file', () => {
        // The check `assertPayloadMatchesArch` has always done, made non-vacuous by
        // this milestone: before the runtime was staged, a darwin payload was
        // JavaScript and text, and nothing in it had a `cputype` to disagree with
        // the label at all.
        //
        // Reached through `GJSIFY_GTK_RUNTIME`, which is the only way an operator
        // CAN produce this — resolution by name derives the target from `--arch`.
        // The override names a DIRECTORY and nothing in that directory's name says
        // which architecture it holds. An Intel closure kept from before ADR 0161 is
        // such a directory, and the reverse label (`--arch x64`) has no closure to
        // stage any more.
        const closure = join(tmpDir, 'intel-closure');
        cpSync(join(projectDir, 'node_modules', '@gjsify', 'node-gi', 'prebuilds', `darwin-${ARCH}`, 'gtk'), closure, {
            recursive: true,
        });
        writeFileSync(
            join(closure, 'lib', 'libglib-2.0.0.dylib'),
            machO([{ cmd: LC_ID_DYLIB, str: '@loader_path/libglib-2.0.0.dylib' }, SYSTEM_DYLIB], { arch: 'x64' }),
        );
        const refusal = shipExpectingFailure(
            ['ship', 'darwin', '--skip-build', '--stage', '--arch', ARCH, '--out', 'ship-intel-closure'],
            projectDir,
            { ...process.env, GJSIFY_GTK_RUNTIME: closure },
        );
        assert.match(refusal, /libglib-2\.0\.0\.dylib is built for x64/);
        assert.match(refusal, /labelled arm64/);
    });

    it('CONTROL: a project without the packages stages no runtime and says which to install', async () => {
        // The other half of every assertion above. Without this, "the bundle
        // carries a runtime" could be true of any project the command touches, and
        // an author whose bundle is NOT self-contained would have no way to learn
        // it from the output.
        const bare = scaffoldNodeApp(join(tmpDir, 'bare'));
        const { status, stdout, stderr } = await runCli(
            CLI_ENTRY,
            ['ship', 'darwin', '--skip-build', '--stage', '--arch', ARCH],
            { cwd: bare },
        );
        assert.equal(status, 0, 'a bundle with no runtime is an intermediate, not an error');
        // The two runtime packages are published and installed NOWHERE in this tree,
        // so their lines are unconditional; `@gjsify/node-gi` is named either way,
        // because its `prebuilds/` are gitignored and the ADDON is missing even in a
        // tree where the JavaScript resolves. What is NOT asserted is that node-gi's
        // JavaScript went unstaged — `require` walks upward, so that would be a claim
        // about the machine rather than about this project.
        const output = `${stdout}${stderr}`;
        for (const name of [
            `@gjsify/node-runtime-darwin-${ARCH}`,
            `@gjsify/gtk-runtime-darwin-${ARCH}`,
            '@gjsify/node-gi',
        ]) {
            assert.ok(output.includes(name), `the output never names ${name}`);
        }
        // And the gap is printed again, because this tree really does have it.
        assert.match(output, /execs an interpreter off `PATH`/);
        const staged = listPayload(join(bare, 'ship', 'stage'));
        assert.ok(!staged.some((rel) => rel.includes('/native/node-gi/')));
        assert.ok(!staged.includes(`${APP_NAME}.app/Contents/Helpers/${APP_NAME}`));
        const launcher = readFileSync(
            join(bare, 'ship', 'stage', `${APP_NAME}.app`, 'Contents', 'MacOS', BINARY),
            'utf-8',
        );
        assert.match(launcher, /^exec node "\$contents\/Resources\/lib\/app\.node\.mjs" "\$@"$/m);
    });
});

// ── M4: the `.dmg` around the bundle ──────────────────────────────────────────
//
// WHAT THIS HALF CAN CLAIM AND WHERE THE REST LIVES. A `.dmg` is a UDIF image
// over an HFS+ volume and `hdiutil` is the only writer of one — `finishOn:
// ['darwin']` in `formats.ts`, read by `assertHostCanFinish(format)` with its
// default `host = process.platform`. So which half of this describe block is
// live is not a suite setting, it is a FACT about the machine `node --test` runs
// on: `ubuntu-latest` (`macos-suites.yml`'s Linux leg, and this repo's own CI)
// has no `hdiutil` and the format is refused; a real Mac — `macos-suites.yml`'s
// darwin leg, or a developer running this file directly — has one and the pack
// SUCCEEDS. `process.platform === 'darwin'` is the same fact `assertHostCanFinish`
// reads, so branching on it here asserts the CLI's own claim on whichever host
// is real, rather than assuming the ubuntu leg is the only one that ever runs
// this file.
//
// The assertions that never depended on the finish phase stay unconditional:
//
//   * the STAGE. `--stage` must still assemble — assembly is not host-bound
//     (ADR 0024 § A1) — and the sidecar must carry this format's own licence
//     OVERLAY. Without it the Mac gets a stage `assertOverlayIsLicensed` refuses,
//     after the upload, in a job with no project in reach to fix it.
//   * the PAYLOAD. Three containers, one tree: the stage assembled for the
//     `.dmg` has to be byte-identical to the one the `.app` is packed from, or
//     ADR 0024 § 2's claim is false at exactly the row that first tested it.
//
// On ubuntu the artifact itself is read back by `.github/ship-oracle/verify-dmg.py`
// on a bare-ubuntu leg one job over — `7z l`, `7z t`, `dmg2img` and
// `fsck.hfsplus -f -n`, three implementations and none of them `hdiutil` — and
// the listing goes against the sidecar by name, size AND mode. That oracle needs
// tools this suite does not install, so the darwin half below checks the pack
// SUCCEEDED and produced exactly one `.dmg`, and leaves reading the image's
// internals to that separate leg.

describe(`CLI ship macOS .dmg E2E (this host: ${process.platform})`, { timeout: 10 * 60 * 1000 }, () => {
    let tmpDir;
    let projectDir;

    before(() => {
        if (!existsSync(CLI_ENTRY)) throw new Error(`CLI entry not built: ${CLI_ENTRY}`);
        tmpDir = mkdtempSync(join(tmpdir(), 'gjsify-e2e-ship-dmg-'));
        projectDir = scaffoldNodeApp(join(tmpDir, 'app'));
    });

    after(() => {
        if (!process.env.GJSIFY_E2E_KEEP_TEMP) rmSync(tmpDir, { recursive: true, force: true });
    });

    it(
        process.platform === 'darwin'
            ? 'packs a .dmg here, because hdiutil is real on this host'
            : 'refuses to pack a .dmg here, and names the host and the route',
        () => {
            if (process.platform === 'darwin') {
                // `assertHostCanFinish` reads `process.platform` itself, so a
                // real Mac is the one host where this format is not refused —
                // proving the row the `else` branch otherwise only ever sees
                // turned down.
                runCliSync(
                    CLI_ENTRY,
                    [
                        'ship',
                        'darwin',
                        '--skip-build',
                        '--arch',
                        ARCH,
                        '--target',
                        'macos-app-dmg',
                        '--out',
                        'dmg-direct',
                    ],
                    { cwd: projectDir },
                );
                const dmgs = readdirSync(join(projectDir, 'dmg-direct', 'out')).filter((name) => name.endsWith('.dmg'));
                assert.equal(dmgs.length, 1, `expected exactly one .dmg, found: ${dmgs.join(', ') || '(none)'}`);
            } else {
                const refusal = shipExpectingFailure(
                    ['ship', 'darwin', '--skip-build', '--arch', ARCH, '--target', 'macos-app-dmg'],
                    projectDir,
                );
                assert.match(refusal, /a macos-app-dmg artifact is packed on darwin/);
                // A refusal that stops at "no" sends the reader looking for a
                // feature flag. These two words are the whole answer.
                assert.match(refusal, /--stage/);
                assert.match(refusal, /--from-stage/);
                // …and it must not be the TOOL refusal, which is a different fix.
                // On this host `hdiutil` is absent too, so a check that ran the
                // two assertions in the wrong order would report a missing
                // package to somebody whose problem is the operating system.
                assert.doesNotMatch(refusal, /is not on PATH/);
            }
        },
    );

    it(
        process.platform === 'darwin'
            ? 'builds the project before packing the .dmg, because the host can finish here'
            : 'refuses BEFORE the project build, not after it',
        () => {
            // `gjsify ship` runs the project's own `build` script first. The
            // discriminator on both hosts is the scaffold's real build script:
            // it writes `dist/gjs.js`, so whether that file exists says whether
            // the build ran. Without `--skip-build`, deliberately — this is the
            // one assertion in the suite for which the flag would remove the
            // subject.
            const built = join(projectDir, 'dist', 'gjs.js');
            rmSync(built, { force: true });
            if (process.platform === 'darwin') {
                // On a Mac the pack goes ahead, so the build must have run
                // BEFORE it — the same ordering the Linux branch protects, read
                // from the other side: a host that CAN finish must still build
                // first, not skip straight to packing whatever `dist/` happens
                // to hold.
                runCliSync(
                    CLI_ENTRY,
                    ['ship', 'darwin', '--arch', ARCH, '--target', 'macos-app-dmg', '--out', 'dmg-build'],
                    { cwd: projectDir },
                );
                assert.ok(existsSync(built), 'the project was never built before the real .dmg pack ran');
            } else {
                // Finding out AFTER the build that the host is wrong costs the
                // whole build, so the refusal has to land before it runs.
                shipExpectingFailure(['ship', 'darwin', '--arch', ARCH, '--target', 'macos-app-dmg'], projectDir);
                assert.ok(
                    !existsSync(built),
                    'the project was built before the host refusal — the refusal is too late',
                );
            }
        },
    );

    it('stages the .dmg payload anyway, because assembly is not host-bound', () => {
        // ADR 0024 § A1's rule, as behaviour: a container is produced where its
        // format's tool lives, and NOTHING ELSE about the format is. This is the
        // command the darwin leg's input comes from.
        runCliSync(
            CLI_ENTRY,
            ['ship', 'darwin', '--skip-build', '--stage', '--arch', ARCH, '--target', 'macos-app-dmg', '--out', 'dmg'],
            { cwd: projectDir },
        );
        const stage = join(projectDir, 'dmg', 'stage');
        const manifest = JSON.parse(readFileSync(join(stage, STAGE_MANIFEST_FILE), 'utf-8'));
        assert.deepEqual(manifest.formats, ['macos-app-dmg']);
        assert.ok(listPayload(stage).includes(`${APP_NAME}.app/Contents/Info.plist`));
    });

    it('carries the .dmg licence overlay, which only this host can render', () => {
        // THE HAZARD THIS SUITE EXISTS FOR MOST. `planOverlay` runs where the
        // project is; `--from-stage` never plans anything, it rehydrates what the
        // sidecar carries. A stage assembled without this format in `--target`
        // reaches the Mac with `overlay['macos-app-dmg']` absent, and
        // `assertOverlayIsLicensed` refuses it there — in a job with no LICENSE,
        // no project and nothing to re-run.
        const manifest = JSON.parse(readFileSync(join(projectDir, 'dmg', 'stage', STAGE_MANIFEST_FILE), 'utf-8'));
        const overlay = manifest.overlay['macos-app-dmg'];
        assert.ok(Array.isArray(overlay) && overlay.length > 0, 'the stage carries no macos-app-dmg overlay');
        // LAYOUT-MAPPED, not prefix-relative: the overlay travels already placed
        // (`Contents/Resources/share/...`), which is what lets `writePayload` on
        // the far host rebase the whole payload against `<App>.app/` in one pass.
        // A prefix-relative path here would land the licence beside the bundle.
        assert.deepEqual(
            overlay.map((file) => file.path),
            [`${APP_NAME}.app/Contents/Resources/share/licenses/${BINARY}/LICENSE`],
        );
    });

    it('is the SAME payload the .app is packed from — one tree, three containers', () => {
        // ADR 0024 § 2's central claim, at the row that first put it under
        // pressure: a new format is a descriptor and a packer, never a second
        // payload. Compared by CONTENT and not by file list, because a list
        // comparison passes for two trees whose files differ.
        runCliSync(
            CLI_ENTRY,
            ['ship', 'darwin', '--skip-build', '--stage', '--arch', ARCH, '--target', 'macos-app', '--out', 'app'],
            { cwd: projectDir },
        );
        const dmgStage = join(projectDir, 'dmg', 'stage');
        const appStage = join(projectDir, 'app', 'stage');
        const digests = (root) => Object.fromEntries(listPayload(root).map((rel) => [rel, sha256(join(root, rel))]));
        assert.deepEqual(digests(dmgStage), digests(appStage));
        // The one file that legitimately differs is the sidecar, which is not
        // payload: it records the format the stage was assembled for.
        const formatsOf = (root) => JSON.parse(readFileSync(join(root, STAGE_MANIFEST_FILE), 'utf-8')).formats;
        assert.deepEqual(formatsOf(dmgStage), ['macos-app-dmg']);
        assert.deepEqual(formatsOf(appStage), ['macos-app']);
    });

    it(
        process.platform === 'darwin'
            ? 'finishes a .dmg from a stage too, the same as the direct pack'
            : 'refuses the finish phase here too, so a Linux CI leg cannot pack one by accident',
        () => {
            // The SECOND route, on the other entry point. `--from-stage`
            // resolves its formats from the sidecar rather than from a flag, so
            // a check that only guarded the `--target` path would let a stage
            // assembled for the `.dmg` be packed by whatever host downloaded it
            // — on Linux `hdiutil`'s absence would be the only thing stopping
            // it; on a Mac this route has to actually finish, or `--from-stage`
            // and a direct `--target` would disagree about which hosts can pack
            // this format.
            if (process.platform === 'darwin') {
                runCliSync(
                    CLI_ENTRY,
                    ['ship', '--from-stage', join(projectDir, 'dmg', 'stage'), '--out', 'dmg-from-stage'],
                    { cwd: projectDir },
                );
                const dmgs = readdirSync(join(projectDir, 'dmg-from-stage', 'out')).filter((name) =>
                    name.endsWith('.dmg'),
                );
                assert.equal(dmgs.length, 1, `expected exactly one .dmg, found: ${dmgs.join(', ') || '(none)'}`);
            } else {
                const refusal = shipExpectingFailure(
                    ['ship', '--from-stage', join(projectDir, 'dmg', 'stage'), '--out', 'nope'],
                    projectDir,
                );
                assert.match(refusal, /a macos-app-dmg artifact is packed on darwin/);
            }
        },
    );

    it('a bare darwin stage still names only the two rows that need no Mac', () => {
        // The regression the third row is most able to cause. It is host-bound, so
        // it must stay out of the derived default set exactly as flatpak does —
        // otherwise `gjsify ship darwin` on a Linux CI runner starts demanding a
        // Mac of every project that only ever wanted a `.app`.
        runCliSync(CLI_ENTRY, ['ship', 'darwin', '--skip-build', '--stage', '--arch', ARCH, '--out', 'bare'], {
            cwd: projectDir,
        });
        const manifest = JSON.parse(readFileSync(join(projectDir, 'bare', 'stage', STAGE_MANIFEST_FILE), 'utf-8'));
        assert.deepEqual(manifest.formats, ['macos-app', 'macos-app-zip']);
    });
});
