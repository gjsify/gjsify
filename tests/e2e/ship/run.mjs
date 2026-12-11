// E2E test for `gjsify ship` — ADR 0024, stages 2 and 3.
//
// This suite exists because of one sentence in that ADR: "a `ship` that
// asserted on rendered YAML would be this repo's green-CI-that-checked-nothing
// class on a new surface." The reference implementation the design comes from
// has ~4100 lines of packaging logic and four existence assertions behind it,
// and no CI job of theirs ever produces a package.
//
// So every assertion here runs against a REAL artifact, and the readers are
// deliberately not ours:
//   * `.rpm` → the system `rpm`, a strict independent parser that reads the
//     lead, both headers, every tag and the payload digest. `rpm -K` verifies
//     the digests; `rpm -i --test` builds a real transaction element, which is
//     what catches a missing OS/ARCH tag.
//   * `.deb` → GNU `ar` and GNU `tar`. dpkg is not installable on the Fedora
//     image this repo's CI runs on, so these two are the strongest independent
//     readers available — they parse the container and both inner tars.
//
// Tools that may be absent are probed and the skip is PRINTED, never silent
// (`tests/e2e/flatpak-sdk-extension` set that rule). The assertions that need
// no tool at all — the staged tree, determinism, and the refusals — always run.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runCliSync } from '../mock-registry.mjs';
// The demo project, the tool probe and the manifest's name live in `fixture.mjs` because
// `tests/e2e/ship-from-stage` builds the SAME project: a second scaffold would be a second
// definition of what this suite is about, and the drifted copy is the one that keeps passing.
import {
    APP_ID,
    CLI_ENTRY,
    listFiles,
    NODE_BUNDLE,
    listPayload,
    plantCatalogue,
    probe,
    scaffold,
    shipExpectingFailure,
    STAGE_MANIFEST_FILE,
    STAGE_SCHEMA_VERSION,
} from './fixture.mjs';

// Hermetic: never download a GTK closure for a target this suite does not install one for.
process.env.GJSIFY_GTK_RUNTIME_FETCH = '0';
// These suites pack containers around a small fixture on purpose; see assertRuntimeComplete.
process.env.GJSIFY_SHIP_ALLOW_MISSING_RUNTIME = '1';

describe('CLI ship E2E', { timeout: 10 * 60 * 1000 }, () => {
    let tmpDir;
    let projectDir;

    before(() => {
        if (!existsSync(CLI_ENTRY)) throw new Error(`CLI entry not built: ${CLI_ENTRY}`);
        tmpDir = mkdtempSync(join(tmpdir(), 'gjsify-e2e-ship-'));
        projectDir = scaffold(join(tmpDir, 'app'));
        runCliSync(CLI_ENTRY, ['ship', '--skip-build'], { cwd: projectDir });
    });

    after(() => {
        if (!process.env.GJSIFY_E2E_KEEP_TEMP) rmSync(tmpDir, { recursive: true, force: true });
    });

    // ── the staged payload ────────────────────────────────────────────────

    it('stages one prefix-relative payload', () => {
        // `listPayload`, not `listFiles`: the stage root also carries its own manifest, which is
        // the closure that makes the tree packable on another host and is never payload itself.
        const staged = listPayload(join(projectDir, 'ship', 'stage'));
        assert.deepEqual(staged, [
            'bin/ship-demo',
            'lib/ship-demo/gjs.js',
            `share/applications/${APP_ID}.desktop`,
            `share/glib-2.0/schemas/${APP_ID}.gschema.xml`,
            // RENDERED FROM THE SVG BELOW, by the Linux layout rather than by the
            // plan — `appstreamcli compose` reads this theme at BUILD time through
            // gdk-pixbuf and a host without an SVG loader module cannot open the
            // scalable file at all (`utils/ship/layout.ts`, `LAYOUTS.linux.icon`).
            // String order, which is what the stage is sorted in.
            `share/icons/hicolor/128x128/apps/${APP_ID}.png`,
            `share/icons/hicolor/256x256/apps/${APP_ID}.png`,
            `share/icons/hicolor/64x64/apps/${APP_ID}.png`,
            `share/icons/hicolor/scalable/apps/${APP_ID}.svg`,
            // The symbolic half of the pair, in its OWN context directory and
            // keeping the suffix GTK looks it up by. Both facts are what the
            // fixture's second icon holds: in a hicolor theme `symbolic` is a
            // sibling of `scalable`, never a value of its size.
            `share/icons/hicolor/symbolic/apps/${APP_ID}-symbolic.svg`,
            `share/metainfo/${APP_ID}.metainfo.xml`,
            `share/mime/packages/${APP_ID}.xml`,
        ]);
    });

    it('writes a launcher that derives its own prefix', () => {
        const launcher = readFileSync(join(projectDir, 'ship', 'stage', 'bin', 'ship-demo'), 'utf-8');
        // A baked path would force one payload per format and collapse the
        // whole design back into N packagers (ADR 0024 § 3).
        assert.match(launcher, /prefix=\$\(dirname "\$\(dirname "\$self"\)"\)/);
        assert.match(launcher, /exec gjs -m "\$prefix"\/lib\/ship-demo\/gjs\.js "\$@"/);
        assert.equal(statSync(join(projectDir, 'ship', 'stage', 'bin', 'ship-demo')).mode & 0o777, 0o755);
    });

    it('--stage produces the tree and packs nothing', () => {
        const stageOnly = scaffold(join(tmpDir, 'stage-only'));
        runCliSync(CLI_ENTRY, ['ship', '--skip-build', '--stage'], { cwd: stageOnly });
        assert.ok(existsSync(join(stageOnly, 'ship', 'stage', 'bin', 'ship-demo')));
        assert.equal(existsSync(join(stageOnly, 'ship', 'out')), false);
        assert.ok(existsSync(join(stageOnly, 'ship', 'stage', STAGE_MANIFEST_FILE)));
    });

    it('writes the stage manifest beside the payload, on every run', () => {
        // Written whether or not this run packs: a `ship/stage/` that is sometimes packable
        // elsewhere and sometimes not is a worse contract than one that always is (ADR 0024 § A2).
        // That it is SUFFICIENT — that a stage plus this file needs no project — is proven in
        // `tests/e2e/ship-from-stage`, which deletes the project between the phases.
        const manifest = JSON.parse(readFileSync(join(projectDir, 'ship', 'stage', STAGE_MANIFEST_FILE), 'utf-8'));
        assert.equal(manifest.schema, STAGE_SCHEMA_VERSION);
        assert.deepEqual(manifest.formats, ['deb', 'rpm']);
        assert.deepEqual(manifest.namespaces, ['Adw-1', 'Gtk-4.0']);
        // The mode plan — the half a CI artifact upload cannot carry, and the half that decides
        // whether the installed `bin/` entry can be executed at all.
        assert.ok(manifest.staged.some((file) => file.path === 'bin/ship-demo' && file.mode === 0o755));
        // Nothing in it may name the machine that assembled it — that path will not exist on the
        // host that packs the stage, and seven `ShipSettings` fields are absolute paths.
        assert.ok(!JSON.stringify(manifest).includes(projectDir), 'the manifest must not name the build tree');
    });

    // ── freedesktop metadata localisation ─────────────────────────────────
    //
    // `ship` has always staged the compiled `.mo` catalogues AND generated a
    // `.desktop` entry and an AppStream component. The two never met: no
    // `Name[xx]=`, no `xml:lang=`, so a fully translated app showed an English
    // name in the app menu and in Software.
    //
    // Validation alone cannot cover this, and that is the point of the extra
    // assertions below. Measured on a probe tree: `msgfmt --desktop
    // --template=app.desktop.in -d po -o out.desktop` exits 0, writes the file
    // back UNTRANSLATED, and `desktop-file-validate out.desktop` exits 0. An
    // oracle that accepts the broken output is not an oracle for this defect —
    // so each test asserts the localised keys are PRESENT, and the validators
    // additionally prove the localisation did not corrupt the file.

    const TRANSLATIONS = {
        de: { 'Ship Demo': 'Schiffsdemo', 'Prove that gjsify ship works': 'Beweise, dass gjsify ship funktioniert' },
        fr: { 'Ship Demo': 'Démo Ship', 'Prove that gjsify ship works': 'Prouver que gjsify ship fonctionne' },
    };

    /** A staged project whose catalogues translate the metadata strings. */
    function stageLocalised(name) {
        const dir = scaffold(join(tmpDir, name), (pkg, projectRoot) => {
            pkg.gjsify.ship.localeDir = 'dist/locale';
            for (const [lang, entries] of Object.entries(TRANSLATIONS)) plantCatalogue(projectRoot, lang, entries);
        });
        runCliSync(CLI_ENTRY, ['ship', '--skip-build', '--stage'], { cwd: dir });
        return join(dir, 'ship', 'stage');
    }

    let localisedStage;

    before(() => {
        for (const tool of ['msgfmt', 'msgunfmt', 'msgcat', 'desktop-file-validate', 'appstreamcli']) probe(tool);
        localisedStage = stageLocalised('localised');
    });

    it('folds the staged catalogues into the .desktop entry', () => {
        const entry = readFileSync(join(localisedStage, 'share', 'applications', `${APP_ID}.desktop`), 'utf-8');

        // PRESENCE, not validity. The untranslated file is valid too.
        assert.match(entry, /^Name\[de\]=Schiffsdemo$/m);
        assert.match(entry, /^Name\[fr\]=Démo Ship$/m);
        assert.match(entry, /^Comment\[de\]=Beweise, dass gjsify ship funktioniert$/m);
        assert.match(entry, /^Comment\[fr\]=Prouver que gjsify ship fonctionne$/m);
        // The untranslated keys survive as the C-locale fallback.
        assert.match(entry, /^Name=Ship Demo$/m);
        assert.match(entry, /^Comment=Prove that gjsify ship works$/m);
    });

    it('folds the staged catalogues into the AppStream component', () => {
        const xml = readFileSync(join(localisedStage, 'share', 'metainfo', `${APP_ID}.metainfo.xml`), 'utf-8');

        assert.match(xml, /<name xml:lang="de">Schiffsdemo<\/name>/);
        assert.match(xml, /<name xml:lang="fr">Démo Ship<\/name>/);
        assert.match(xml, /<summary xml:lang="de">Beweise, dass gjsify ship funktioniert<\/summary>/);
        assert.match(xml, /<summary xml:lang="fr">Prouver que gjsify ship fonctionne<\/summary>/);
        assert.match(xml, /<name>Ship Demo<\/name>/);
    });

    it('keeps both files readable by their independent validators', () => {
        // desktop-file-utils and appstream — different implementation families from
        // ours and from each other. They cannot detect a MISSING translation (see the
        // section comment); what they prove is that adding one kept the file well-formed,
        // which is the half a `grep` for `Name[de]` cannot see.
        execFileSync('desktop-file-validate', [join(localisedStage, 'share', 'applications', `${APP_ID}.desktop`)], {
            stdio: 'pipe',
        });
        // `--no-net`: without it appstreamcli resolves every `<url>` and the fixture's
        // `https://example.org/ship-demo` returns 404, so the check reported
        // `url-not-reachable` and exited 3 — a suite whose result depended on the
        // network reaching a domain that is reserved for examples by definition.
        execFileSync(
            'appstreamcli',
            ['validate', '--no-net', join(localisedStage, 'share', 'metainfo', `${APP_ID}.metainfo.xml`)],
            { stdio: 'pipe' },
        );
    });

    it('leaves the metadata untouched when the project ships no catalogues', () => {
        // The default fixture declares no `localeDir`, so nothing runs msgfmt at all —
        // a project without translations must not need the gettext tools.
        const stage = join(projectDir, 'ship', 'stage');
        assert.doesNotMatch(
            readFileSync(join(stage, 'share', 'applications', `${APP_ID}.desktop`), 'utf-8'),
            /^Name\[/m,
        );
        // BOTH files, because they take different code paths: `kind: 'cli'` renders a
        // component and no desktop entry at all, so a regression that left the XML
        // chain running unconditionally would be invisible in the entry alone.
        assert.doesNotMatch(
            readFileSync(join(stage, 'share', 'metainfo', `${APP_ID}.metainfo.xml`), 'utf-8'),
            /xml:lang/,
        );
    });

    it('folds the catalogues in reproducibly', () => {
        // The chain runs through a `mkdtemp` directory and merges the catalogues in a
        // sorted order `localize-metadata.ts` fixes itself. Both are ways for a
        // run-to-run difference to reach the artifact, and `packs the same build twice
        // into byte-identical artifacts` below never sees them: its project ships no
        // catalogues, so its metadata never goes near msgfmt.
        //
        // What this does NOT prove: that the sort defends against a differently ordered
        // `readdir`. Two runs on one machine see the same directory order, so only the
        // sort's PRESENCE covers that.
        const second = stageLocalised('localised-again');
        for (const rel of [
            join('share', 'applications', `${APP_ID}.desktop`),
            join('share', 'metainfo', `${APP_ID}.metainfo.xml`),
        ]) {
            assert.strictEqual(
                readFileSync(join(second, rel), 'utf-8'),
                readFileSync(join(localisedStage, rel), 'utf-8'),
                `${rel} differed between two runs of the same project`,
            );
        }
    });

    it('stages the catalogues alongside the localised metadata', () => {
        const staged = listPayload(localisedStage);
        assert.ok(staged.includes(`share/locale/de/LC_MESSAGES/${APP_ID}.mo`));
        assert.ok(staged.includes(`share/locale/fr/LC_MESSAGES/${APP_ID}.mo`));
    });

    it('folds ONE key per language when a project ships two text domains', () => {
        // `discoverLocales` keys the tree on `<lang>/LC_MESSAGES/<domain>.mo` and puts
        // no bound on the domain, so a package that carries its own catalogue AND a
        // bundled library's hands the fold two catalogues for one language. Chained
        // once per file, msgfmt APPENDS both — two exit-0 calls, and a file BOTH
        // oracles reject: `multiple keys named "Name[de]"` (desktop-file-validate,
        // exit 1) and `tag-duplicated name (lang=de)` (appstreamcli, exit 3).
        //
        // This is the one case in this block where the validators are the primary
        // assertion rather than a companion: the defect ADDS a translated key, so the
        // presence checks above all still pass on the broken file.
        const dir = scaffold(join(tmpDir, 'two-domains'), (pkg, projectRoot) => {
            pkg.gjsify.ship.localeDir = 'dist/locale';
            plantCatalogue(projectRoot, 'de', TRANSLATIONS.de);
            // A SECOND domain for the same language, translating the same source
            // string differently — so a duplicate is visible in the bytes and not
            // only in the key count.
            plantCatalogue(projectRoot, 'de', { 'Ship Demo': 'Zweite Domäne' }, 'bundled-lib');
        });
        runCliSync(CLI_ENTRY, ['ship', '--skip-build', '--stage'], { cwd: dir });
        const stage = join(dir, 'ship', 'stage');

        const entry = readFileSync(join(stage, 'share', 'applications', `${APP_ID}.desktop`), 'utf-8');
        assert.strictEqual(entry.match(/^Name\[de\]=/gm)?.length, 1, `two Name[de] keys in:\n${entry}`);
        const xml = readFileSync(join(stage, 'share', 'metainfo', `${APP_ID}.metainfo.xml`), 'utf-8');
        assert.strictEqual(xml.match(/<name xml:lang="de">/g)?.length, 1, `two <name xml:lang="de"> in:\n${xml}`);

        // The sort in `localize-metadata.ts` decides WHICH domain wins, so assert the
        // winner and not merely that there is one: `bundled-lib` sorts before the app
        // id, and `--use-first` takes the first.
        assert.match(entry, /^Name\[de\]=Zweite Domäne$/m);
        // And the losing domain is still READ, not dropped — `msgcat` unions the
        // msgids and only conflicts fall to `--use-first`. `Comment` exists in the app
        // domain alone, so it survives only if both files reached msgfmt.
        assert.match(entry, /^Comment\[de\]=Beweise, dass gjsify ship funktioniert$/m);

        execFileSync('desktop-file-validate', [join(stage, 'share', 'applications', `${APP_ID}.desktop`)], {
            stdio: 'pipe',
        });
        execFileSync(
            'appstreamcli',
            ['validate', '--no-net', join(stage, 'share', 'metainfo', `${APP_ID}.metainfo.xml`)],
            {
                stdio: 'pipe',
            },
        );
    });

    // ── the .deb ──────────────────────────────────────────────────────────

    it('names the .deb after the package, version and architecture', () => {
        // No compiled code in the payload, so the package really does install
        // everywhere and claiming `amd64` would make apt refuse it on arm64.
        assert.ok(existsSync(debPath()), `expected ${debPath()}`);
    });

    it('.deb: GNU ar reads three members in the order dpkg requires', () => {
        if (!probe('ar')) return;
        const members = execFileSync('ar', ['t', debPath()], { encoding: 'utf-8' }).trim().split('\n');
        assert.deepEqual(members, ['debian-binary', 'control.tar.gz', 'data.tar.gz']);
    });

    it('.deb: the control fields dpkg refuses a package without', () => {
        if (!probe('ar') || !probe('tar')) return;
        const control = readControlFile('control');
        assert.match(control, /^Package: ship-demo$/m);
        assert.match(control, /^Version: 1\.2\.3-1$/m);
        assert.match(control, /^Architecture: all$/m);
        assert.match(control, /^Maintainer: Example Dev <dev@example\.org>$/m);
        assert.match(control, /^Depends: .*gjs \(>= 1\.86\)/m);
        assert.match(control, /gir1\.2-gtk-4\.0/);
        assert.match(control, /gir1\.2-adw-1/);
        // A missing final newline is a dpkg parse error, not a cosmetic issue.
        assert.ok(control.endsWith('\n'), 'control must end with exactly one newline');
        assert.ok(!control.endsWith('\n\n'));
    });

    it('.deb: md5sums lists every regular file, and the digests are right', () => {
        if (!probe('ar') || !probe('tar')) return;
        const md5sums = readControlFile('md5sums');
        const lines = md5sums.trimEnd().split('\n');
        // DERIVED from the two directories the package is assembled out of, never a
        // literal: the number moved the day a second overlay file (the Debian
        // changelog) landed, and a hardcoded one turns that into a puzzle about a
        // count instead of a statement about the package.
        assert.equal(
            lines.length,
            listPayload(join(projectDir, 'ship', 'stage')).length +
                listFiles(join(projectDir, 'ship', 'overlay', 'deb')).length,
        );
        for (const line of lines) {
            // Exactly two spaces, and no leading `./` — unlike every other
            // path in the package.
            const match = /^([0-9a-f]{32}) {2}(usr\/[^ ].*)$/.exec(line);
            assert.ok(match, `bad md5sums line: ${JSON.stringify(line)}`);
            const staged = join(projectDir, 'ship', 'stage', ...match[2].replace(/^usr\//, '').split('/'));
            const overlay = join(projectDir, 'ship', 'overlay', 'deb', ...match[2].replace(/^usr\//, '').split('/'));
            const source = existsSync(staged) ? staged : overlay;
            assert.equal(createHash('md5').update(readFileSync(source)).digest('hex'), match[1], match[2]);
        }
    });

    it('.deb: data.tar carries every parent directory, root:root', () => {
        if (!probe('ar') || !probe('tar')) return;
        const listing = readDataListing();
        // dpkg opens each file with O_CREAT|O_EXCL and never calls `mkdir -p`,
        // so a missing parent aborts the unpack with the package half-installed.
        for (const dir of ['./', './usr/', './usr/bin/', './usr/share/', './usr/share/applications/']) {
            assert.ok(
                listing.some((entry) => entry.name === dir && entry.kind === 'd'),
                `missing directory entry ${dir}`,
            );
        }
        assert.ok(listing.some((entry) => entry.name === './usr/bin/ship-demo' && entry.mode === '-rwxr-xr-x'));
        // dpkg applies uid/gid verbatim — a build-user id here installs files
        // owned by that id and the install still succeeds.
        for (const entry of listing) assert.equal(entry.owner, '0/0', entry.name);
    });

    it('.deb: the Debian copyright overlay is where policy wants it', () => {
        if (!probe('ar') || !probe('tar')) return;
        const listing = readDataListing();
        assert.ok(listing.some((entry) => entry.name === './usr/share/doc/ship-demo/copyright'));
        assert.ok(!listing.some((entry) => entry.name.includes('share/licenses')), 'rpm layout leaked into the .deb');
    });

    // Debian Policy § 4.4, the other mandatory file in `share/doc/<pkg>/` — and the
    // last error-severity lintian tag this writer carried:
    // `E: no-changelog usr/share/doc/gjsify/changelog.Debian.gz (non-native package)`.
    // The `.gz` is not decoration: an uncompressed file at that path is a different
    // lintian tag, and one at `changelog.gz` would be the NATIVE package's name,
    // which `deb.ts`'s `Version: <version>-<release>` is not.
    it('.deb: the changelog is gzipped, dated, and names this exact version', () => {
        if (!probe('ar') || !probe('tar')) return;
        const unpacked = join(tmpDir, 'deb-changelog');
        rmSync(unpacked, { recursive: true, force: true });
        mkdirSync(unpacked, { recursive: true });
        execFileSync('tar', ['xzf', join(extractDeb(), 'data.tar.gz'), '-C', unpacked]);
        const path = join(unpacked, 'usr', 'share', 'doc', 'ship-demo', 'changelog.Debian.gz');
        assert.ok(existsSync(path), 'no usr/share/doc/ship-demo/changelog.Debian.gz in the data member');
        const text = execFileSync('gzip', ['-dc', path], { encoding: 'utf-8' });
        // The three lines dpkg and lintian parse: the header's package/version pair,
        // and the trailer with its one leading space and its TWO before the date.
        assert.match(text, /^ship-demo \(1\.2\.3-1\) unstable; urgency=medium$/m);
        assert.match(text, /^ -- .+ <.+@.+>  [A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} \+0000$/m);
        assert.match(text, /^ {2}\* /m);
    });

    // ── the .rpm ──────────────────────────────────────────────────────────

    it('.rpm: the system rpm verifies both digests', () => {
        if (!probe('rpm')) return;
        const out = execFileSync('rpm', ['-Kv', rpmPath()], { encoding: 'utf-8' });
        assert.match(out, /SHA256/i);
        assert.doesNotMatch(out.toUpperCase(), /\bBAD\b|NOT OK/);
    });

    it('.rpm: rpm reads the header this writer produced', () => {
        if (!probe('rpm')) return;
        const query = execFileSync(
            'rpm',
            [
                '-qp',
                '--qf',
                '%{NAME}|%{VERSION}|%{RELEASE}|%{ARCH}|%{OS}|%{LICENSE}|%{SOURCERPM}|%{SUMMARY}',
                rpmPath(),
            ],
            { encoding: 'utf-8' },
        );
        assert.equal(
            query,
            'ship-demo|1.2.3|1|noarch|linux|MIT|ship-demo-1.2.3-1.src.rpm|Prove that gjsify ship works',
        );
    });

    it('.rpm: the file list matches the staged payload plus the licence overlay', () => {
        if (!probe('rpm')) return;
        const files = execFileSync('rpm', ['-qpl', rpmPath()], { encoding: 'utf-8' }).trim().split('\n');
        for (const expected of [
            '/usr/bin/ship-demo',
            '/usr/lib/ship-demo/gjs.js',
            `/usr/share/applications/${APP_ID}.desktop`,
            `/usr/share/glib-2.0/schemas/${APP_ID}.gschema.xml`,
            `/usr/share/metainfo/${APP_ID}.metainfo.xml`,
            `/usr/share/mime/packages/${APP_ID}.xml`,
            '/usr/share/licenses/ship-demo/LICENSE',
        ]) {
            assert.ok(files.includes(expected), `missing ${expected}`);
        }
        // Owning a directory the base system owns makes the package fight
        // `filesystem` and `glib2` for it.
        for (const notOwned of ['/usr', '/usr/bin', '/usr/share', '/usr/share/glib-2.0']) {
            assert.ok(!files.includes(notOwned), `must not own ${notOwned}`);
        }
        // …but its own directories must be owned, or `rpm -e` leaves them.
        assert.ok(files.includes('/usr/lib/ship-demo'));
    });

    it('.rpm: requires carry the derived deps, the interpreter and the rpmlib features', () => {
        if (!probe('rpm')) return;
        const requires = execFileSync('rpm', ['-qp', '--requires', rpmPath()], { encoding: 'utf-8' });
        assert.match(requires, /^gjs >= 1\.86$/m);
        assert.match(requires, /^gtk4$/m);
        assert.match(requires, /^libadwaita$/m);
        assert.match(requires, /^\/bin\/sh$/m);
        // …and that line ALONE does not discriminate. This fixture is an app
        // with a desktop entry, so it has scriptlets, and their `Requires(post)`
        // sense produces `/bin/sh` on its own — which is why every scriptlet-free
        // package this writer produced (gjsify's own CLI among them) declared no
        // shell at all while this assertion stayed green. The sense is the
        // discriminator: 16384 is RPMSENSE_FIND_REQUIRES, "derived from the
        // payload", and only the launcher's `#!/bin/sh` can put it there.
        const senses = execFileSync('rpm', ['-qp', '--qf', '[%{REQUIRENAME} %{REQUIREFLAGS}\n]', rpmPath()], {
            encoding: 'utf-8',
        });
        assert.match(senses, /^\/bin\/sh 16384$/m);
        // Declaring these is what makes an older rpm refuse the package
        // cleanly instead of misreading its file list.
        assert.match(requires, /rpmlib\(CompressedFileNames\)/);
        assert.match(requires, /rpmlib\(FileDigests\)/);
        assert.match(requires, /rpmlib\(PayloadFilesHavePrefix\)/);
    });

    it(".rpm: the scriptlets use rpm's argument convention, not dpkg's", () => {
        if (!probe('rpm')) return;
        const scripts = execFileSync('rpm', ['-qp', '--scripts', rpmPath()], { encoding: 'utf-8' });
        assert.match(scripts, /glib-compile-schemas \/usr\/share\/glib-2\.0\/schemas/);
        // Detection runs off the compiled cache in `share/mime`, not off `share/mime/packages`.
        // Without this line the document is installed and the type still does not exist.
        assert.match(scripts, /update-mime-database \/usr\/share\/mime/);
        // rpm's `$1` is a COUNT. A dpkg-shaped `[ "$1" = "configure" ]` here is
        // never true, so the scriptlet runs and does nothing — an artifact that
        // passes every structural check and still ships broken.
        assert.doesNotMatch(scripts, /"\$1" = "configure"/);
    });

    it('.rpm: rpm builds a real transaction element from it', () => {
        if (!probe('rpm')) return;
        // The check that catches a missing OS or ARCH tag, which `-qp` and
        // `-K` both accept.
        execFileSync('rpm', ['-i', '--test', '--nodeps', rpmPath()], { stdio: 'pipe' });
    });

    it('.rpm: the payload holds exactly the files the header lists', () => {
        if (!probe('rpm') || !probe('rpm2cpio') || !probe('cpio')) return;
        const listing = execFileSync('sh', ['-c', `rpm2cpio ${JSON.stringify(rpmPath())} | cpio -it --quiet`], {
            encoding: 'utf-8',
        })
            .trim()
            .split('\n')
            .map((name) => name.replace(/^\./, ''))
            .sort();
        const header = execFileSync('rpm', ['-qpl', rpmPath()], { encoding: 'utf-8' }).trim().split('\n').sort();
        // rpm correlates payload entries with the header BY NAME: a file in
        // the header and not in the payload aborts the install partway.
        assert.deepEqual(listing, header);
    });

    it('.deb: unpacks to exactly the staged tree, byte for byte', () => {
        if (!probe('ar') || !probe('tar')) return;
        // The closest this suite can get to `dpkg -i`: dpkg is on no runner
        // this project uses, so what is provable is that the data member
        // expands to the payload that was staged — same paths, same bytes.
        const unpacked = join(tmpDir, 'deb-unpacked');
        rmSync(unpacked, { recursive: true, force: true });
        mkdirSync(unpacked, { recursive: true });
        execFileSync('tar', ['xzf', join(extractDeb(), 'data.tar.gz'), '-C', unpacked]);

        const staged = listPayload(join(projectDir, 'ship', 'stage'));
        const overlay = listFiles(join(projectDir, 'ship', 'overlay', 'deb'));
        const expected = [...staged, ...overlay].sort();
        const actual = listFiles(join(unpacked, 'usr')).sort();
        assert.deepEqual(actual, expected);

        for (const rel of staged) {
            const source = join(projectDir, 'ship', 'stage', ...rel.split('/'));
            assert.deepEqual(readFileSync(join(unpacked, 'usr', ...rel.split('/'))), readFileSync(source), rel);
        }
    });

    // ── properties of both ────────────────────────────────────────────────

    it('packs the same build twice into byte-identical artifacts', () => {
        // The property worth having, and the one a naive writer loses without
        // noticing: gzip carries its own mtime in the header, so two runs over
        // identical input differ in bytes no content-level test would compare.
        const first = { deb: readFileSync(debPath()), rpm: readFileSync(rpmPath()) };
        runCliSync(CLI_ENTRY, ['ship', '--skip-build'], { cwd: projectDir });
        assert.deepEqual(readFileSync(debPath()), first.deb);
        assert.deepEqual(readFileSync(rpmPath()), first.rpm);
    });

    it('SOURCE_DATE_EPOCH pins the stamp across trees', () => {
        // Same source, two different checkouts, identical bytes — which the
        // bundle-mtime default cannot give (the mtime is when THIS tree was
        // built) and which a release pipeline wants.
        const stamp = '1700000000';
        const a = scaffold(join(tmpDir, 'sde-a'));
        const b = scaffold(join(tmpDir, 'sde-b'));
        for (const dir of [a, b]) {
            runCliSync(CLI_ENTRY, ['ship', '--skip-build'], {
                cwd: dir,
                env: { ...process.env, SOURCE_DATE_EPOCH: stamp },
            });
        }
        assert.deepEqual(readFileSync(debPath(a)), readFileSync(debPath(b)));
        assert.deepEqual(readFileSync(rpmPath(a)), readFileSync(rpmPath(b)));
    });

    it('runs the project build FIRST, then packs what it produced', () => {
        // The default path, and the one a `--skip-build` suite cannot see. It
        // caught a real defect: `gjsify ship` first dispatched `gjsify run
        // build` IN-PROCESS, and `gjsify run`'s script path ends in
        // `return process.exit(code)` on every branch — deliberately, because
        // under GJS a bare exit falls through. So `gjsify ship` with no flags
        // would have ended inside the build, staged nothing, and exited 0.
        //
        // The build script here is real rather than a PATH stub on purpose:
        // `ensureGjsifyShimOnPath()` puts the running CLI's own shim ahead of
        // everything else, so a stubbed `gjsify` cannot be reached — and should
        // not be, since making nested `gjsify` mean THIS gjsify is the point.
        const dir = scaffold(join(tmpDir, 'with-build'));
        rmSync(join(dir, 'dist', 'gjs.js'));

        runCliSync(CLI_ENTRY, ['ship'], { cwd: dir });

        assert.ok(existsSync(join(dir, 'dist', 'gjs.js')), 'the build script did not run');
        assert.ok(existsSync(join(dir, 'ship', 'stage', 'lib', 'ship-demo', 'gjs.js')));
        assert.ok(existsSync(join(dir, 'ship', 'out', 'ship-demo_1.2.3-1_all.deb')));
    });

    it('says so when there is no build script to run', () => {
        const dir = scaffold(join(tmpDir, 'no-build-script'));
        const pkgPath = join(dir, 'package.json');
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
        delete pkg.scripts;
        writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
        let output;
        try {
            runCliSync(CLI_ENTRY, ['ship'], { cwd: dir });
            assert.fail('expected `gjsify ship` to fail');
        } catch (error) {
            output = `${error.stdout ?? ''}${error.stderr ?? ''}`;
        }
        assert.match(output, /no `build` script/);
        assert.match(output, /--skip-build/);
    });

    it('names the exit code when the project build FAILS', () => {
        // MEASURED before the fix: `gjsify ship: the project's build script
        // failedcode 1.` The template was `failed${describeExit(result)}` with no
        // space and no "with", so the one thing an author needs off this line was
        // welded to the word before it. All 16 other `describeExit` call sites in
        // this CLI spell it `... with ${...}`; this is the failure path `gjsify
        // ship` reaches most often and the only one no test ever read.
        //
        // `code 1` and not `code 3`, deliberately: `ship` spawns `gjsify run
        // build`, which prints the script's own status (the line above this one)
        // and exits 1. The code named here is the CHILD's, which is what
        // `describeExit` was handed.
        const dir = scaffold(join(tmpDir, 'build-fails'), (pkg) => {
            pkg.scripts.build = 'node -e "process.exit(3)"';
        });
        // NOT `runCliExpectingFailure`, which passes `--skip-build` — the one
        // helper here that could never reach the line under test.
        const output = shipExpectingFailure(['ship'], dir);
        assert.match(output, /script "build" exited with code 3/);
        assert.match(output, /the project's build script failed with code 1\./);
    });

    it('refuses a GI namespace it cannot map to a package', () => {
        // The failure this prevents does not happen here: it happens on a
        // user's machine, after the download, as a dynamic-linker error that
        // reads like an application bug.
        const dir = scaffold(join(tmpDir, 'unmapped'));
        writeFileSync(join(dir, 'dist', 'gjs.js'), `import N from 'gi://Nautilus?version=3.0';\nprint(N);\n`);
        const result = runCliExpectingFailure(dir);
        assert.match(result, /gi:\/\/Nautilus/);
        assert.match(result, /typelibPackages/);
    });

    it('accepts the same namespace once the project supplies the mapping', () => {
        const dir = scaffold(join(tmpDir, 'escape-hatch'), (pkg) => {
            pkg.gjsify.ship.typelibPackages = {
                'Nautilus-3.0': { deb: 'gir1.2-nautilus-3.0', rpm: 'nautilus' },
            };
        });
        writeFileSync(join(dir, 'dist', 'gjs.js'), `import N from 'gi://Nautilus?version=3.0';\nprint(N);\n`);
        runCliSync(CLI_ENTRY, ['ship', '--skip-build'], { cwd: dir });
        const rpmFile = join(dir, 'ship', 'out', 'ship-demo-1.2.3-1.noarch.rpm');
        assert.ok(existsSync(rpmFile));
        if (!probe('rpm')) return;
        assert.match(execFileSync('rpm', ['-qp', '--requires', rpmFile], { encoding: 'utf-8' }), /^nautilus$/m);
    });

    it('refuses a build target it cannot package', () => {
        // `gjs` and `node` are packageable; a browser bundle has no process to
        // launch and NativeScript ships through a different pipeline entirely.
        // Layout-independent on purpose: making the check per-layout refused
        // `gjsify.app: "gjs"` for macOS, which is the declaration this command's
        // whole audience uses.
        const dir = scaffold(join(tmpDir, 'app-browser'), (pkg) => {
            pkg.gjsify.app = 'browser';
        });
        const result = runCliExpectingFailure(dir);
        assert.match(result, /only `gjs` and `node` can be/);
        assert.match(result, /ADR 0024/);
    });

    // ── the interpreter: what the launcher execs and what the package asks for ──
    //
    // These two cases are one question from both sides, and the second is the
    // regression: the first cut of the Node half derived "this needs Node" from a
    // FILENAME anywhere in the staged tree, while the launcher execed gjs
    // unconditionally. That is not a cosmetic disagreement — `nodejs (>= 24)` is
    // unsatisfiable on trixie, Ubuntu 24.04 and Ubuntu 26.04, so a working GJS
    // package became one apt refuses everywhere. Both assertions run against a
    // real `.rpm` read by `rpm`, in the suite whose whole premise is that only an
    // independent reader catches this class.

    it('a `--app node` project execs node and depends on node, never on gjs', () => {
        const dir = scaffold(join(tmpDir, 'app-node'), (pkg, at) => {
            pkg.gjsify.app = 'node';
            pkg.gjsify.main = 'dist/app.node.mjs';
            pkg.main = 'dist/app.node.mjs';
            writeFileSync(join(at, 'dist', 'app.node.mjs'), NODE_BUNDLE);
        });
        runCliSync(CLI_ENTRY, ['ship', '--skip-build'], { cwd: dir });

        const launcher = readFileSync(join(dir, 'ship', 'stage', 'bin', 'ship-demo'), 'utf-8');
        // `node`, and WITHOUT `-m`: node rejects the flag gjs requires.
        assert.match(launcher, /exec node "\$prefix"\/lib\/ship-demo\/app\.node\.mjs "\$@"/);
        // `/gjs/` alone would be wrong here and was: the generated header line
        // says "Generated by `gjsify ship`". The claim is about the exec line.
        assert.doesNotMatch(launcher, /exec gjs/);

        if (!probe('rpm')) return;
        const rpmFile = join(dir, 'ship', 'out', 'ship-demo-1.2.3-1.noarch.rpm');
        const requires = execFileSync('rpm', ['-qp', '--requires', rpmFile], { encoding: 'utf-8' });
        // ⚠️ `nodejs(engine)`, never a bare `nodejs`: Fedora's virtual `nodejs`
        // Provide carries Epoch 1, so `nodejs >= 24` desugars to `0:24` and is
        // satisfied by `1:22.23.1` — a floor that silently admits Node 22.
        assert.match(requires, /^nodejs\(engine\) >= 24$/m);
        assert.doesNotMatch(requires, /^gjs/m);
        // The typelibs are still derived: a Node bundle reaches GI through
        // @gjsify/node-gi, so its `gi://` imports are dependencies exactly as a
        // GJS bundle's are.
        assert.match(requires, /^gtk4$/m);
        assert.match(requires, /^libadwaita$/m);
    });

    it('refuses `--app node` for a runtime that has no node, before anything is staged', () => {
        // The hole the `--app node` support opened. The shippable-target refusal
        // (`resolveShipApp`) used to refuse `app: node` outright, so no format ever
        // saw one; lifting that
        // made deb and rpm correct and left Flatpak silently wrong. Measured at
        // exit 0 before this refusal: a manifest with `runtime: org.gnome.Platform`
        // and no `sdk-extensions`, beside a launcher that execs `node`.
        //
        // `--stage`, so the case needs no flatpak-builder: staging is exactly
        // where the reviewer reproduced it, and the stage is what crosses to the
        // packing host.
        const dir = scaffold(join(tmpDir, 'flatpak-node'), (pkg, at) => {
            pkg.gjsify.app = 'node';
            pkg.gjsify.main = 'dist/app.node.mjs';
            pkg.main = 'dist/app.node.mjs';
            writeFileSync(join(at, 'dist', 'app.node.mjs'), NODE_BUNDLE);
        });
        const output = runCliExpectingFailure(dir, ['--stage', '--target', 'flatpak']);
        assert.match(output, /the flatpak runtime cannot run it/);
        assert.match(output, /org\.gnome\.Platform/);
        // Nothing may have been written: the refusal is before the stage.
        assert.equal(existsSync(join(dir, 'ship', 'stage')), false);
    });

    it('packs a project whose extraFiles replaces the launcher with an absolute interpreter', () => {
        // The regression the launcher check introduced and this pins. An
        // untouched `--app gjs` project whose `gjsify.ship.extraFiles` overrides
        // `bin/<name>` used to pack fine; the first cut of the check compared the
        // raw exec token and refused it at exit 1 with "execs `/usr/bin/gjs`".
        // A guard that turns working packages into failures buys nothing over the
        // defect it prevents.
        const dir = scaffold(join(tmpDir, 'extrafiles-launcher'), (pkg, at) => {
            pkg.gjsify.ship.extraFiles = { 'bin/ship-demo': 'launcher.sh' };
            writeFileSync(
                join(at, 'launcher.sh'),
                '#!/bin/sh\nset -e\nexec env G_MESSAGES_DEBUG=all /usr/bin/gjs -m /usr/lib/ship-demo/gjs.js "$@"\n',
            );
        });
        runCliSync(CLI_ENTRY, ['ship', '--skip-build'], { cwd: dir });
        const launcher = readFileSync(join(dir, 'ship', 'stage', 'bin', 'ship-demo'), 'utf-8');
        assert.match(launcher, /exec env G_MESSAGES_DEBUG=all \/usr\/bin\/gjs -m/);
        assert.ok(existsSync(join(dir, 'ship', 'out', 'ship-demo-1.2.3-1.noarch.rpm')));
    });

    it('a `--app gjs` project with a Node bundle beside it depends on gjs alone', () => {
        // `discoverPayload` stages the WHOLE directory beside the bundle, and
        // `dist/<name>.gjs.js` next to `dist/<name>.node.mjs` is the layout
        // `resolve-gjs-entry.ts` documents as normal. Both files are therefore in
        // the payload; only one of them is what the launcher runs.
        const dir = scaffold(join(tmpDir, 'gjs-with-node-sibling'), (pkg, at) => {
            writeFileSync(join(at, 'dist', 'app.node.mjs'), NODE_BUNDLE);
        });
        runCliSync(CLI_ENTRY, ['ship', '--skip-build'], { cwd: dir });

        const staged = listPayload(join(dir, 'ship', 'stage'));
        assert.ok(staged.includes('lib/ship-demo/app.node.mjs'), 'the sibling must really be staged');
        assert.match(readFileSync(join(dir, 'ship', 'stage', 'bin', 'ship-demo'), 'utf-8'), /exec gjs -m/);

        if (!probe('rpm')) return;
        const requires = execFileSync(
            'rpm',
            ['-qp', '--requires', join(dir, 'ship', 'out', 'ship-demo-1.2.3-1.noarch.rpm')],
            { encoding: 'utf-8' },
        );
        assert.match(requires, /^gjs >= 1\.86$/m);
        assert.doesNotMatch(requires, /nodejs/);
    });

    it('resolves the runtime PER TARGET, so a windows override leaves the Linux package on gjs', () => {
        // THE CLASS THIS GUARDS is not the override — it is a generator reading a
        // PROJECT-wide field where a per-target one was meant. `gjsify.app`
        // carried two questions on one field: which runtime the app needs, and
        // which formats a target can build. Measured before #1486, on exactly this
        // project shape: `gjsify ship darwin --stage` and `ship windows --stage`
        // reported `formats (none — … need gjsify.app: "node")`, and setting that
        // field to get them flipped the LINUX deb from `Depends: gjs (>= 1.86)` to
        // `Depends: nodejs (>= 24)` — which apt refuses on trixie, Ubuntu 24.04 and
        // Ubuntu 26.04. A macOS decision made a Linux package uninstallable.
        //
        // Both halves in ONE test, because either alone passes for the wrong
        // reason: the Linux half alone passes on a project that never mentions
        // windows, and the windows half alone passes under `gjsify.app: "node"`,
        // which is the state the defect forced.
        const dir = scaffold(join(tmpDir, 'per-target-runtime'), (pkg, at) => {
            pkg.gjsify.app = 'gjs';
            pkg.gjsify.ship.app = { win32: 'node' };
            // The sibling a cross-OS project really builds — and the entry the
            // win32 target hands the runtime it just chose. Declaring only the
            // runtime is what #1545 measured: the launcher moved to `node`, the
            // payload stayed on `gjsify.main`, and the artifact died on its first
            // import. This test used to encode that state as a passing case.
            pkg.gjsify.ship.bundle = { win32: 'dist/app.node.mjs' };
            writeFileSync(join(at, 'dist', 'app.node.mjs'), NODE_BUNDLE);
        });

        // ── the target that said NOTHING, and must therefore have changed nothing
        runCliSync(CLI_ENTRY, ['ship', 'linux', '--skip-build', '--out', 'ship-linux'], { cwd: dir });
        assert.match(readFileSync(join(dir, 'ship-linux', 'stage', 'bin', 'ship-demo'), 'utf-8'), /exec gjs -m /);
        // …except for the one thing a per-target entry DOES change here: the
        // win32 bundle is not in the Linux payload. `gjs` cannot load it, and the
        // test above proves an UNDECLARED sibling is still carried, so this
        // asserts the declaration and not the directory walk.
        assert.ok(
            !listPayload(join(dir, 'ship-linux', 'stage')).includes('lib/ship-demo/app.node.mjs'),
            'the win32 entry must not ship inside the Linux package',
        );

        if (probe('ar') && probe('tar')) {
            const extracted = join(tmpDir, 'per-target-deb');
            mkdirSync(extracted, { recursive: true });
            execFileSync('ar', ['x', join(dir, 'ship-linux', 'out', 'ship-demo_1.2.3-1_all.deb')], { cwd: extracted });
            execFileSync('tar', ['xzf', 'control.tar.gz'], { cwd: extracted });
            const control = readFileSync(join(extracted, 'control'), 'utf-8');
            assert.match(control, /^Depends: .*gjs \(>= 1\.86\)/m);
            // `nodejs` and not `nodejs \(>= 24\)`: ANY Node dependency here is the
            // defect, whatever floor it carries.
            assert.doesNotMatch(control, /nodejs/);
        }
        if (probe('rpm')) {
            const requires = execFileSync(
                'rpm',
                ['-qp', '--requires', join(dir, 'ship-linux', 'out', 'ship-demo-1.2.3-1.noarch.rpm')],
                { encoding: 'utf-8' },
            );
            assert.match(requires, /^gjs >= 1\.86$/m);
            assert.doesNotMatch(requires, /nodejs/);
        }

        // ── and the target that DID say node, which is why its formats exist
        const staged = runCliSync(CLI_ENTRY, ['ship', 'windows', '--skip-build', '--stage', '--out', 'ship-windows'], {
            cwd: dir,
        });
        const manifest = JSON.parse(readFileSync(join(dir, 'ship-windows', 'stage', STAGE_MANIFEST_FILE), 'utf-8'));
        assert.ok(
            manifest.formats.includes('windows-dir'),
            `windows-dir must be offered, got: ${manifest.formats.join(', ') || '(none)'}`,
        );
        // The RESOLVED value is what crosses to the packing host: `--from-stage`
        // has no project and must not have to resolve anything again.
        assert.equal(manifest.settings.app, 'node');
        // And the override is SAID. One that silently changes the launcher, the
        // dependency and the format list is one nobody can tell from the default.
        assert.match(staged, /`gjsify\.ship\.app\.win32` overrides `gjsify\.app: "gjs"`/);
    });

    it('the Linux package follows its OWN target, and not the project-wide field', () => {
        // THE DISCRIMINATING DIRECTION, and the test above does not have it. There,
        // `gjsify.app` is `gjs` and so is the Linux answer, so a generator that
        // regressed to reading the project field would still emit `Depends: gjs`
        // and the assertion would pass having distinguished nothing. Here the two
        // DISAGREE: the project says node, this target says gjs, and only a
        // generator reading its own target's resolved runtime can get it right.
        const dir = scaffold(join(tmpDir, 'linux-overrides-project'), (pkg, at) => {
            pkg.gjsify.app = 'node';
            pkg.gjsify.ship.app = { linux: 'gjs' };
            writeFileSync(join(at, 'dist', 'app.node.mjs'), NODE_BUNDLE);
        });
        runCliSync(CLI_ENTRY, ['ship', '--skip-build'], { cwd: dir });

        assert.match(readFileSync(join(dir, 'ship', 'stage', 'bin', 'ship-demo'), 'utf-8'), /exec gjs -m /);
        if (!probe('rpm')) return;
        const requires = execFileSync('rpm', ['-qp', '--requires', rpmPath(dir)], { encoding: 'utf-8' });
        assert.match(requires, /^gjs >= 1\.86$/m);
        assert.doesNotMatch(requires, /nodejs/);
    });

    it('refuses a payload file that would shadow the stage manifest', () => {
        // `extraFiles` can name any prefix-relative destination, and the stage root holds exactly
        // one file that is not payload. A collision there would either pack the manifest or lose
        // the closure that makes the tree packable on another host.
        const dir = scaffold(join(tmpDir, 'shadow-manifest'), (pkg) => {
            pkg.gjsify.ship.extraFiles = { [STAGE_MANIFEST_FILE]: 'LICENSE' };
        });
        const result = runCliExpectingFailure(dir);
        assert.match(result, new RegExp(STAGE_MANIFEST_FILE.replace(/\./g, '\\.')));
        assert.match(result, /extraFiles/);
    });

    it('refuses a schema that would collide in the shared system directory', () => {
        const dir = scaffold(join(tmpDir, 'bad-schema'));
        rmSync(join(dir, 'data', `${APP_ID}.gschema.xml`));
        writeFileSync(join(dir, 'data', 'settings.gschema.xml'), '<schemalist/>\n');
        assert.match(runCliExpectingFailure(dir), /must be named/);
    });

    // ── the licence ───────────────────────────────────────────────────────
    //
    // `.deb: the Debian copyright overlay is where policy wants it` above has
    // passed since the packer landed, and gjsify's own `.deb` shipped without
    // that copyright the whole time. The assertion was right and the FIXTURE was
    // not: every project scaffolded here is a single package carrying its own
    // LICENSE, and gjsify is not that shape — `packages/infra/cli` has no
    // LICENSE, the text is one file at the repository root, and discovery looked
    // in the package directory only. A green assertion on an unrepresentative
    // fixture is the version of green-CI-that-checked-nothing that survives
    // review, because nothing about it looks weak.

    it('takes the licence from the repository root when the package carries none', () => {
        const root = join(tmpDir, 'mono');
        const dir = scaffold(join(root, 'packages', 'app'));
        rmSync(join(dir, 'LICENSE'));
        // A FILE, not a directory: that is what `.git` is in a git worktree, and
        // it marks the top of the climb in either spelling.
        writeFileSync(join(root, '.git'), 'gitdir: elsewhere\n');
        writeFileSync(join(root, 'LICENSE'), 'MIT License\n\nRoot terms.\n');
        runCliSync(CLI_ENTRY, ['ship', '--skip-build', '--target', 'deb'], { cwd: dir });

        // Read off the materialised overlay rather than out of the `.deb`: this
        // needs no `ar` and no `tar`, so it cannot degrade into a silent skip on
        // a runner that lacks them — and the same bytes go into the archive.
        const copyright = join(dir, 'ship', 'overlay', 'deb', 'share', 'doc', 'ship-demo', 'copyright');
        assert.ok(existsSync(copyright), 'no copyright overlay was rendered');
        // The ROOT text specifically. A copyright rendered from some other file
        // would satisfy an existence check and still be the wrong licence.
        assert.match(readFileSync(copyright, 'utf-8'), /Root terms\./);
    });

    it('refuses a project with no licence anywhere, rather than packaging one without', () => {
        const dir = scaffold(join(tmpDir, 'no-licence'));
        rmSync(join(dir, 'LICENSE'));
        // No `.git` and no workspace root above a tmpdir, so the climb has
        // nowhere to go — which is the case that must fail, not fall back.
        assert.match(runCliExpectingFailure(dir), /share\/doc\/ship-demo\/copyright/);
    });

    // ── helpers ───────────────────────────────────────────────────────────

    function debPath(dir = projectDir) {
        return join(dir, 'ship', 'out', 'ship-demo_1.2.3-1_all.deb');
    }

    function rpmPath(dir = projectDir) {
        return join(dir, 'ship', 'out', 'ship-demo-1.2.3-1.noarch.rpm');
    }

    function runCliExpectingFailure(cwd, extraArgs = []) {
        let failed = false;
        let output = '';
        try {
            runCliSync(CLI_ENTRY, ['ship', '--skip-build', ...extraArgs], { cwd });
        } catch (error) {
            failed = true;
            output = `${error.stdout ?? ''}${error.stderr ?? ''}`;
        }
        // `assert.fail` OUTSIDE the try. Inside it, its own AssertionError is
        // caught by the very `catch` below and turned into an empty `output`,
        // so a test that should have reported "the command SUCCEEDED" instead
        // reports "the output did not match" — the failure names the wrong thing.
        if (!failed) assert.fail('expected `gjsify ship` to fail');
        return output;
    }

    function extractDeb() {
        const dir = join(tmpDir, 'deb-extract');
        if (existsSync(join(dir, 'control'))) return dir;
        rmSync(dir, { recursive: true, force: true });
        mkdirSync(dir, { recursive: true });
        execFileSync('ar', ['x', debPath()], { cwd: dir });
        execFileSync('tar', ['xzf', 'control.tar.gz'], { cwd: dir });
        return dir;
    }

    function readControlFile(name) {
        return readFileSync(join(extractDeb(), name), 'utf-8');
    }

    function readDataListing() {
        const output = execFileSync('tar', ['tvzf', join(extractDeb(), 'data.tar.gz')], { encoding: 'utf-8' });
        return output
            .trim()
            .split('\n')
            .map((line) => {
                const parts = line.trim().split(/\s+/);
                return { mode: parts[0], owner: parts[1], name: parts[parts.length - 1], kind: parts[0][0] };
            });
    }
});

// ── a hand-written metainfo (ADR 0151) ──────────────────────────────────────
//
// The rendered path is covered above. What is asserted here is the other one: the file the
// project wrote is the component, byte for byte, in the stage and after the stage crossed
// `--from-stage`, and a file that is not this package's is refused before anything is staged.

describe('CLI ship E2E: hand-written metainfo', { timeout: 5 * 60 * 1000 }, () => {
    let tmpDir;

    const handFile = (id, launchable) =>
        `<?xml version="1.0" encoding="UTF-8"?>
<component type="desktop-application">
  <id>${id}</id>
  <metadata_license>CC0-1.0</metadata_license>
  <project_license>MIT</project_license>
  <url type="homepage">https://example.org/ship-demo</url>
  <developer id="org.example"><name>Example Dev</name></developer>
  <content_rating type="oars-1.1"/>
  <name>Ship Demo</name>
  <name xml:lang="de">Schiffsdemo</name>
  <summary>Prove that gjsify ship works</summary>
  <description><p>A hand written component that the packer must stage exactly as the project wrote it.</p><p xml:lang="de">Von Hand geschrieben.</p></description>
  <launchable type="desktop-id">${launchable}</launchable>
  <screenshots>
    <screenshot type="default" environment="gnome:dark"><image>https://example.org/a.png</image></screenshot>
  </screenshots>
  <releases><release version="1.2.3" date="2026-01-01"/></releases>
</component>
`;

    const project = (name, xml, mutate) => {
        const dir = scaffold(join(tmpDir, name), (pkg, root) => {
            pkg.gjsify.ship.metainfo = 'data/hand.metainfo.xml';
            mutate?.(pkg);
            writeFileSync(join(root, 'data', 'hand.metainfo.xml'), xml);
        });
        return dir;
    };

    before(() => {
        tmpDir = mkdtempSync(join(tmpdir(), 'gjsify-e2e-ship-hand-'));
    });
    after(() => {
        if (!process.env.GJSIFY_E2E_KEEP_TEMP) rmSync(tmpDir, { recursive: true, force: true });
    });

    it('stages the file unchanged, and it crosses --from-stage', () => {
        const xml = handFile(APP_ID, `${APP_ID}.desktop`);
        const dir = project('hand', xml);
        runCliSync(CLI_ENTRY, ['ship', '--skip-build', '--stage'], { cwd: dir });
        const staged = join(dir, 'ship', 'stage', 'share', 'metainfo', `${APP_ID}.metainfo.xml`);
        assert.equal(readFileSync(staged, 'utf-8'), xml);
        // The desktop entry is still rendered.
        assert.ok(existsSync(join(dir, 'ship', 'stage', 'share', 'applications', `${APP_ID}.desktop`)));
        if (probe('appstreamcli')) {
            execFileSync('appstreamcli', ['validate', '--no-net', staged], { stdio: 'pipe' });
        }
        const out = join(tmpDir, 'packed');
        runCliSync(CLI_ENTRY, ['ship', '--from-stage', join(dir, 'ship', 'stage'), '--target', 'deb', '--out', out], {
            cwd: tmpDir,
        });
        assert.ok(existsSync(out));
    });

    it('refuses an <id> that is not the appId, before staging', () => {
        const dir = project('wrong-id', handFile('org.example.Other', `${APP_ID}.desktop`));
        const said = shipExpectingFailure(['ship', '--skip-build', '--stage'], dir);
        assert.match(said, /org\.example\.Other/);
        assert.ok(!existsSync(join(dir, 'ship', 'stage')));
    });

    it('refuses a launchable that is not <appId>.desktop', () => {
        const dir = project('wrong-launchable', handFile(APP_ID, 'other.desktop'));
        assert.match(shipExpectingFailure(['ship', '--skip-build', '--stage'], dir), /other\.desktop/);
    });

    it('refuses ship.metainfo next to ship.releases', () => {
        const dir = project('conflict', handFile(APP_ID, `${APP_ID}.desktop`), (pkg) => {
            pkg.gjsify.ship.releases = [{ version: '1.2.3', date: '2026-01-01' }];
        });
        assert.match(shipExpectingFailure(['ship', '--skip-build', '--stage'], dir), /both describe the releases/);
    });
});
