// E2E test for the Windows installer — ADR 0024 stage 5, issue #1354 M5.
//
// WHAT M3 LEFT AND THIS CLOSES. `gjsify ship windows` produces a program
// directory and a zip around it. Both are usable, and neither does the three
// things a Windows user expects of an application: land somewhere the machine
// knows about, appear in the Start Menu, and come off again. This adds the third
// row over that layout — `msi` — and every assertion below is about one of those
// three or about the artifact being the same payload as the other two.
//
// WHAT THIS SUITE IS, EXACTLY, AND WHAT IT IS NOT. `wixl` compiles here and
// `msiinfo` reads back, and those are two programs out of ONE package
// (`msitools`). Read as "the artifact was verified", that would be a self-oracle
// — the thing ADR 0024 § A3 names and § A6 designed this format's backends
// around. So the honest split, and the suite is written to it:
//
//   * what runs HERE is a VALIDATION of the authored document. `wixl` is a second
//     implementation of WiX v3's schema: a `.wxs` it refuses is a `.wxs` this tree
//     got wrong, and that failure is loud. Everything the suite then asserts with
//     `msiinfo` is "the compiler put our rows where we said", which is a real
//     question about `utils/ship/msi.ts` and a weak one about the MSI format.
//   * the ORACLE is elsewhere and is two legs. `msiexec` INSTALLS the wixl-built
//     file on `windows-latest` and the leg RUNS the installed launcher, then
//     removes it and asserts nothing is left; and a Linux job reads back, with
//     `msiinfo`, the file WiX v3 built on that runner from the SAME document.
//     Neither is a package agreeing with itself. Both are in
//     `.github/workflows/node-gi.yml`.
//
// A LINUX-GREEN RUN IS NOT EVIDENCE ABOUT WINDOWS. Nothing below installs
// anything. Whether the database Windows Installer receives does what it says is
// the same assertion on another OS, and it is a leg, not a test.
//
// AND EVERY ORACLE CALL IS WATCHED RED. Each green `verify-msi.sh` run has a
// sibling that mutates a COPY of the pair and asserts exit 1 — a file removed from
// the directory, a producer the file does not claim, an architecture it was not
// built for. Without those, a script returning 0 unconditionally would leave this
// whole file green.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runCliSync } from '../mock-registry.mjs';
import { CLI_ENTRY, listFiles, ORACLE, probe, shipExpectingFailure } from '../ship/fixture.mjs';
import { APP_NAME, ARCH, BINARY, installRuntimePackages, scaffoldNodeApp } from '../ship/windows-fixture.mjs';

// Hermetic: never download a GTK closure for a target this suite does not install one for.
process.env.GJSIFY_GTK_RUNTIME_FETCH = '0';
// These suites pack containers around a small fixture on purpose; see assertRuntimeComplete.
process.env.GJSIFY_SHIP_ALLOW_MISSING_RUNTIME = '1';

const MSI_NAME = `${BINARY}-1.2.3-1.${ARCH}.msi`;

/**
 * The two programs `msitools` ships, and they are REQUIRED on Linux rather than
 * probed.
 *
 * `.docker/ci-fedora.Dockerfile` bakes the package, so an absence here is a
 * broken image and not a lean one — and a silent skip would leave every assertion
 * below vacuous, which is `fixture.mjs`'s `probe()` rule for exactly this family.
 */
const READERS = ['wixl', 'msiinfo', 'msiextract', 'msibuild'];

function oracle(args, opts) {
    return execFileSync('bash', [join(ORACLE, 'verify-msi.sh'), ...args], { encoding: 'utf-8', ...opts });
}

/** Run the oracle from a working directory, the way the CI leg does. */
function oracleFrom(cwd, args) {
    return execFileSync('bash', [join(ORACLE, 'verify-msi.sh'), ...args], { encoding: 'utf-8', cwd });
}

/**
 * Run the oracle expecting a refusal, and return everything it said.
 *
 * `stdio` IS NAMED, and that is not tidiness. `verify-msi.sh`'s `fail` writes its
 * `::error` workflow command to stderr, and `execFileSync` given no `stdio` of its
 * own re-emits a captured stderr on the PARENT's. The runner reads workflow
 * commands off stderr exactly as it does off stdout, so every refusal this suite
 * ASKS for would annotate a job that passed. Naming the streams keeps the message
 * on `error.stderr`, which is where the assertions read it from anyway.
 */
function oracleExpectingFailure(args, opts) {
    try {
        oracle(args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts });
    } catch (error) {
        assert.equal(error.status, 1, `verify-msi.sh must exit 1, not ${error.status}`);
        return `${error.stdout ?? ''}${error.stderr ?? ''}`;
    }
    return assert.fail(`expected verify-msi.sh to refuse ${args.join(' ')}`);
}

/**
 * One table out of the database, as rows of columns.
 *
 * `msiinfo export` writes the MSI **IDT** text format, whose terminator is CRLF by
 * specification. The `\r` therefore lands on the LAST column of every row, which
 * makes a comparison between two tables fail on rows that agree — the defect this
 * suite's first run found in `verify-msi.sh`. Three header lines come first: the
 * column names, the column types, and a `<table>\t<key columns>` line.
 */
/**
 * Where `msiinfo export` runs, and it is not the suite's cwd for a measured
 * reason: exporting a table with a BINARY column (`Icon`) writes that column's
 * data to `<Table>/<name>` in the current directory — the IDT format's own
 * convention — so `table(msi, 'Icon')` run from the repository root left an
 * `Icon/Icon.i_ship_demo.exe_….exe` there. `verify-msi.sh` runs its exports from
 * a scratch directory for the same reason.
 */
const EXPORT_SCRATCH = mkdtempSync(join(tmpdir(), 'gjsify-e2e-ship-msi-export-'));
process.on('exit', () => rmSync(EXPORT_SCRATCH, { recursive: true, force: true }));

/** The column names of one table — the first IDT header line. */
function columns(msi, name) {
    return execFileSync('msiinfo', ['export', msi, name], { encoding: 'utf-8', cwd: EXPORT_SCRATCH })
        .replace(/\r/g, '')
        .split('\n')[0]
        .split('\t');
}

function table(msi, name) {
    return execFileSync('msiinfo', ['export', msi, name], { encoding: 'utf-8', cwd: EXPORT_SCRATCH })
        .replace(/\r/g, '')
        .split('\n')
        .slice(3)
        .filter((line) => line.trim().length > 0)
        .map((line) => line.split('\t'));
}

// The same explicit budget its sibling carries. Six full `gjsify ship` runs
// here (2.4 s on this workstation), and a suite that hangs instead of failing
// would be reported by the SHARD's 60-minute timeout — which names the shard,
// not the suite.
describe('CLI ship Windows installer E2E', { timeout: 10 * 60 * 1000 }, () => {
    let tmpDir;
    let projectDir;
    let programDir;
    let msi;
    let wxs;

    before(() => {
        if (!existsSync(CLI_ENTRY)) throw new Error(`CLI entry not built: ${CLI_ENTRY}`);
        for (const tool of READERS) {
            if (!probe(tool) && process.platform === 'linux') {
                throw new Error(
                    `${tool} is not on PATH. It is how this suite builds and reads the artifact, so skipping ` +
                        'it would make every assertion behind it vacuous. `msitools` is baked into ' +
                        '.docker/ci-fedora.Dockerfile.',
                );
            }
        }
        tmpDir = mkdtempSync(join(tmpdir(), 'gjsify-e2e-ship-msi-'));
        projectDir = installRuntimePackages(scaffoldNodeApp(join(tmpDir, 'app')));
        // BOTH ROWS, in one run. `windows-dir` is what the installer is compared
        // against — the whole point of the format is that it carries the same tree
        // — so asking for only `msi` would leave nothing to compare with.
        runCliSync(CLI_ENTRY, ['ship', 'windows', '--skip-build', '--arch', ARCH, '--target', 'windows-dir,msi'], {
            cwd: projectDir,
        });
        programDir = join(projectDir, 'ship', 'out', APP_NAME);
        msi = join(projectDir, 'ship', 'out', MSI_NAME);
        wxs = join(projectDir, 'ship', 'msi', `${BINARY}.wxs`);
    });

    after(() => {
        if (!process.env.GJSIFY_E2E_KEEP_TEMP) rmSync(tmpDir, { recursive: true, force: true });
    });

    // ── the artifact exists and a second implementation accepted our document ──

    it('compiles the authored .wxs into a single-file installer', () => {
        // `wixl` exiting 0 IS the assertion here, and it is not ours: a document
        // with an illegal identifier, a duplicate row or an unknown element is
        // refused by it, and this run is the first thing that would notice.
        assert.ok(existsSync(msi), `${MSI_NAME} was not produced`);
        assert.ok(statSync(msi).size > 0);
        // The Compound File Binary magic. A `.msi` is a CFB container, and the
        // first eight bytes are what every reader dispatches on.
        assert.deepEqual([...readFileSync(msi).subarray(0, 8)], [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    });

    it('keeps the .wxs it compiled, because that is the file a bug report carries', () => {
        // Not a temporary: it is the one artifact of this milestone a human can
        // read, and the Windows leg compiles this same file a SECOND time with WiX.
        assert.ok(existsSync(wxs));
        const text = readFileSync(wxs, 'utf-8');
        assert.match(text, /xmlns="http:\/\/schemas\.microsoft\.com\/wix\/2006\/wi"/);
        assert.match(text, /<MajorUpgrade /);
    });

    // ── read back, row by row ─────────────────────────────────────────────────

    it('reads the whole installer back and rebuilds the payload out of its cabinet', () => {
        const out = oracle([msi, programDir, 'msitools']);
        // Printed by the oracle from what it parsed, not restated here.
        assert.match(out, /round-tripped byte for byte out of the embedded cabinet/);
        assert.match(out, new RegExp(`INSTALLDIR = ProgramFiles64Folder\\\\${APP_NAME}`));
    });

    it('carries one component per file, each with its own GUID', () => {
        const files = table(msi, 'File');
        const components = table(msi, 'Component');
        const onDisk = listFiles(programDir);
        assert.equal(files.length, onDisk.length);
        // The opt-in "add to PATH" component carries an Environment row, not a file.
        const fileComponents = components.filter((row) => row[0] !== 'AddToPathComponent');
        assert.equal(fileComponents.length, onDisk.length);
        // Reference counting keys on the component id, so a shared GUID makes one
        // uninstall strand another product's files.
        const guids = new Set(components.map((row) => row[1]));
        assert.equal(guids.size, components.length);
    });

    it('is DETERMINISTIC: the same project packs to the same product and component codes', () => {
        // `Product Id="*"` is what WiX documents and it would give every rebuild a
        // different ProductCode — an artifact that cannot be compared with the one
        // published yesterday, and an upgrade path that changes for no reason.
        const first = table(msi, 'Property').find((row) => row[0] === 'ProductCode');
        const firstComponents = table(msi, 'Component').map((row) => `${row[0]}\t${row[1]}`);
        const again = join(tmpDir, 'again');
        cpSync(projectDir, again, { recursive: true });
        rmSync(join(again, 'ship'), { recursive: true, force: true });
        runCliSync(CLI_ENTRY, ['ship', 'windows', '--skip-build', '--arch', ARCH, '--target', 'msi'], { cwd: again });
        const second = table(join(again, 'ship', 'out', MSI_NAME), 'Property').find((row) => row[0] === 'ProductCode');
        assert.deepEqual(second, first);
        assert.deepEqual(
            table(join(again, 'ship', 'out', MSI_NAME), 'Component').map((row) => `${row[0]}\t${row[1]}`),
            firstComponents,
        );
    });

    it('moves the ProductCode with the version and holds the UpgradeCode still', () => {
        // The upgrade story, read off two real databases rather than off the
        // deriving function. A moving UpgradeCode leaves the old version installed
        // beside the new one; a still ProductCode makes the upgrade a no-op.
        const bumped = join(tmpDir, 'bumped');
        cpSync(projectDir, bumped, { recursive: true });
        rmSync(join(bumped, 'ship'), { recursive: true, force: true });
        const pkg = JSON.parse(readFileSync(join(bumped, 'package.json'), 'utf-8'));
        pkg.version = '1.3.0';
        writeFileSync(join(bumped, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
        runCliSync(CLI_ENTRY, ['ship', 'windows', '--skip-build', '--arch', ARCH, '--target', 'msi'], { cwd: bumped });
        const next = join(bumped, 'ship', 'out', `${BINARY}-1.3.0-1.${ARCH}.msi`);
        const prop = (file, key) => (table(file, 'Property').find((row) => row[0] === key) ?? [])[1];
        assert.equal(prop(next, 'UpgradeCode'), prop(msi, 'UpgradeCode'));
        assert.notEqual(prop(next, 'ProductCode'), prop(msi, 'ProductCode'));
        assert.equal(prop(next, 'ProductVersion'), '1.3.0');
    });

    it('gives the user exactly one Start-Menu entry, on the GUI launcher’s component', () => {
        const shortcuts = table(msi, 'Shortcut');
        assert.equal(shortcuts.length, 1);
        const [, directory, name, component] = shortcuts[0];
        assert.equal(directory, 'ProgramMenuFolder');
        assert.equal(name, APP_NAME);
        // ON THE `.exe`, NOT THE `.cmd` (ADR 0040). A Start-Menu shortcut to a
        // batch file starts `cmd.exe`, which is a console-subsystem image whatever
        // the interpreter is, so Windows allocates a console and a black window
        // sits behind the app for its whole life — ADR 0024 § M3's defect, on the
        // one copy an installer produces. The rule this asserts is unchanged: the
        // component the shortcut hangs on must be the component of the file it
        // TARGETS, so the two are installed and removed together. Read through the
        // File table rather than by naming the id, which is a hash.
        const files = table(msi, 'File');
        const guiRow = files.find((row) => row[2] === `${BINARY}.exe`);
        assert.ok(guiRow, 'the installer carries no GUI launcher row');
        assert.equal(component, guiRow[1]);
        // AND THE NEGATIVE HALF, which is what keeps the line above a measurement
        // rather than a spelling. The `.cmd` is still installed and must be — the
        // stub runs it, and every environment decision lives there — so "the
        // shortcut is on the `.exe`" and "the `.cmd` is absent" are different
        // claims, and only the first one is wanted. Point the shortcut back at the
        // batch launcher and both this and the equality above go red.
        const batchRow = files.find((row) => row[2] === `${BINARY}.cmd`);
        assert.ok(batchRow, 'the installer dropped the batch launcher the stub runs');
        assert.notEqual(component, batchRow[1]);
    });

    it('names the launcher as the icon the shortcut and Add/Remove Programs show', () => {
        // THE HALF THE EMBEDDED ICON CANNOT REACH. The `.exe` carries the pixels
        // in its resource directory, and Explorer reads them there; an ADVERTISED
        // shortcut shows the Icon table's icon (its target is a descriptor until
        // the feature resolves), and Add/Remove Programs shows ARPPRODUCTICON or
        // nothing. Both name one Icon row whose binary IS the launcher — read here
        // through the tables, and byte-compared by `verify-msi.sh` against the
        // file in the program directory.
        const icons = table(msi, 'Icon');
        assert.equal(icons.length, 1, 'the installer names no icon, or several');
        const [iconId] = icons[0];
        assert.ok(iconId.endsWith('.exe'), `the Icon row ${iconId} is not typed as an executable`);
        // BY NAME out of the header line: `Icon_` is the ninth column of the
        // Shortcut table, after Target (the feature, for an advertised shortcut),
        // and reading it by position is how the oracle's first cut accused a
        // correct installer.
        const iconColumn = columns(msi, 'Shortcut').indexOf('Icon_');
        assert.ok(iconColumn > 0, 'the Shortcut table has no Icon_ column');
        const [shortcut] = table(msi, 'Shortcut');
        assert.equal(shortcut[iconColumn], iconId, "the shortcut's Icon_ does not name the Icon row");
        const arp = table(msi, 'Property').find((row) => row[0] === 'ARPPRODUCTICON');
        assert.ok(arp, 'no ARPPRODUCTICON property — Add/Remove Programs would show no icon');
        assert.equal(arp[1], iconId);
        const out = oracle([msi, programDir, 'msitools']);
        assert.match(
            out,
            new RegExp(
                `1 Start-Menu shortcut with icon ${iconId.replace(/\./g, '\\.')} \\(\\d+ bytes, the launcher\\)`,
            ),
        );
    });

    // THE MUTATION IS AN INSTRUMENT, AND IT IS NOT A NEUTRAL ONE. libmsi's
    // `DELETE` walks `i = 0 … rows-1` calling `delete_row(i)` on a table that
    // shrinks under each call (`libmsi/delete.c`), so an unqualified
    // ``DELETE FROM `T` `` removes every SECOND row and leaves the rest standing:
    // measured with msitools 0.106.58 on this installer, `Directory` 40 → 20,
    // `File` 27 → 13, `Component` 27 → 13, `Property` 10 → 5. The Icon arm is
    // correct only because that table holds exactly one row — `emptied` states
    // that here instead of leaving it to a coincidence with the case above.
    //
    // THE ARPPRODUCTICON ARM THEREFORE DOES NOT DELETE. The state the oracle
    // names is `ARPPRODUCTICON is ""` — an empty VALUE — and an `UPDATE` writes
    // exactly that while moving no row count anywhere in the database. Its
    // `DELETE` predecessor is what ran when this arm failed on `E2E 2/4`,
    // 2026-09-13, with `there is no INSTALLDIR row`: an accusation about the
    // Directory table for a mutation aimed at Property. That run was never
    // reproduced — 1,480 mutate-and-read cycles in the same CI image and the same
    // msitools build, none of them losing a Directory row — so the DELETE is
    // retired as the one step in the arm that CAN move a row count, not as a
    // proven cause.
    //
    // Either way the copy is read back against the original before the oracle
    // sees it: an instrument that damaged a second table is otherwise reported by
    // the oracle as a defect in the installer.
    const ORACLE_TABLES = ['File', 'Component', 'FeatureComponents', 'Directory', 'Shortcut', 'Icon', 'Property'];

    for (const [what, sql, emptied, expected] of [
        ['an installer whose Icon table is empty', 'DELETE FROM `Icon`', 'Icon', /the Icon table has 0 row\(s\)/],
        [
            'a shortcut whose Icon_ names nothing',
            "UPDATE `Shortcut` SET `Icon_` = ''",
            null,
            /the shortcut's Icon_ column is ""/,
        ],
        [
            'an ARPPRODUCTICON that names nothing',
            "UPDATE `Property` SET `Value` = '' WHERE `Property` = 'ARPPRODUCTICON'",
            null,
            /ARPPRODUCTICON is ""/,
        ],
    ]) {
        it(`RED: the oracle refuses ${what}`, () => {
            // A COPY of the database, mutated through `msibuild -q` — the same
            // package's SQL, which is the one route to a row change without
            // recompiling — and the program directory untouched, so every other
            // check keeps passing and only the icon chain can be what reds.
            const copy = join(tmpDir, `red-msi-${createHash('sha256').update(what).digest('hex').slice(0, 8)}.msi`);
            cpSync(msi, copy);
            execFileSync('msibuild', [copy, '-q', sql], { encoding: 'utf-8' });
            if (emptied) {
                assert.equal(table(copy, emptied).length, 0, `the mutation left rows in the ${emptied} table`);
            }
            for (const name of ORACLE_TABLES) {
                if (name === emptied) continue;
                assert.equal(
                    table(copy, name).length,
                    table(msi, name).length,
                    `msibuild also changed the ${name} table — the mutation is the instrument here, not the subject, ` +
                        'so what the oracle says next would be about the instrument',
                );
            }
            const failure = oracleExpectingFailure([copy, programDir, 'msitools']);
            assert.match(failure, expected);
        });
    }

    it('RED: refuses a Component table the parser matched no rows in', () => {
        // THE GAP THE MUTATIONS ABOVE CANNOT REACH. `msibuild -q "DELETE FROM
        // \`Component\`"` only thins the table (libmsi's shrinking-index DELETE),
        // and an ENTIRELY empty export is already caught by `idt()`'s own
        // three-header-lines floor — so neither route exercises the shape this
        // case is about: a Component table whose export comes back with MORE than
        // three lines (idt()'s floor sees rows and says nothing), but where the
        // data line no longer carries the six tab-separated fields the parser
        // requires. That is a `msiinfo` output change, or a corrupted export, and
        // it is exactly the parse `wc -l <<<"$COMPONENT_ROWS"` used to read as ONE
        // row rather than zero, provided the installer packs a single file. A
        // stub keeps the real header lines (`sed -n '1,3p'`, never `head` — see
        // the CRLF/EPIPE comment above `idt()`) and replaces the row with one that
        // has two fields instead of six.
        const stub = join(tmpDir, 'reader-stub-component-shape');
        mkdirSync(stub, { recursive: true });
        const realMsiinfo = execFileSync('bash', ['-c', 'command -v msiinfo'], { encoding: 'utf-8' }).trim();
        writeFileSync(
            join(stub, 'msiinfo'),
            '#!/usr/bin/env bash\n' +
                'if [ "$1" = export ] && [ "$3" = Component ]; then\n' +
                `    ${JSON.stringify(realMsiinfo)} "$@" | sed -n '1,3p'\n` +
                '    printf "malformed\\tonly-two-fields\\r\\n"\n' +
                '    exit 0\n' +
                'fi\n' +
                `exec ${JSON.stringify(realMsiinfo)} "$@"\n`,
            { mode: 0o755 },
        );
        const failure = oracleExpectingFailure([msi, programDir, 'msitools'], {
            env: { ...process.env, PATH: `${stub}:${process.env.PATH}` },
        });
        assert.match(failure, /the installer has no component rows at all/);
    });

    it('installs under ProgramFiles64Folder as the directory the zip also expands to', () => {
        const directories = table(msi, 'Directory');
        const installDir = directories.find((row) => row[0] === 'INSTALLDIR');
        assert.ok(installDir);
        assert.equal(installDir[1], 'ProgramFiles64Folder');
        assert.equal(installDir[2].split('|').pop(), APP_NAME);
        // No publisher level: the installed tree IS the tree `windows-dir-zip`
        // expands to, which is what lets the two artifacts be compared at all.
        assert.equal(
            directories.filter((row) => row[1] === 'ProgramFiles64Folder').length,
            1,
            'something else hangs directly off the program files directory',
        );
    });

    it('shows the publisher without an email address in it', () => {
        // `PackSettings.maintainer` is `Name <email>` because that is what
        // `Maintainer:`/`Packager:` want. Add/Remove Programs prints Manufacturer
        // to a human, and an address there reads as a mistake.
        const manufacturer = table(msi, 'Property').find((row) => row[0] === 'Manufacturer');
        assert.equal(manufacturer[1], 'Example Dev');
    });

    // ── the refusals ──────────────────────────────────────────────────────────

    it('REFUSES a prerelease version rather than truncating it into a collision', () => {
        const pre = join(tmpDir, 'prerelease');
        cpSync(projectDir, pre, { recursive: true });
        rmSync(join(pre, 'ship'), { recursive: true, force: true });
        const pkg = JSON.parse(readFileSync(join(pre, 'package.json'), 'utf-8'));
        pkg.version = '1.2.0-rc.1';
        writeFileSync(join(pre, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
        const out = shipExpectingFailure(['ship', 'windows', '--skip-build', '--arch', ARCH, '--target', 'msi'], pre);
        assert.match(out, /ProductVersion/);
        assert.match(out, /gjsify\.ship\.version/);
    });

    it('refuses to pack an msi for the linux layout', () => {
        // The row wraps `win32`, and `gjsify ship linux --target msi` is a mistake
        // worth naming rather than dropping.
        const out = shipExpectingFailure(['ship', 'linux', '--skip-build', '--target', 'msi'], projectDir);
        assert.match(out, /msi wraps the win32 layout/);
        // …and names the one-word replacement, which is the difference between a
        // refusal and a dead end.
        assert.match(out, /gjsify ship windows --target msi/);
    });

    it('packs the installer in a SECOND run, beside what the first produced', () => {
        // The shape `node-gi.yml`'s assemble job uses, and it is a shape rather
        // than a convenience: `msi` is the only format over this layout that needs
        // a tool, and `assertToolsInstalled` refuses BEFORE anything is packed — so
        // one `--target windows-dir,windows-dir-zip,msi` on a host without a
        // compiler produces no program DIRECTORY either, and the leg that only
        // wanted the directory fails on a missing MSI compiler. Two runs is what
        // makes those two failures separable, and it only works because `ship/out/`
        // is not wiped between them.
        const twice = join(tmpDir, 'twice');
        cpSync(projectDir, twice, { recursive: true });
        rmSync(join(twice, 'ship'), { recursive: true, force: true });
        runCliSync(CLI_ENTRY, ['ship', 'windows', '--skip-build', '--arch', ARCH], { cwd: twice });
        runCliSync(CLI_ENTRY, ['ship', 'windows', '--skip-build', '--arch', ARCH, '--target', 'msi'], { cwd: twice });
        const out = join(twice, 'ship', 'out');
        assert.ok(existsSync(join(out, MSI_NAME)), 'the second run produced no installer');
        assert.ok(existsSync(join(out, APP_NAME)), 'the second run removed the first run\u2019s directory');
        assert.ok(existsSync(join(out, `${BINARY}-1.2.3-1.windows.${ARCH}.zip`)), 'the second run removed the zip');
        // And the installer the second run built describes the directory the first
        // one did — which is the claim the CI leg's oracle call depends on.
        oracle([join(out, MSI_NAME), join(out, APP_NAME), 'msitools']);
    });

    it('keeps the installer OUT of a bare `gjsify ship windows`', () => {
        // `defaultFormatIds` filters on `finishOn === 'any'`, and this row is
        // `['linux', 'win32']`. A bare run must not start demanding a compiler of
        // every project that ever packaged a program directory.
        const bare = join(tmpDir, 'bare');
        cpSync(projectDir, bare, { recursive: true });
        rmSync(join(bare, 'ship'), { recursive: true, force: true });
        runCliSync(CLI_ENTRY, ['ship', 'windows', '--skip-build', '--arch', ARCH], { cwd: bare });
        assert.ok(!existsSync(join(bare, 'ship', 'out', MSI_NAME)), 'a bare run produced an installer');
        assert.ok(existsSync(join(bare, 'ship', 'out', APP_NAME)), 'a bare run produced no program directory');
    });

    // ── the oracle, watched red ───────────────────────────────────────────────

    it('reads the artifact back through RELATIVE paths, which is how CI calls it', () => {
        // THE CALL SHAPE THAT BROKE, and every case in this file used the other
        // one. `node-gi.yml` runs the script from the project directory with
        // `ship/out/…`; the byte round trip `cd`s into a temp directory to extract,
        // so a caller-relative path stopped resolving there. `msiextract` then
        // printed a WARNING, wrote nothing and RETURNED 0 — so `set -e` did not
        // catch it and the first `cmp` failed instead, blaming the cabinet for a
        // defect in the reader. Absolute paths hid the whole class.
        const out = oracleFrom(projectDir, [join('ship', 'out', MSI_NAME), join('ship', 'out', APP_NAME), 'msitools']);
        assert.match(out, /round-tripped byte for byte out of the embedded cabinet/);
    });

    it('refuses to report on an extraction that produced nothing', () => {
        // The second half of the same incident, and the one worth a check of its
        // own: `msiextract` is a reader whose EXIT CODE is not an answer. Measured
        // on this machine — `msiextract does-not-exist.msi` exits 0, writes no file
        // and prints only a WARNING.
        const probe = execFileSync(
            'bash',
            ['-c', 'cd "$(mktemp -d)" && msiextract nope.msi >/dev/null 2>&1; echo "exit=$?"; ls | wc -l'],
            { encoding: 'utf-8' },
        );
        assert.match(probe, /exit=0/, 'msiextract now fails loudly — simplify the guard in verify-msi.sh');
        assert.match(probe, /^0$/m, 'msiextract wrote something for a file that does not exist');
        // So the script must check what it WROTE. Pointed at a directory whose name
        // the database does not carry, the extraction lands elsewhere and the guard
        // has to say so rather than letting `cmp` blame the cabinet.
        const wrongName = join(tmpDir, 'wrong-name', 'Not Ship Demo');
        cpSync(programDir, wrongName, { recursive: true });
        const failure = oracleExpectingFailure([msi, wrongName, 'msitools']);
        assert.match(failure, /INSTALLDIR is named/);
    });

    it('blames the READER, not the installer, when an export comes back empty', () => {
        // THE INCIDENT, REPRODUCED — `E2E 1/4` on `main`, 2026-09-08: a
        // `msiinfo export Directory` returned exit 0 without the table it had just
        // listed, and the script reported "there is no INSTALLDIR row" about a file
        // that has one, in a run where four other cases read that row out of it.
        // The mechanism behind the empty export is unexplained; that the
        // MISATTRIBUTION is a defect in this script is not, and this is what says
        // so. A wrapper forwards every msiinfo call to the real one except that
        // one, which is the smallest reproduction of what was observed.
        //
        // The discriminator is the second assertion. Remove `idt`'s header guard
        // and the script still exits 1 here — on the sentence about the artifact.
        const stub = join(tmpDir, 'reader-stub');
        mkdirSync(stub, { recursive: true });
        const realMsiinfo = execFileSync('bash', ['-c', 'command -v msiinfo'], { encoding: 'utf-8' }).trim();
        writeFileSync(
            join(stub, 'msiinfo'),
            '#!/usr/bin/env bash\n' +
                'if [ "$1" = export ] && [ "$3" = Directory ]; then exit 0; fi\n' +
                `exec ${JSON.stringify(realMsiinfo)} "$@"\n`,
            { mode: 0o755 },
        );
        const failure = oracleExpectingFailure([msi, programDir, 'msitools'], {
            env: { ...process.env, PATH: `${stub}:${process.env.PATH}` },
        });
        assert.match(failure, /msiinfo export Directory returned 0 usable line\(s\)/);
        assert.doesNotMatch(failure, /there is no INSTALLDIR row/);
    });

    it('blames the READER when a table comes back with its headers and no rows', () => {
        // THE OTHER HALF OF THE SAME MISATTRIBUTION, and the half the stub above
        // cannot reach. libmsi does not answer a stream it failed to open with
        // nothing — it answers with an EMPTY TABLE at exit 0 ("if we can't read
        // the table, just assume that it's empty", `libmsi/table.c`, whose return
        // value the caller then ignores), and an empty table still exports its
        // three IDT header lines. Measured: ``msibuild x.msi -q 'DELETE FROM
        // `Directory`' `` then `msiinfo export x.msi Directory` → 3 usable lines,
        // exit 0. Three is exactly what the header floor was written to ALLOW, so
        // the guard added after the first incident could not see the second one:
        // `E2E 2/4`, 2026-09-13, read a lost Directory table as an installer with
        // no INSTALLDIR row.
        const stub = join(tmpDir, 'reader-stub-headers');
        mkdirSync(stub, { recursive: true });
        const realMsiinfo = execFileSync('bash', ['-c', 'command -v msiinfo'], { encoding: 'utf-8' }).trim();
        writeFileSync(
            join(stub, 'msiinfo'),
            '#!/usr/bin/env bash\n' +
                // `sed -n 1,3p` and never `head -3`: `head` closes the pipe, and
                // msiinfo reports that EPIPE as an internal error — a different
                // fault from the silent one this case is about.
                'if [ "$1" = export ] && [ "$3" = Directory ]; then\n' +
                `    ${JSON.stringify(realMsiinfo)} "$@" | sed -n '1,3p'\n` +
                '    exit 0\n' +
                'fi\n' +
                `exec ${JSON.stringify(realMsiinfo)} "$@"\n`,
            { mode: 0o755 },
        );
        const failure = oracleExpectingFailure([msi, programDir, 'msitools'], {
            env: { ...process.env, PATH: `${stub}:${process.env.PATH}` },
        });
        assert.match(failure, /returned the three IDT header lines and no rows/);
        assert.doesNotMatch(failure, /there is no INSTALLDIR row/);
    });

    /**
     * A msiinfo that drops the INSTALLDIR row from the Directory exports `drop`
     * selects by call number — the third shape of the same misread, `E2E 4/4`,
     * 2026-10-31: rows present, the one row looked for missing, on a file the
     * next case read it from.
     */
    function droppingReader(name, drop) {
        const stub = join(tmpDir, name);
        mkdirSync(stub, { recursive: true });
        const realMsiinfo = execFileSync('bash', ['-c', 'command -v msiinfo'], { encoding: 'utf-8' }).trim();
        writeFileSync(
            join(stub, 'msiinfo'),
            '#!/usr/bin/env bash\n' +
                'if [ "$1" = export ] && [ "$3" = Directory ]; then\n' +
                `    n=$(( $(cat ${JSON.stringify(join(stub, 'calls'))} 2>/dev/null || echo 0) + 1 ))\n` +
                `    echo "$n" > ${JSON.stringify(join(stub, 'calls'))}\n` +
                `    if ${drop}; then ${JSON.stringify(realMsiinfo)} "$@" | grep -v '^INSTALLDIR\t'; exit 0; fi\n` +
                'fi\n' +
                `exec ${JSON.stringify(realMsiinfo)} "$@"\n`,
            { mode: 0o755 },
        );
        return { ...process.env, PATH: `${stub}:${process.env.PATH}` };
    }

    it('re-reads a table and keeps the answer two reads agree on', () => {
        // The discriminator: with one read per table the oracle exits 1 here on
        // "there is no INSTALLDIR row" — the accusation the incident made.
        const env = droppingReader('reader-stub-once', '[ "$n" = 1 ]');
        const out = oracle([msi, programDir, 'msitools'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
        assert.match(out, /1 Start-Menu shortcut with icon/);
    });

    it('blames the READER when its reads of one table never agree', () => {
        const env = droppingReader('reader-stub-flip', '[ $((n % 2)) = 1 ]');
        const failure = oracleExpectingFailure([msi, programDir, 'msitools'], { env });
        assert.match(failure, /msiinfo export Directory did not answer the same twice in a row/);
        assert.doesNotMatch(failure, /there is no INSTALLDIR row/);
    });

    it('finds INSTALLDIR in a Directory table larger than one pipe buffer', () => {
        // THE CAUSE OF "there is no INSTALLDIR row" on installers that have one
        // (`E2E 4/4`, 2026-12-08, run 48165831088, and the incidents the reader
        // was blamed for before it). The check read `printf … | grep -q`: grep
        // exits at the match, printf dies of SIGPIPE on its next write, and
        // pipefail fails the pipeline — a found row reported as missing. A real
        // payload's table crosses one stdio flush only sometimes; ~500 KB of rows
        // AFTER the real ones makes the race certain, so the pipe form fails this
        // case every time and the here-string never.
        const stub = join(tmpDir, 'reader-stub-large-directory');
        mkdirSync(stub, { recursive: true });
        const realMsiinfo = execFileSync('bash', ['-c', 'command -v msiinfo'], { encoding: 'utf-8' }).trim();
        writeFileSync(
            join(stub, 'msiinfo'),
            '#!/usr/bin/env bash\n' +
                'if [ "$1" = export ] && [ "$3" = Directory ]; then\n' +
                `    ${JSON.stringify(realMsiinfo)} "$@" || exit\n` +
                "    seq -f 'PAD%06g\tINSTALLDIR\tpad\r' 1 20000\n" +
                '    exit 0\n' +
                'fi\n' +
                `exec ${JSON.stringify(realMsiinfo)} "$@"\n`,
            { mode: 0o755 },
        );
        const out = oracle([msi, programDir, 'msitools'], {
            env: { ...process.env, PATH: `${stub}:${process.env.PATH}` },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        assert.match(out, /INSTALLDIR = ProgramFiles64Folder/);
    });

    it('the oracle refuses a producer the file does not claim', () => {
        // The third argument is what makes this script something other than
        // msitools reading msitools. If it did not compare, the cross-read job
        // would be green against the wrong artifact.
        const out = oracleExpectingFailure([msi, programDir, 'Windows Installer XML']);
        assert.match(out, /msitools/);
    });

    it('the oracle refuses to read a file written by the package doing the reading', () => {
        // The NEGATIVE form, which is what the cross-family read on Linux uses.
        // Pointed at the wixl-built file it must say so.
        const out = oracleExpectingFailure([msi, programDir, '!msitools']);
        assert.match(out, /self-oracle/);
    });

    it('the oracle refuses an installer and a directory that disagree', () => {
        // The copy keeps the program directory's NAME: `INSTALLDIR`'s
        // `DefaultDir` is compared against `basename`, so a copy called anything
        // else reds on that check instead and this case would prove nothing about
        // the file count it is written for.
        const short = join(tmpDir, 'short', APP_NAME);
        cpSync(programDir, short, { recursive: true });
        rmSync(join(short, 'app', 'app.node.mjs'));
        const out = oracleExpectingFailure([msi, short, 'msitools']);
        assert.match(out, /file row/);
    });

    it('the oracle refuses an installer whose cabinet holds different bytes', () => {
        const tampered = join(tmpDir, 'tampered', APP_NAME);
        cpSync(programDir, tampered, { recursive: true });
        writeFileSync(join(tampered, `${BINARY}.cmd`), 'not what was packed\r\n');
        const out = oracleExpectingFailure([msi, tampered, 'msitools']);
        assert.match(out, new RegExp(`${BINARY}\\.cmd differs`));
    });

    it('the oracle ACCEPTS a database its own package did not write', () => {
        // THE BRANCH `windows-msi-crossread` DEPENDS ON, and until this case it had
        // never run in its accepting direction — only in its refusing one. A `!`
        // expectation that was structurally wrong would have made that job fail
        // confusingly on a correct artifact, on the one leg the whole two-compiler
        // design exists for.
        //
        // What is SIMULATED here is the producer FIELD and nothing else: `msibuild
        // -i` rewrites `_SummaryInformation`'s PropertyId 18 (the creating
        // application) on a copy, which is what `msiinfo suminfo` reads. The bytes
        // are still wixl's. This is coverage of the oracle's dispatch, not evidence
        // about WiX — that is the Windows leg, and nothing here stands in for it.
        const wixish = join(tmpDir, 'wix-ish.msi');
        cpSync(msi, wixish);
        const idt = join(tmpDir, 'suminfo.idt');
        // The IDT text format: column names, column types, `<table>\t<key>`, rows —
        // CRLF-terminated, which is the same terminator that cost `verify-msi.sh` a
        // run when it was read rather than written.
        writeFileSync(
            idt,
            'PropertyId\tValue\r\ni2\tl255\r\n_SummaryInformation\tPropertyId\r\n' +
                '18\tWindows Installer XML Toolset (3.14.1.8722)\r\n',
        );
        execFileSync('msibuild', [wixish, '-i', idt], { encoding: 'utf-8' });
        const suminfo = execFileSync('msiinfo', ['suminfo', wixish], { encoding: 'utf-8' });
        assert.match(suminfo, /Application: Windows Installer XML Toolset/);

        const out = oracle([wixish, programDir, '!msitools']);
        assert.match(out, /is NOT msitools — this read is cross-family/);
        // …and it still checks everything else, rather than short-circuiting on the
        // producer question.
        assert.match(out, /round-tripped byte for byte out of the embedded cabinet/);
    });

    it('the oracle refuses a file it cannot read at all', () => {
        const notAnMsi = join(tmpDir, 'not-an.msi');
        writeFileSync(notAnMsi, 'this is not a compound file\n');
        try {
            // Named streams for the same reason `oracleExpectingFailure` names them,
            // and this case needs it just as much. Measured in `E2E 1/4`, run
            // 34227868797: `msiinfo suminfo` on a file that is not a compound file
            // prints a WARNING, EXITS 0 and names no creating application, so the
            // script's own `fail` fires — and its `::error` annotated that passing
            // job with "the summary information names no creating application".
            oracle([notAnMsi, programDir, 'msitools'], { stdio: ['ignore', 'pipe', 'pipe'] });
            assert.fail('verify-msi.sh accepted a file that is not an MSI');
        } catch (error) {
            assert.notEqual(error.status, 0);
        }
    });
});
