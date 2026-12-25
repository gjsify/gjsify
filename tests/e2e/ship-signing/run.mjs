// E2E test for `gjsify ship --sign` / `--notarize` — ADR 0024 § A12–§ A17, issue #1354 M6.
//
// WHAT THIS SUITE IS, AND WHAT IT DELIBERATELY IS NOT
//
// It has two halves, and they measure different things on purpose:
//
//   * THE HALF THAT RUNS EVERYWHERE. The flag surface, every refusal, the loud
//     skip, the arrival comparator's red and green runs, and § A17's ordering
//     constraint measured against `readStage`. All of it is deterministic on
//     Linux, which is where every CI leg is — and none of it claims anything
//     about macOS.
//   * THE HALF THAT NEEDS `codesign`. Signing a real Mach-O closure ad-hoc
//     inside the payload and reading the arrival back. It runs only where
//     `codesign` exists, i.e. on a macOS host.
//
// AND THE SECOND HALF CANNOT SILENTLY NOT RUN. `GJSIFY_SHIP_SIGNING_REQUIRE_DARWIN_TOOLS=1`
// turns "the tool this case needs is not here" into a failure, and that is how the
// macOS CI leg invokes this file. Without it a broken darwin leg would report green
// having skipped the only thing it was added for — the failure class this repository
// calls green-CI-that-checked-nothing, and the one every ship suite is written
// against. It is one variable for the WHOLE darwin half rather than one per tool,
// because "which tool" is not the question a leg answers with it; "could you run
// what you were sent to prove" is.
//
// WHY AD-HOC IS ENOUGH, AND WHY IT IS THE POINT (§ A17). `codesign --sign -`
// needs no Apple Developer Program membership: `docs/poc/webkit-hardened-runtime-darwin.sh`
// uses it "because it needs no developer identity, so this runs on any machine
// and in CI", and `refs/node/test/common/sea.js` does the same in a test helper.
// So the whole pipeline plus its oracle is a green CI leg with NO SECRET IN IT.
// A real Developer ID later is a different VALUE for the same flag, not a
// different code path — which is exactly what the config-resolution tests below
// hold the implementation to.
//
// WHAT IS NOT PROVEN HERE, stated rather than implied:
//   * Windows. `signtool` has no ad-hoc mode and needs a certificate, so the
//     flag, the config default, the skip and the refusals are covered and the
//     INVOCATION is not. Marked UNVERIFIED on `SIGNERS.win32` too.
//   * Notarisation. It needs an Apple account, which is the credential § A17
//     says M6 does without. The argv, the guard and both refusals are covered;
//     `xcrun notarytool` has never run.
//   * A Developer ID. Every darwin assertion here is ad-hoc, which is the point
//     (§ A17), and it is also a limit: the ad-hoc identity is granted
//     `com.apple.security.cs.disable-library-validation` because library
//     validation refuses an ad-hoc dylib in a hardened process, and a named
//     identity is NOT granted it. Nothing here has ever run against a
//     certificate, so that half of `SIGNERS.darwin.entitlements` is reasoned from
//     Apple's notarisation rules rather than measured.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
    appendFileSync,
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
import { basename as pathBasename, dirname, join } from 'node:path';

import { hasCommand } from '../helpers.mjs';
import { runCli } from '../mock-registry.mjs';
import { CLI_ENTRY, MONOREPO_ROOT, NODE_BUNDLE, scaffold } from '../ship/fixture.mjs';
import { signedMachO, TEXT_BODY_OFFSET } from '../macho.mjs';

// Hermetic: never download a GTK closure for a target this suite does not install one for.
process.env.GJSIFY_GTK_RUNTIME_FETCH = '0';
// These suites pack containers around a small fixture on purpose; see assertRuntimeComplete.
process.env.GJSIFY_SHIP_ALLOW_MISSING_RUNTIME = '1';

const APP_NAME = 'Ship Demo';
const BINARY = 'ship-demo';
const COMPARATOR = join(MONOREPO_ROOT, '.github', 'ship-oracle', 'verify-signed-arrival.mjs');

/**
 * The Mach-O images the darwin half plants, ONE list for every use of them.
 *
 * The names are load-bearing rather than decorative: `libmarked` carries a marker
 * `--identifier` from its pre-sign (ADR 0024 § A21) and `libplain` does not, and
 * the arrival assertions name each one. A count on its own would pass with the
 * right total and the wrong file, which is why what is asserted below is the SET
 * plus a floor, and never a bare number.
 */
const FIXTURE_IMAGES = ['libmarked.dylib', 'libplain.dylib'];

/**
 * THE TOOLS OF THE DARWIN HALF, and `codesign` is only the first of them.
 *
 * `xcrun -f codesign` is deliberately NOT how this is asked: `xcrun` resolves
 * through the active developer directory and answers for a toolchain that may
 * not be on `PATH`, while what the CLI execs is the bare name. The other two are
 * the READERS of what the signer's two container formats produce — `ditto` for
 * the zip the tree wrote, `hdiutil` for the image the tree's `hdiutil` call
 * produced — and they are here because ADR 0040 left *"the ZIP round trip … is
 * the next measurement"* and this block is it.
 */
const HAS_CODESIGN = hasCommand('codesign');
const HAS_DITTO = hasCommand('ditto');
const HAS_HDIUTIL = hasCommand('hdiutil');
/**
 * One guard for the whole darwin half, and it grew out of one for `codesign`
 * alone: a leg that sets it is a leg that was ASKED to prove something about
 * macOS, so a missing tool is a failure rather than a skip. The name is the
 * subject (the darwin half), not the tool.
 */
const REQUIRE_DARWIN = process.env.GJSIFY_SHIP_SIGNING_REQUIRE_DARWIN_TOOLS === '1';

/** The env var the CI leg sets, kept working with a message that says what it now covers. */
const LEGACY_REQUIRE = process.env.GJSIFY_SHIP_SIGNING_REQUIRE_CODESIGN === '1';

/** The `--app node` project the darwin formats need (`interpreters: ['node']`). */
function scaffoldNodeApp(dir, shipExtras = {}) {
    return scaffold(dir, (pkg, at) => {
        pkg.gjsify.app = 'node';
        pkg.gjsify.main = 'dist/app.node.mjs';
        pkg.main = 'dist/app.node.mjs';
        Object.assign(pkg.gjsify.ship, shipExtras);
        writeFileSync(join(at, 'dist', 'app.node.mjs'), NODE_BUNDLE);
    });
}

/**
 * A synthetic Mach-O in the payload, so the signer has something to INVOKE
 * `codesign` on.
 *
 * MEASURED ON THE FIRST DARWIN RUN, and it is why this exists: with no image in
 * the payload the signer had nothing to invoke `codesign` on and exited 0 —
 * correctly, because a `--app gjs` payload really is JavaScript and a launcher.
 * (ADR 0040 gave darwin a bundle SEAL, so that path now signs the `.app` itself
 * and only a signer with nothing to seal prints *"nothing in this payload is a
 * Mach-O image"*; the reason this fixture exists is unchanged.) An identity is only ever
 * validated by the tool that consumes it, so a run with nothing to sign cannot
 * tell a real Developer ID from `Nobody At All`. Both refusals below therefore
 * need a signable file, and they get a SYNTHETIC one rather than a compiled
 * dylib: they are about the IDENTITY, they must fail on Linux too (where they
 * never reach `codesign` at all), and `cc` is not on every host that runs this.
 */
function plantSyntheticImage(project) {
    mkdirSync(join(project, 'native'), { recursive: true });
    writeFileSync(
        join(project, 'native', 'libsynthetic.dylib'),
        signedMachO({ signature: Buffer.alloc(64, 0xaa), uuid: Buffer.alloc(16, 0x33), arch: 'arm64' }),
    );
}

/** The `extraFiles` block staging {@link plantSyntheticImage}'s file into the bundle's native tree. */
const SYNTHETIC_IMAGE_FILES = { [`lib/${BINARY}/gi/libsynthetic.dylib`]: 'native/libsynthetic.dylib' };

/**
 * Two REAL paths out of the published `@gjsify/gtk-runtime-darwin-arm64`, and the
 * shape that made them matter.
 *
 * `codesign` reads a directory under `Contents/Frameworks` whose last
 * dot-separated component parses as a version as a versioned nested bundle, so
 * `gdk-pixbuf-2.0/2.10.0`, `gdk-pixbuf-2.0`, `girepository-1.0` and
 * `lib/gstreamer-1.0` all break the seal — and the first of the two below is the
 * path `codesign` named in its own error message.
 *
 * THE THIRD REAL ONE IS NOT PLANTED, and saying why is the point:
 * `girepository-1.0/*.typelib` is flattened onto `basename()` by `plan.ts`, so an
 * `extraFiles` entry for one arrives as `native/Gtk-4.0.typelib` and no directory
 * by that name exists at all. The real closure keeps its shape because
 * `app-runtime.ts` stages it TREE-PRESERVING and never goes through the plan —
 * which is why the defect needs the closure or this fixture and never showed up on
 * a payload of plain dylibs.
 */
const VERSIONED_DIR_FILES = ['gdk-pixbuf-2.0/2.10.0/loaders.cache', 'gstreamer-1.0/libgstaudioconvert.dylib'];

/** What the three container cases stage: one COMPILED image plus the two directories. */
const SIGNED_FIXTURE_FILES = {
    [`lib/${BINARY}/gi/libdemo.dylib`]: 'native/libdemo.dylib',
    ...Object.fromEntries(VERSIONED_DIR_FILES.map((rel) => [`lib/${BINARY}/gi/${rel}`, `native/${rel}`])),
};

/** Run the CLI and require it to FAIL, returning everything it said. */
async function shipFailing(args, cwd) {
    const result = await runCli(CLI_ENTRY, args, { cwd, timeoutMs: 300_000 });
    assert.notEqual(result.status, 0, `expected \`gjsify ${args.join(' ')}\` to fail:\n${result.stdout}`);
    return `${result.stdout}${result.stderr}`;
}

/** Run the CLI and require it to SUCCEED, returning both streams separately. */
async function shipOk(args, cwd) {
    const result = await runCli(CLI_ENTRY, args, { cwd, timeoutMs: 300_000 });
    assert.equal(result.status, 0, `\`gjsify ${args.join(' ')}\` failed:\n${result.stdout}\n${result.stderr}`);
    return result;
}

/** The comparator, expecting exit 0. */
function compare(args) {
    return execFileSync(process.execPath, [COMPARATOR, ...args], { encoding: 'utf-8' });
}

/**
 * The comparator, expecting a REFUSAL.
 *
 * `assert.fail` inside the `try` is what makes an unexpectedly-successful run
 * fail the test: without it a comparator that stopped comparing would read here
 * as a passing assertion about an error that never happened.
 */
function compareExpectingFailure(args) {
    try {
        compare(args);
    } catch (error) {
        assert.equal(error.status, 1, `the comparator must exit 1, not ${error.status}`);
        return `${error.stdout ?? ''}${error.stderr ?? ''}`;
    }
    return assert.fail(`expected the comparator to refuse ${args.join(' ')}`);
}

describe('CLI ship signing E2E', { timeout: 20 * 60 * 1000 }, () => {
    let tmpDir;

    before(() => {
        tmpDir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'gjsify-ship-signing-'));
    });
    after(() => {
        // `GJSIFY_E2E_KEEP_TEMP` because the darwin half leaves four mounted volumes
        // and a `.app` behind, and a failure three steps after the interesting
        // output is otherwise un-inspectable — the sibling suites' convention.
        if (!process.env.GJSIFY_E2E_KEEP_TEMP) rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5 });
    });

    // ── the flag surface (ADR 0024 § A12–§ A15) ─────────────────────────────
    describe('the flag surface', () => {
        it('refuses --sign on the phase that produces nothing to sign', async () => {
            const project = scaffoldNodeApp(mkdtempSync(join(tmpDir, 'stage-sign-')));
            const said = await shipFailing(['ship', 'darwin', '--stage', '--skip-build', '--sign', '-'], project);
            assert.match(said, /--sign belongs to the finish phase/);
            assert.match(said, /--from-stage/);
        });

        it('refuses --sign for a layout whose artifact carries no signature', async () => {
            const project = scaffoldNodeApp(mkdtempSync(join(tmpDir, 'linux-sign-')));
            const said = await shipFailing(
                ['ship', 'linux', '--target', 'deb', '--skip-build', '--sign', 'Whoever'],
                project,
            );
            // The message has to name the mechanism, not merely refuse: a `.deb`
            // IS signed, by the repository that serves it, and a reader who is
            // told only "not supported" reasonably concludes the opposite.
            assert.match(said, /--sign has nothing to sign in the linux layout/);
            assert.match(said, /debsigs/);
        });

        it('refuses --notarize without an identity to sign with', async () => {
            const project = scaffoldNodeApp(mkdtempSync(join(tmpDir, 'notarize-alone-')));
            const said = await shipFailing(
                ['ship', 'darwin', '--target', 'macos-app', '--skip-build', '--arch', 'arm64', '--notarize', 'profile'],
                project,
            );
            assert.match(said, /--notarize was given without an identity to sign with/);
        });

        it('refuses to pack for Intel, naming the retired target', async () => {
            // ADR 0161: with no closure and no interpreter for darwin-x64, a pack that went
            // through would be an app with no runtime in it.
            const project = scaffoldNodeApp(mkdtempSync(join(tmpDir, 'intel-')));
            const said = await shipFailing(
                ['ship', 'darwin', '--target', 'macos-app', '--skip-build', '--arch', 'x64'],
                project,
            );
            assert.match(said, /Intel macOS \(darwin-x64\) is no longer a gjsify target/);
            assert.ok(!existsSync(join(project, 'ship', 'out', `${APP_NAME}.app`)), 'nothing was packed');
        });

        it('refuses --notarize for a layout Apple does not notarise', async () => {
            const project = scaffoldNodeApp(mkdtempSync(join(tmpDir, 'notarize-win-')));
            const said = await shipFailing(
                ['ship', 'windows', '--target', 'windows-dir', '--skip-build', '--arch', 'x64', '--notarize', 'p'],
                project,
            );
            assert.match(said, /--notarize has no meaning in the win32 layout/);
        });

        it('skips loudly and exits 0 when no identity is given', async () => {
            const project = scaffoldNodeApp(mkdtempSync(join(tmpDir, 'unsigned-')));
            const result = await shipOk(
                ['ship', 'darwin', '--target', 'macos-app', '--skip-build', '--arch', 'arm64'],
                project,
            );
            // § A13's three properties, each asserted separately because each was
            // a decision: not an error, printed, and on stderr.
            assert.match(result.stderr, /no identity was given — skipping codesign/);
            assert.match(result.stderr, /legitimate deliverable/);
            assert.doesNotMatch(result.stdout, /skipping codesign/);
            assert.ok(existsSync(join(project, 'ship', 'out', `${APP_NAME}.app`)), 'the unsigned artifact is built');
        });

        it('skips loudly when the project declares an EMPTY identity', async () => {
            // The reference's `[ -z "$SIGN" ]`, reached from the config side. A
            // declared-but-empty key is the shape a CI job produces when the
            // variable it interpolates is unset, and it must not read as "signed".
            const project = scaffoldNodeApp(mkdtempSync(join(tmpDir, 'empty-identity-')), {
                sign: { darwin: { identity: '' } },
            });
            const result = await shipOk(
                ['ship', 'darwin', '--target', 'macos-app', '--skip-build', '--arch', 'arm64'],
                project,
            );
            assert.match(result.stderr, /an empty identity was set in `gjsify\.ship\.sign\.darwin\.identity`/);
        });

        it('resolves the identity from gjsify.ship.sign.<os>.identity', async () => {
            // A REAL Developer ID string, and the assertion is that the run gets
            // as far as needing a keychain — which is what makes "a real
            // Developer ID later is a different VALUE for the same flag" (§ A17)
            // a checked claim rather than a hope. On Linux the refusal names the
            // host; on macOS it names the tool or the identity.
            const project = scaffoldNodeApp(mkdtempSync(join(tmpDir, 'config-identity-')), {
                sign: { darwin: { identity: 'Developer ID Application: Example GmbH (ABCDE12345)' } },
                extraFiles: SYNTHETIC_IMAGE_FILES,
            });
            plantSyntheticImage(project);
            const said = await shipFailing(
                ['ship', 'darwin', '--target', 'macos-app', '--skip-build', '--arch', 'arm64'],
                project,
            );
            assert.match(said, /codesign/);
            if (process.platform !== 'darwin') {
                assert.match(said, /which runs on darwin and this host is linux/);
                // NOT "unsigned artifact produced anyway": a declared identity
                // this host cannot honour has to stop the run.
                assert.doesNotMatch(said, /skipping codesign/);
            }
        });

        it('lets --sign override the project default', async () => {
            const project = scaffoldNodeApp(mkdtempSync(join(tmpDir, 'flag-wins-')), {
                sign: { darwin: { identity: 'Developer ID Application: Example GmbH (ABCDE12345)' } },
            });
            const result = await runCli(
                CLI_ENTRY,
                ['ship', 'darwin', '--target', 'macos-app', '--skip-build', '--arch', 'arm64', '--sign', ''],
                { cwd: project, timeoutMs: 300_000 },
            );
            assert.equal(result.status, 0, `an empty --sign must skip, not fail:\n${result.stderr}`);
            assert.match(result.stderr, /an empty identity was passed to --sign/);
        });
    });

    // ── the order § A17 fixes ───────────────────────────────────────────────
    describe('the ordering constraint § A17 states', () => {
        it('readStage refuses a stage whose file SIZE changed', async () => {
            // The measurement behind § A17: `readStage` compares SIZES against
            // `.gjsify-ship-stage.json`, so a stage that was re-signed in place
            // is refused before it can be packed — whether a Developer ID
            // signature happens to be the same length as the ad-hoc one it
            // replaces is not measured anywhere and the design must not bet on
            // it. This is why the signer takes `readStage`'s OUTPUT and writes to
            // scratch, and never touches the arriving stage.
            const project = scaffoldNodeApp(mkdtempSync(join(tmpDir, 'order-')));
            await shipOk(['ship', 'darwin', '--stage', '--skip-build', '--arch', 'arm64'], project);
            const stage = join(project, 'ship', 'stage');
            appendFileSync(join(stage, `${APP_NAME}.app`, 'Contents', 'MacOS', BINARY), '\n');
            const said = await shipFailing(['ship', '--from-stage', stage, '--target', 'macos-app'], project);
            assert.match(said, /bytes in the stage and \d+ in its manifest/);
        });

        it('leaves the arriving stage untouched when it signs', async () => {
            // The other half of the same property, and the one a reader cannot
            // get from the refusal above: a signed run must be re-runnable. If
            // the signer wrote into the stage, the SECOND `--from-stage` would
            // fail the size check — so this passes only because the mutation
            // happens in scratch.
            if (!HAS_CODESIGN) return;
            const project = scaffoldNodeApp(mkdtempSync(join(tmpDir, 'rerun-')));
            await shipOk(['ship', 'darwin', '--stage', '--skip-build', '--arch', process.arch], project);
            const stage = join(project, 'ship', 'stage');
            await shipOk(['ship', '--from-stage', stage, '--target', 'macos-app', '--sign', '-'], project);
            await shipOk(['ship', '--from-stage', stage, '--target', 'macos-app', '--sign', '-'], project);
        });
    });

    // ── the arrival comparator, red before green ────────────────────────────
    describe('the arrival comparator', () => {
        const uuidA = Buffer.alloc(16, 0x11);
        const uuidB = Buffer.alloc(16, 0x22);

        /** Two trees: `before/` as staged, `after/` as a signer that behaved would leave it. */
        function trees(name) {
            const root = join(tmpDir, `cmp-${name}`);
            const b = join(root, 'before');
            const a = join(root, 'after');
            mkdirSync(join(b, 'Contents', 'MacOS'), { recursive: true });
            mkdirSync(join(a, 'Contents', 'MacOS'), { recursive: true });
            const image = signedMachO({ signature: Buffer.alloc(64, 0xaa), uuid: uuidA });
            const resigned = signedMachO({ signature: Buffer.alloc(96, 0xbb), uuid: uuidB });
            writeFileSync(join(b, 'Contents', 'MacOS', 'libdemo.dylib'), image);
            writeFileSync(join(a, 'Contents', 'MacOS', 'libdemo.dylib'), resigned);
            writeFileSync(join(b, 'Contents', 'MacOS', BINARY), '#!/bin/sh\nexec ./node "$@"\n');
            writeFileSync(join(a, 'Contents', 'MacOS', BINARY), '#!/bin/sh\nexec ./node "$@"\n');
            writeFileSync(join(b, 'Contents', 'Info.plist'), '<plist/>\n');
            writeFileSync(join(a, 'Contents', 'Info.plist'), '<plist/>\n');
            return [b, a];
        }

        it('accepts a tree that changed only inside the signature', () => {
            const [b, a] = trees('green');
            const out = compare([b, a, '--min-signed', '1']);
            assert.match(out, /2 identical, 1 signature-only, 0 declared-added, 0 problem/);
            // Two non-Mach-O files were compared and one image — the count is in
            // the line, so a comparator that silently stopped walking is visible.
            assert.match(out, /signature-only: Contents\/MacOS\/libdemo\.dylib/);
        });

        it('refuses a Mach-O whose __TEXT changed', () => {
            const [b, a] = trees('text');
            const file = join(a, 'Contents', 'MacOS', 'libdemo.dylib');
            const bytes = readFileSync(file);
            bytes[TEXT_BODY_OFFSET + 3] ^= 0xff;
            writeFileSync(file, bytes);
            const said = compareExpectingFailure([b, a]);
            assert.match(said, /first difference outside the signature at file offset/);
        });

        it('refuses a Mach-O whose signature was REMOVED rather than replaced', () => {
            const [b, a] = trees('unsigned');
            // A tree that arrived with the load command gone is not "identical
            // outside the signature" — every byte after the header moved — and
            // reporting it as a shifted diff would be unreadable.
            writeFileSync(join(a, 'Contents', 'MacOS', 'libdemo.dylib'), Buffer.from('not a mach-o at all'));
            const said = compareExpectingFailure([b, a]);
            assert.match(said, /not comparable as Mach-O|bytes changed/);
        });

        it('refuses a non-Mach-O file whose bytes changed', () => {
            const [b, a] = trees('plist');
            writeFileSync(join(a, 'Contents', 'Info.plist'), '<plist><!-- edited --></plist>\n');
            const said = compareExpectingFailure([b, a]);
            assert.match(said, /is not a Mach-O image and its bytes changed/);
        });

        it('refuses a file that appeared, and accepts one that was declared', () => {
            const [b, a] = trees('added');
            mkdirSync(join(a, 'Contents', 'Resources'), { recursive: true });
            writeFileSync(join(a, 'Contents', 'Resources', 'LICENSE'), 'MIT\n');
            const said = compareExpectingFailure([b, a]);
            assert.match(said, /is in the signed tree and not in the tree it was signed from/);
            assert.match(compare([b, a, '--allow-added', 'Contents/Resources/LICENSE']), /1 declared-added/);
        });

        it('accepts a whole declared DIRECTORY, and only that directory', () => {
            // What a bundle seal needs: `codesign` writes into
            // `Contents/_CodeSignature/` and decides which of the five components
            // it writes, so the DIRECTORY is the claim this repository can make
            // (ADR 0040). The negative half is the point — a prefix flag that
            // matched a sibling name would let anything through.
            const [b, a] = trees('added-prefix');
            mkdirSync(join(a, 'Contents', '_CodeSignature'), { recursive: true });
            writeFileSync(join(a, 'Contents', '_CodeSignature', 'CodeResources'), '<plist/>\n');
            writeFileSync(join(a, 'Contents', '_CodeSignature', 'CodeDirectory'), 'blob\n');
            assert.match(compare([b, a, '--allow-added-prefix', 'Contents/_CodeSignature']), /2 declared-added/);
            // `Contents/_CodeSignatureX/` is a DIFFERENT directory, and a prefix
            // compared without its separator would have taken it.
            mkdirSync(join(a, 'Contents', '_CodeSignatureX'), { recursive: true });
            writeFileSync(join(a, 'Contents', '_CodeSignatureX', 'sneak'), 'no\n');
            const said = compareExpectingFailure([b, a, '--allow-added-prefix', 'Contents/_CodeSignature']);
            assert.match(said, /_CodeSignatureX\/sneak: is in the signed tree/);
        });

        it('refuses a file that vanished', () => {
            const [b, a] = trees('removed');
            rmSync(join(a, 'Contents', 'Info.plist'));
            const said = compareExpectingFailure([b, a]);
            assert.match(said, /missing from the signed one/);
        });

        it('refuses a run in which nothing was signed at all — the anti-vacuity floor', () => {
            // THE RED THAT MATTERS MOST. A comparator over a tree nothing touched
            // reports "everything identical" and exits 0, which is the loudest
            // possible instance of this repository's most expensive failure
            // class. `--min-signed` is what stops it, so it is watched failing.
            const [b] = trees('vacuous');
            const said = compareExpectingFailure([b, b, '--min-signed', '1']);
            assert.match(said, /came back signature-only and at least 1 was required/);
        });
    });

    // ── ad-hoc signing, on a host that has codesign ─────────────────────────
    describe('ad-hoc signing a real Mach-O closure', () => {
        it('has codesign, or says the leg proved nothing', () => {
            if (HAS_CODESIGN) return;
            assert.equal(
                REQUIRE_DARWIN || LEGACY_REQUIRE,
                false,
                'GJSIFY_SHIP_SIGNING_REQUIRE_DARWIN_TOOLS=1 was set and `codesign` is not on PATH — this leg was ' +
                    'asked to prove the darwin half and could not run a single assertion of it.',
            );
            console.log('    (no codesign on this host: the darwin half of this suite did not run)');
        });

        it('signs every image, changes nothing else, and codesign verifies the result', async () => {
            if (!HAS_CODESIGN) return;
            const project = scaffoldNodeApp(mkdtempSync(join(tmpDir, 'adhoc-')), {
                extraFiles: Object.fromEntries(
                    FIXTURE_IMAGES.map((leaf) => [`lib/${BINARY}/gi/${leaf}`, `native/${leaf}`]),
                ),
            });
            mkdirSync(join(project, 'native'), { recursive: true });
            const source = join(project, 'native', 'demo.c');
            writeFileSync(source, 'int gjsify_ship_demo(void) { return 42; }\n');
            for (const leaf of FIXTURE_IMAGES) {
                execFileSync('cc', ['-dynamiclib', '-o', join(project, 'native', leaf), source], { stdio: 'pipe' });
            }
            // PRE-SIGNED, and with a marker identifier on one of the two, because
            // the state this leg has to reproduce is the shipped closure's: § A4
            // measured 106 of 106 darwin images already carrying an ad-hoc
            // `LC_CODE_SIGNATURE`, because `install_name_tool` invalidates the
            // original during relocation and the relocator re-signs. A fresh
            // `cc` output would put the pipeline in front of a case that never
            // occurs. The marker also guarantees the re-sign is OBSERVABLE: an
            // ad-hoc signature over an unchanged file is reproducible, so without
            // a differing identifier the new blob can come out byte-identical
            // and `signature-only` would never be reached.
            execFileSync(
                'codesign',
                [
                    '--force',
                    '--sign',
                    '-',
                    '--identifier',
                    'gjsify.pre-stage.marker',
                    join(project, 'native', 'libmarked.dylib'),
                ],
                { stdio: 'pipe' },
            );
            execFileSync('codesign', ['--force', '--sign', '-', join(project, 'native', 'libplain.dylib')], {
                stdio: 'pipe',
            });

            await shipOk(['ship', 'darwin', '--stage', '--skip-build', '--arch', process.arch], project);
            const stage = join(project, 'ship', 'stage');
            const staged = join(stage, `${APP_NAME}.app`);

            // WHAT AN AD-HOC RE-SIGN DOES TO A FILE'S SIZE — the number § A17
            // says the design must not depend on, measured rather than assumed.
            const scratch = join(project, 'size-probe.dylib');
            cpSync(join(staged, 'Contents', 'Resources', 'native', 'libmarked.dylib'), scratch);
            const sizeBefore = statSync(scratch).size;
            execFileSync('codesign', ['--force', '--sign', '-', scratch], { stdio: 'pipe' });
            const sizeAfter = statSync(scratch).size;
            // MEASURED darwin-arm64 / macos-latest, 2026-08-30: 34816 -> 34848,
            // delta +32. So an ad-hoc re-sign is NOT size-preserving, and
            // `readStage`'s size comparison WOULD refuse a stage re-signed in
            // place — § A17's ordering is required, not defensive. Printed and
            // asserted nowhere all the same: the design is correct either way,
            // and an assertion on it would be a claim about codesign's blob
            // layout rather than about this command.
            console.log(
                `    ad-hoc re-sign size: ${sizeBefore} -> ${sizeAfter} bytes (delta ${sizeAfter - sizeBefore})`,
            );

            const packed = await shipOk(
                ['ship', '--from-stage', stage, '--target', 'macos-app', '--sign', '-', '--verbose'],
                project,
            );
            // A FLOOR, not an equality. The two dylibs are what this fixture
            // plants, and `resolveCarriedRuntime` may stage an interpreter
            // beside them when the workspace's `@gjsify/node-runtime-darwin-*`
            // payload happens to be fetched — a number that depends on the
            // runner's state is a number this assertion must not encode.
            const signedLine = /codesign signed (\d+) of \d+ payload file\(s\) as ad-hoc/.exec(packed.stdout);
            assert.ok(signedLine, `no signing line in:\n${packed.stdout}`);
            assert.ok(
                Number(signedLine[1]) >= 2,
                `codesign signed ${signedLine[1]} file(s); the fixture plants two Mach-O images`,
            );

            const artifact = join(project, 'ship', 'out', `${APP_NAME}.app`);
            // APPLE'S OWN READER, on the artifact rather than on the scratch tree:
            // our comparator says the mutation was confined, `codesign --verify`
            // says the signature it made is a valid one. Neither answers the
            // other's question.
            for (const leaf of FIXTURE_IMAGES) {
                execFileSync(
                    'codesign',
                    ['--verify', '--strict', join(artifact, 'Contents', 'Resources', 'native', leaf)],
                    {
                        stdio: 'pipe',
                    },
                );
            }

            // THE ARRIVAL. The format's overlay licence is legitimately NEW in
            // the artifact — it is planned per format and merged in `packOne`,
            // so it is in the artifact and not in the stage — and it is
            // therefore DECLARED rather than tolerated. An undeclared addition
            // is a failure, which is what the first darwin run demonstrated.
            const report = compare([
                staged,
                artifact,
                '--allow-added',
                // WHERE THE OVERLAY ACTUALLY LANDS, measured rather than guessed:
                // `planOverlay` writes `macos-app`'s licence at the format's own
                // prefix-relative destination (`share/licenses/<binary>/LICENSE`)
                // and `place()` then maps `share/` onto `Contents/Resources/`.
                // The first darwin run got this wrong and the comparator named
                // the exact path — the mechanism working, not a fixture detail.
                `Contents/Resources/share/licenses/${BINARY}/LICENSE`,
                // AND THE SEAL. `codesign` on the bundle writes into
                // `Contents/_CodeSignature/` (ADR 0040, Apple TN3126), and WHICH
                // of the five components it writes is its decision — so the
                // DIRECTORY is declared and the file names are not, because the
                // file names are not a claim this repository can make.
                '--allow-added-prefix',
                'Contents/_CodeSignature',
                '--min-signed',
                '1',
            ]);
            // POSITIVE, and the counts are named. `assert.doesNotMatch(…, /problem/)`
            // was the first cut and it is the wrong shape twice over: the summary
            // line says "0 problem(s)" on a clean run, so the assertion failed on
            // a PASS — measured on the darwin leg — and `compare()` already throws
            // on a non-zero exit, so the negative was checking nothing that was
            // not already checked.
            //
            // EVERY FIXTURE IMAGE COMES BACK `signature-only`, BY NAME. Before
            // ADR 0040 only `libmarked` did, and the change is ours rather than
            // codesign's: this fixture pre-signs with a plain `codesign --force
            // --sign -`, and the signer now adds `--options runtime` and
            // `--entitlements`, both of which live in the CODE DIRECTORY — so an
            // image whose previous blob was made without them cannot re-sign to
            // byte-identical. § A21's `--identifier` marker is therefore no longer
            // the only thing guaranteeing an observable difference. MEASURED on
            // darwin-arm64 AND darwin-x64 / macos-26 (2026-09-02), where an
            // expectation of `1 signature-only` went red on both legs.
            //
            // NAMES AND NOT A COUNT, because a count is satisfied by the right
            // total over the wrong file — and because it is the names that carry
            // the regression: drop the hardened runtime from the per-image argv and
            // `libplain`'s line disappears while a total could still add up.
            for (const leaf of FIXTURE_IMAGES) {
                assert.match(
                    report,
                    new RegExp(`signature-only: Contents/Resources/native/${leaf.replace(/\./g, '\\.')}`),
                );
            }
            // THE SEAL, named in the report. `CodeResources` is the one component
            // `codesign` must write for a bundle to read as signed at all, so it is
            // asserted by name; how many others land beside it is codesign's
            // decision (four on macos-26, five in Apple's superset), which is why
            // the declared-added count is not asserted at all — the licence overlay
            // is one of them and the seal is the rest.
            assert.match(report, /added \(declared\): Contents\/_CodeSignature\/CodeResources/);
            // THE SUMMARY: `0 problem(s)` is the assertion that matters — every
            // other file arrived unchanged — and the signature-only total is a
            // FLOOR for the same reason the signed count above is one:
            // `resolveCarriedRuntime` may stage an interpreter beside these two
            // when the workspace's node-runtime payload happens to be fetched, and
            // that image would be re-signed too. An equality here would fail on a
            // runner whose state changed and prove nothing extra when it passed.
            const summary = /(\d+) identical, (\d+) signature-only, (\d+) declared-added, 0 problem\(s\)/.exec(report);
            assert.ok(summary, `no clean summary line in:\n${report}`);
            assert.ok(
                Number(summary[2]) >= FIXTURE_IMAGES.length,
                `${summary[2]} image(s) came back signature-only; the fixture plants ${FIXTURE_IMAGES.length}`,
            );

            // THE SEAL ITSELF, on the artifact rather than in the report: a
            // bundle without `CodeResources` is a bundle `codesign --verify`
            // reads as unsigned, and it is the file ADR 0040 exists to prove
            // survives the payload round trip.
            assert.ok(
                existsSync(join(artifact, 'Contents', '_CodeSignature', 'CodeResources')),
                'the packed .app carries no Contents/_CodeSignature/CodeResources',
            );
            // Apple's own reader on the BUNDLE, which is a different question
            // from the per-image verification above: that one says each dylib's
            // signature is valid, this one says the bundle's seal covers the
            // tree it shipped with.
            execFileSync('codesign', ['--verify', '--strict', artifact], { stdio: 'pipe' });
        });

        it('refuses an identity this host does not hold', async () => {
            // The discriminator for every assertion above: without it, a signing
            // step that had silently become a no-op would leave the whole darwin
            // half green — the comparator would report "all identical" and
            // `codesign --verify` would pass on the signatures the FIXTURE made.
            if (!HAS_CODESIGN) return;
            const project = scaffoldNodeApp(mkdtempSync(join(tmpDir, 'no-identity-')), {
                extraFiles: SYNTHETIC_IMAGE_FILES,
            });
            plantSyntheticImage(project);
            // `--arch arm64` matches the synthetic image's `cputype`, not the host:
            // `assertPayloadMatchesArch` compares the payload with the LABEL, and
            // a label is not a claim about where the stage was assembled.
            await shipOk(['ship', 'darwin', '--stage', '--skip-build', '--arch', 'arm64'], project);
            const said = await shipFailing(
                [
                    'ship',
                    '--from-stage',
                    join(project, 'ship', 'stage'),
                    '--target',
                    'macos-app',
                    '--sign',
                    'Developer ID Application: Nobody At All (ZZZZZZZZZZ)',
                ],
                project,
            );
            assert.match(said, /codesign/);
        });
    });

    // ── the two CONTAINERS, which is ADR 0040's "the next measurement" ───────
    //
    // Everything above proves a bundle seals. Nothing above proves the seal
    // SURVIVES being packed, which is the only question a download has: the seal
    // is `Contents/_CodeSignature/`, four (in Apple's superset five) ordinary 0644
    // files that a zip carries like any other — argued from TN3126 and TN2206 and,
    // until now, not measured. So the two blocks below are the measurement, and
    // each one is a full round trip with a READER that is not us: `ditto -x -k`
    // extracts the archive this tree wrote, `hdiutil attach` mounts the image this
    // tree asked `hdiutil` to write, and `codesign --verify --deep --strict` is
    // Apple's own reader on what came back out.
    describe('the containers around the signed bundle', () => {
        /**
         * Stage a signed payload and pack ONE container format from it.
         *
         * Shared because the three cases differ only in which format they ask for
         * and what they do with the artifact, and because one `ship` run per case
         * is the shape that lets a regression in the SIGNING step and a regression
         * in the CONTAINER step stay apart in the log.
         *
         * A REAL dylib rather than {@link plantSyntheticImage}'s hand-built header:
         * `codesign` reads the image and answers "invalid or unsupported format
         * for signature" for a header this repository assembled, at exit 1 — the
         * synthetic image is for the cases about the IDENTITY, which never reach
         * `codesign` on Linux. `cc` comes with the Command Line Tools that ship
         * `codesign`, and `--arch` names the HOST because the image was built for it.
         */
        async function stageSigned(format, { label = format, displayName, extraFiles = {}, plant = () => {} } = {}) {
            const app = scaffoldNodeApp(mkdtempSync(join(tmpDir, `${label}-`)), {
                extraFiles: { ...SIGNED_FIXTURE_FILES, ...extraFiles },
                ...(displayName === undefined ? {} : { name: displayName }),
            });
            plant(app);
            mkdirSync(join(app, 'native'), { recursive: true });
            writeFileSync(join(app, 'native', 'demo.c'), 'int gjsify_ship_demo(void) { return 42; }\n');
            execFileSync(
                'cc',
                ['-dynamiclib', '-o', join(app, 'native', 'libdemo.dylib'), join(app, 'native', 'demo.c')],
                {
                    stdio: 'pipe',
                },
            );
            for (const name of VERSIONED_DIR_FILES) {
                // The nested one is the point: a flattened staging would have put
                // `loaders.cache` beside the typelib, and the seal rule is about
                // where a DIRECTORY sits, not what it holds.
                const target = join(app, 'native', ...name.split('/'));
                mkdirSync(dirname(target), { recursive: true });
                writeFileSync(target, `payload for ${name}\n`);
            }
            // `--target` on BOTH phases, and that is `readStage`'s rule rather than
            // tidiness: the stage records which formats rendered an overlay, and a
            // `--from-stage` run naming a format the stage never saw is refused —
            // one format's licence/copyright would be missing from the artifact.
            await shipOk(
                ['ship', 'darwin', '--stage', '--skip-build', '--arch', process.arch, '--target', format],
                app,
            );
            const stage = join(app, 'ship', 'stage');
            const packed = await shipOk(
                ['ship', '--from-stage', stage, '--target', format, '--sign', '-', '--verbose'],
                app,
            );
            // Not decorative: a run whose payload held nothing signable seals a
            // bundle over no image at all, and every assertion below would then be
            // about a bundle this fixture never produced.
            const signed = /codesign signed (\d+) of \d+ payload file\(s\) as ad-hoc/.exec(packed.stdout);
            assert.ok(signed, `no signing line in:\n${packed.stdout}`);
            assert.ok(Number(signed[1]) >= 1, `codesign signed ${signed[1]} file(s); the fixture plants one`);
            // The AD-HOC entitlement, read off the plist this run wrote rather than
            // off the log line: it is the difference between a bundle that verifies
            // and one dyld refuses to load its closure from, and it is granted ONLY
            // for `-` (see `SIGNERS.darwin.entitlements`).
            const entitlements = readFileSync(join(app, 'ship', 'signed', `${format}.entitlements.plist`), 'utf-8');
            assert.match(
                entitlements,
                /<key>com\.apple\.security\.cs\.disable-library-validation<\/key>\s*<true\/>/,
                'the ad-hoc identity did not get the entitlement library validation requires',
            );
            return { app, stage, out: join(app, 'ship', 'out'), entitlements };
        }

        /** The one artifact a `--target <format>` run wrote. */
        function onlyArtifact(out, suffix) {
            const found = readdirSync(out).filter((name) => name.endsWith(suffix));
            assert.equal(found.length, 1, `expected exactly one .${suffix} in ${out}, got ${found.join(', ')}`);
            return join(out, found[0]);
        }

        // A NON-ASCII NAME INSIDE THE BUNDLE, the case the ASCII fixture above cannot see.
        // `codesign` seals the BYTES of every name, and the `.dmg` is an HFS+ volume that
        // stores names decomposed (NFD): a bundle sealed with a precomposed name verified
        // out of the zip and failed inside the mounted image ("a sealed resource is
        // missing or invalid / file added / file missing"), which neither `stapler` nor
        // `spctl --context context:primary-signature` on the image can notice. Written
        // with escapes so an editor that normalises on save cannot turn it into ASCII-in-
        // disguise. The display name is non-ASCII too: it names the `.app`, the volume and
        // `CFBundleName`, and the carried interpreter's `Contents/Helpers/<name>`.
        const UMLAUT_NAME = 'Gr\u00f6\u00dfe \u00dcbersicht';
        const UMLAUT_DOC = 'Erkl\u00e4rung.txt';
        const umlaut = {
            displayName: UMLAUT_NAME,
            extraFiles: { [`share/doc/ship-demo/${UMLAUT_DOC}`]: `docs/${UMLAUT_DOC}` },
            plant: (app) => {
                mkdirSync(join(app, 'docs'), { recursive: true });
                writeFileSync(join(app, 'docs', UMLAUT_DOC), 'a name that is not ASCII\n');
            },
        };
        const docDir = (bundle) => join(bundle, 'Contents', 'Resources', 'share', 'doc', 'ship-demo');

        it('a non-ASCII name seals, and the ZIP extraction verifies', async () => {
            if (!HAS_CODESIGN || !HAS_DITTO) return;
            const { out } = await stageSigned('macos-app-zip', { ...umlaut, label: 'macos-app-zip-nfd' });
            const extracted = mkdtempSync(join(tmpDir, 'zip-nfd-'));
            execFileSync('ditto', ['-x', '-k', onlyArtifact(out, '.zip'), extracted], { stdio: 'pipe' });
            const bundle = readdirSync(extracted).find((name) => name.normalize('NFC') === `${UMLAUT_NAME}.app`);
            assert.ok(bundle, `the archive expanded to no "${UMLAUT_NAME}.app": ${readdirSync(extracted)}`);
            assert.ok(
                readdirSync(docDir(join(extracted, bundle))).includes(UMLAUT_DOC.normalize('NFD')),
                'the extracted name is not the NFD form the seal was made over',
            );
            execFileSync('codesign', ['--verify', '--deep', '--strict', join(extracted, bundle)], { stdio: 'pipe' });
        });

        it('a non-ASCII name seals, and the bundle INSIDE the mounted DMG verifies', async () => {
            // The check is on the bundle in the MOUNTED volume, not on a copy unpacked from
            // the image: the copy lands on APFS, which keeps whatever bytes it is handed,
            // and the defect lives in the HFS+ volume's own rewrite.
            if (!HAS_CODESIGN || !HAS_HDIUTIL) return;
            const { out } = await stageSigned('macos-app-dmg', { ...umlaut, label: 'macos-app-dmg-nfd' });
            const dmg = onlyArtifact(out, '.dmg');
            const mount = mkdtempSync(join(tmpDir, 'dmg-nfd-mounted-'));
            try {
                execFileSync('hdiutil', ['attach', dmg, '-nobrowse', '-readonly', '-mountpoint', mount], {
                    stdio: 'pipe',
                });
                const bundle = readdirSync(mount).find((name) => name.normalize('NFC') === `${UMLAUT_NAME}.app`);
                assert.ok(bundle, `the mounted volume holds no "${UMLAUT_NAME}.app": ${readdirSync(mount)}`);
                assert.ok(
                    readdirSync(docDir(join(mount, bundle))).includes(UMLAUT_DOC.normalize('NFD')),
                    'the name inside the mounted volume is not NFD',
                );
                execFileSync('codesign', ['--verify', '--deep', '--strict', '-vvvv', join(mount, bundle)], {
                    stdio: 'pipe',
                });
            } finally {
                try {
                    execFileSync('hdiutil', ['detach', mount], { stdio: 'pipe' });
                } catch {
                    execFileSync('hdiutil', ['detach', '-force', mount], { stdio: 'pipe' });
                }
            }
        });

        it('has every tool the container half needs, or says the leg proved nothing', () => {
            if (!REQUIRE_DARWIN) return;
            const missing = [
                ['codesign', HAS_CODESIGN],
                ['ditto', HAS_DITTO],
                ['hdiutil', HAS_HDIUTIL],
            ]
                .filter(([, present]) => !present)
                .map(([name]) => name);
            assert.deepEqual(
                missing,
                [],
                `GJSIFY_SHIP_SIGNING_REQUIRE_DARWIN_TOOLS=1 was set and ${missing.join(', ')} ${
                    missing.length === 1 ? 'is' : 'are'
                } not on PATH — this leg was asked to prove the darwin half and could not run a single assertion of it.`,
            );
        });

        it('seals a payload whose native tree carries a VERSION-NAMED directory', async () => {
            // THE REGRESSION, and the one case here that is about the LAYOUT rather
            // than about a container. `codesign` scans `Contents/Frameworks` for
            // nested code and reads any directory there whose last dot-separated
            // component parses as a version as a VERSIONED NESTED BUNDLE — which is
            // what `<name>-<version>` means in a framework — and then refuses the
            // seal because it holds no `Contents/Info.plist`. The relocated GTK
            // closure carries three such directories (`girepository-1.0`,
            // `gdk-pixbuf-2.0/2.10.0`, `lib/gstreamer-1.0`), so with the native tree
            // under `Frameworks` `gjsify ship darwin --sign` could not sign ANY real
            // GTK application — at exit 1, with every image already signed.
            //
            // Measured on darwin-arm64 / macOS 27 against the published
            // `@gjsify/gtk-runtime-darwin-arm64`, and the fixture reproduces the
            // shape without the 97 MB: the first version of this case planted only
            // two plain dylibs, which is exactly why the existing darwin leg was
            // green through a defect that made the feature unusable.
            if (!HAS_CODESIGN) return;
            const { out } = await stageSigned('macos-app');
            const artifact = join(out, `${APP_NAME}.app`);
            assert.ok(
                !existsSync(join(artifact, 'Contents', 'Frameworks')),
                'the staged native tree is under Contents/Frameworks, where a version-named directory breaks the seal',
            );
            for (const dir of VERSIONED_DIR_FILES.map((rel) => rel.split('/').slice(0, -1).join('/'))) {
                assert.ok(
                    existsSync(join(artifact, 'Contents', 'Resources', 'native', ...dir.split('/'))),
                    `${dir} did not reach the artifact`,
                );
            }
            execFileSync('codesign', ['--verify', '--deep', '--strict', artifact], { stdio: 'pipe' });
        });

        it('the ZIP carries the seal, and the bundle ditto extracts out of it verifies', async () => {
            // `ditto -x -k`, not `unzip`: Apple's own extractor is the one a user
            // gets, and it is a different implementation from `zip.ts` in both
            // directions. The seal's own four files are named rather than counted,
            // because "the directory arrived" and "the file the reader needs
            // arrived" are different claims.
            if (!HAS_CODESIGN || !HAS_DITTO) return;
            const { out } = await stageSigned('macos-app-zip');
            const zip = onlyArtifact(out, '.zip');
            const extracted = join(tmpDir, `zip-extracted-${pathBasename(zip, '.zip')}`);
            mkdirSync(extracted, { recursive: true });
            execFileSync('ditto', ['-x', '-k', zip, extracted], { stdio: 'pipe' });

            const bundle = join(extracted, `${APP_NAME}.app`);
            assert.ok(existsSync(bundle), `the archive expanded to no ${APP_NAME}.app`);
            // The launcher must keep its mode: `zipinfo -l` is the oracle that reads
            // it, but the failure this guards is the app not STARTING, and only a
            // real extraction can show that. `unzip -Z1` is structurally blind to it.
            assert.ok(
                statSync(join(bundle, 'Contents', 'MacOS', BINARY)).mode & 0o111,
                'the extracted launcher is not executable',
            );
            for (const leaf of ['CodeResources', 'CodeDirectory']) {
                assert.ok(
                    existsSync(join(bundle, 'Contents', '_CodeSignature', leaf)),
                    `${leaf} did not survive the zip — TN3126's "regular files" is where that is decided`,
                );
            }
            // Apple's reader, on what came OUT of the archive rather than on the
            // tree this repository assembled.
            execFileSync('codesign', ['--verify', '--deep', '--strict', bundle], { stdio: 'pipe' });
        });

        it('the DMG mounts READ-ONLY and the bundle inside it verifies', async () => {
            // `-readonly` is the claim, not the default: a mounted image a user can
            // write is not the artifact a user downloads, and mounting without the
            // flag would test a different thing. `-nobrowse` keeps the volume out of
            // the sidebar, so a headless CI run does not leave Finder showing it.
            if (!HAS_CODESIGN || !HAS_HDIUTIL) return;
            const { out } = await stageSigned('macos-app-dmg');
            const dmg = onlyArtifact(out, '.dmg');
            const mount = mkdtempSync(join(tmpDir, 'dmg-mounted-'));
            try {
                execFileSync('hdiutil', ['attach', dmg, '-nobrowse', '-readonly', '-mountpoint', mount], {
                    stdio: 'pipe',
                });
                // READ-ONLY, asserted rather than assumed: `-readonly` on `attach`
                // and the absence of `owners` on the mounted filesystem are two
                // different answers, and the one a user's download has is the
                // second. `realpathSync` because `mount` prints the real path —
                // macOS's `/var` is a symlink to `/private/var`, and this suite's
                // `TMPDIR` is under the first spelling (`node-gi.yml`'s macOS leg
                // documents the same trap where a job asserts a path).
                const mounted = execFileSync('mount', [], { encoding: 'utf-8' });
                const line = mounted.split('\n').find((row) => row.includes(realpathSync(mount)));
                assert.ok(line, `nothing is mounted at ${mount}:\n${mounted}`);
                assert.match(line, /\bread-only\b/, `the image is not mounted read-only: ${line}`);
                assert.match(line, /\bnoowners\b/, `the image is mounted OWNED, which a download never is: ${line}`);
                const bundle = join(mount, `${APP_NAME}.app`);
                assert.ok(existsSync(bundle), `the mounted volume holds no ${APP_NAME}.app`);
                assert.ok(
                    existsSync(join(bundle, 'Contents', '_CodeSignature', 'CodeResources')),
                    'the seal is not in the image',
                );
                execFileSync('codesign', ['--verify', '--deep', '--strict', bundle], { stdio: 'pipe' });
            } finally {
                // ALWAYS, including after an assertion above threw: a mounted volume
                // outlives the process, and the next case's `hdiutil attach` would
                // then find a device name already taken.
                try {
                    execFileSync('hdiutil', ['detach', mount], { stdio: 'pipe' });
                } catch {
                    execFileSync('hdiutil', ['detach', '-force', mount], { stdio: 'pipe' });
                }
            }
        });
    });
});
