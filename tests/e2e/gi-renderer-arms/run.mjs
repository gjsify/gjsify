// E2E for the ADR 0034 stage 9 `gi://` arms — `gjsify build --gi-renderer` on
// `--app browser` and `--app nativescript`.
//
// WHAT THIS EXISTS FOR. `gi://Ns?version=X` already resolves on three of the four build
// targets: natively on `--app gjs`, through `requireGi` on `--app node`, and to an EMPTY
// MODULE on `--app browser` / `--app nativescript`. The empty one is a silent defect the
// moment the import is real: `Adw.ActionRow` is `undefined`, and a class extending it
// throws `Class extends value undefined is not a constructor or null` — measured on both
// targets before the arm existed, and the exact string ADR 0034's stage table predicted.
// The `redControl` row below builds the same fixture WITHOUT the flag and asserts that
// failure verbatim, so it never becomes a claim about the past.
//
// WHY THE CONTROL IS LOAD-BEARING RATHER THAN DECORATIVE. Neither target's runtime exists
// on a Node test host, so `probe-runner.mjs` stubs one (see its header). A stub that
// answers everything could in principle be what makes a green row green — and the control
// is the measurement that rules it out: same stub, same fixture, arm off, and the widget
// class is still `undefined`. A stub cannot invent a constructor.
//
// WHAT A BUILD-AND-EVAL LEG DOES NOT PROVE. It never runs on a browser engine or on the
// NativeScript V8 runtime, so nothing here says an `<adw-action-row>` LAYS OUT or that a
// `GridLayout` measures. `tests/browser/` and `tests/integration/nativescript/` are those
// venues, and `ns-bridge-bundles`' header states the same limit for its own leg.
//
// The CLI is driven from its Node entry with the monorepo as cwd, like `ns-bridge-bundles`:
// the fixtures are IN the repository so the renderer packages resolve through the same
// workspace edges a consumer's `node_modules` would provide. That needs a BUILT tree.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MONOREPO_ROOT, e2eSkipReason } from '../helpers.mjs';

const SUITE = 'gi-renderer-arms';
const CLI_ENTRY = join(MONOREPO_ROOT, 'packages/infra/cli/lib/index.js');
const SUITE_DIR = join(MONOREPO_ROOT, 'tests/e2e', SUITE);
const FIXTURES = join(SUITE_DIR, 'fixtures');
const RUNNER = join(SUITE_DIR, 'probe-runner.mjs');

/** `@gjsify/adwaita-web`'s `.` export is `src/index.ts`, but its styles are generated. */
const WEB_BUILT = join(MONOREPO_ROOT, 'packages/web/adwaita-web/src/styles.generated.ts');
const NS_BUILT = join(MONOREPO_ROOT, 'packages/nativescript-bridge/adwaita/lib/esm/index.js');

/**
 * The two arms, exactly as `GI_RENDERERS` in `@gjsify/resolve-npm` declares them. Spelled
 * here so the suite states what it EXPECTS rather than importing the table it is testing —
 * a check reading its subject's own table agrees with it by construction.
 */
const ARMS = [
    {
        app: 'browser',
        renderer: '@gjsify/adwaita-web',
        namespaces: {
            Adw: '1',
            Gtk: '4.0',
            GObject: '2.0',
            Gio: '2.0',
            GLib: '2.0',
            Gdk: '4.0',
            Graphene: '1.0',
            Pango: '1.0',
            GtkSource: '5',
        },
    },
    {
        app: 'nativescript',
        renderer: '@gjsify/adwaita-nativescript',
        namespaces: {
            Adw: '1',
            Gtk: '4.0',
            GObject: '2.0',
            Gio: '2.0',
            GLib: '2.0',
            Gdk: '4.0',
            Graphene: '1.0',
            Pango: '1.0',
            GtkSource: '5',
        },
    },
];

const GTKSOURCE_NS_BUILT = join(MONOREPO_ROOT, 'packages/nativescript-bridge/gtksource/lib/esm/index.js');

const skip = e2eSkipReason(SUITE, [
    ['the CLI is built (`gjsify run build:infra`)', existsSync(CLI_ENTRY)],
    ['@gjsify/adwaita-web is built (`gjsify workspace @gjsify/adwaita-web build`)', existsSync(WEB_BUILT)],
    ['@gjsify/adwaita-nativescript is built', existsSync(NS_BUILT)],
]);

describe('gjsify build --gi-renderer: the gi:// arms', { timeout: 15 * 60 * 1000, skip }, () => {
    let tmpDir;

    before(() => {
        tmpDir = mkdtempSync(join(tmpdir(), `gjsify-e2e-${SUITE}-`));
        console.log(`  tmp dir: ${tmpDir}`);
    });

    after(() => {
        if (process.env.GJSIFY_E2E_KEEP_TEMP) console.log(`  keeping tmp dir: ${tmpDir}`);
        else if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
    });

    /** Build one fixture; returns the process result plus the outfile path. */
    function build(fixture, app, { arm = true, name = fixture } = {}) {
        const outDir = mkdtempSync(join(tmpDir, `${app}-`));
        const outFile = join(outDir, `${name.replace(/\W+/g, '-')}.mjs`);
        const result = spawnSync(
            process.execPath,
            [
                CLI_ENTRY,
                'build',
                join(FIXTURES, fixture),
                '--app',
                app,
                ...(arm ? ['--gi-renderer'] : []),
                '--outfile',
                outFile,
            ],
            { cwd: MONOREPO_ROOT, encoding: 'utf-8', timeout: 5 * 60 * 1000 },
        );
        return { ...result, outFile, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
    }

    /** Evaluate a built bundle in a child process under the target's stub host. */
    function evaluate(outFile, app, mode = 'load') {
        // The template mode loads `ns-core.mts` as TypeScript. It stays erasable syntax, because
        // Node 26.11 dropped `--experimental-transform-types` and only strips types.
        const flags = mode === 'template' || mode === 'application' ? ['--no-warnings'] : [];
        const result = spawnSync(process.execPath, [...flags, RUNNER, app, outFile, mode], {
            cwd: MONOREPO_ROOT,
            encoding: 'utf-8',
            timeout: 2 * 60 * 1000,
        });
        assert.equal(result.status, 0, `probe-runner failed for ${outFile}\n${result.stdout}\n${result.stderr}`);
        try {
            return JSON.parse(result.stdout);
        } catch {
            throw new Error(`probe-runner printed no JSON for ${outFile}\n${result.stdout}\n${result.stderr}`);
        }
    }

    for (const arm of ARMS) {
        const { app, renderer } = arm;

        // The red the ADR predicted, kept as a permanent row. It is also the control on the
        // stub host: the SAME host, the SAME fixture, and the widget class is undefined.
        it(`--app ${app} without the flag still resolves gi://Adw to an empty module`, () => {
            const built = build('probe.ts', app, { arm: false, name: 'red-control' });
            assert.equal(built.status, 0, `red control failed to build\n${built.output}`);
            const report = evaluate(built.outFile, app);
            assert.equal(
                report.loaded,
                false,
                `the arm-off bundle loaded; the empty module is gone: ${JSON.stringify(report)}`,
            );
            assert.match(
                report.error,
                /Class extends value undefined/,
                `expected the ADR's predicted failure, got ${report.error}`,
            );
        });

        it(`--app ${app} --gi-renderer resolves gi://Adw?version=1 to ${renderer}`, () => {
            const built = build('probe.ts', app);
            assert.equal(built.status, 0, `build failed\n${built.output}`);
            assert.ok(existsSync(built.outFile) && statSync(built.outFile).size > 0, 'bundle missing or empty');

            const bundle = readFileSync(built.outFile, 'utf-8');
            // The arm substitutes a module; it must not leave the specifier behind — the
            // same rule `app-browser` and `ns-bridge-bundles` hold over their own bundles,
            // and read the same way, as text. Because it is text, THIS assertion is also
            // the only thing forbidding the arm's emitted refusal from quoting a `gi://`
            // URL: those two suites never pass `--gi-renderer`, so the arm's diagnostics
            // cannot reach them. The `textual-mention` row below is where the two answers
            // — "no import survived" and "these four characters are absent" — come apart.
            assert.ok(!bundle.includes('gi://'), 'the bundle leaks a gi:// specifier');
            assert.ok(!bundle.includes('@girs/'), 'the bundle leaks an @girs/* specifier');

            const report = evaluate(built.outFile, app);
            assert.equal(report.error, null, `bundle failed to evaluate: ${report.error}`);
            assert.equal(report.kind, 'function', 'Adw.ActionRow is not a constructor');
            assert.equal(
                report.protoIdentity,
                true,
                'the subclass does not extend the namespace member it was taken from',
            );

            if (app === 'browser') {
                // ADR 0034 § 6's assertion, by identity rather than by class name — the
                // build minifies, so a name comparison would be measuring the minifier.
                assert.equal(
                    report.registeredIdentity,
                    true,
                    `Adw.ActionRow is not the constructor registered as <adw-action-row> (${report.registrySize} elements defined)`,
                );
                assert.equal(
                    report.constructed,
                    true,
                    `new Adw.ActionRow() did not produce an element: ${report.constructError}`,
                );
            } else {
                // The NativeScript half of the same question: the class came from a module
                // that subclasses the runtime's own core, which is what a renderer is.
                assert.equal(
                    report.reachesCore,
                    true,
                    'Adw.ActionRow does not descend from an @nativescript/core class',
                );
                assert.match(
                    bundle,
                    /import\s*\{[^}]*\}\s*from\s*["']@nativescript\/core["']/,
                    'the NS core peer was inlined or resolved away',
                );
            }
        });

        it(`--app ${app} --gi-renderer answers gi://Gtk?version=4.0 as well`, () => {
            const built = build('gtk-probe.ts', app);
            assert.equal(built.status, 0, `build failed\n${built.output}`);
            const report = evaluate(built.outFile, app);
            assert.equal(report.error, null, `bundle failed to evaluate: ${report.error}`);
            assert.equal(report.kind, 'function', 'Gtk.Button is not a constructor');
            assert.equal(
                report.protoIdentity,
                true,
                'the subclass does not extend the namespace member it was taken from',
            );
        });

        it(`--app ${app} --gi-renderer answers gi://GObject?version=2.0 and registers a class`, () => {
            const built = build('gobject-class.ts', app, { name: 'gobject-class' });
            assert.equal(built.status, 0, `build failed\n${built.output}`);
            const report = evaluate(built.outFile, app);
            assert.equal(report.error, null, `bundle failed to evaluate: ${report.error}`);
            assert.equal(report.kind, 'function', 'GObject.registerClass is not a function');
            assert.equal(report.descends, true, 'the registered class does not descend from Gtk.Button');
        });

        it(`--app ${app} --gi-renderer builds a registered class from a .blp?template`, () => {
            const built = build('gobject-class.ts', app, { name: 'gobject-template' });
            assert.equal(built.status, 0, `build failed\n${built.output}`);
            const report = evaluate(built.outFile, app, 'template');
            assert.equal(report.templateError, undefined, `the template did not build: ${report.templateError}`);
            assert.deepEqual(report.template, {
                initial: false,
                propertyToChild: true,
                childToProperty: false,
                copies: 1,
            });
        });

        it(`--app ${app} --gi-renderer answers gi://Gio?version=2.0 and runs an application`, () => {
            const built = build('application.ts', app, { name: 'gio-application' });
            assert.equal(built.status, 0, `build failed\n${built.output}`);
            const report = evaluate(built.outFile, app, 'application');
            assert.equal(report.error, null, `bundle failed to evaluate: ${report.error}`);
            assert.equal(report.kind, 'function', 'Gio.Application is not a function');
            assert.equal(report.applicationError, undefined, `the run failed: ${report.applicationError}`);
            assert.deepEqual(report.application, {
                chain: true,
                id: 'org.gjsify.GiArmsProbe',
                seen: ['startup', 'activate'],
                code: 0,
                windowApplication: true,
            });
        });

        it(`--app ${app} --gi-renderer answers gi://GLib?version=2.0 and runs its timers`, () => {
            const built = build('glib-timers.ts', app, { name: 'glib-timers' });
            assert.equal(built.status, 0, `build failed\n${built.output}`);
            const report = evaluate(built.outFile, app, 'application');
            assert.equal(report.error, null, `bundle failed to evaluate: ${report.error}`);
            assert.equal(report.kind, 'function', 'GLib.timeout_add is not a function');
            assert.equal(report.applicationError, undefined, `the run failed: ${report.applicationError}`);
            assert.deepEqual(report.application, { runs: 3, idled: true, removed: true, refusesMainLoop: true });
        });

        it(`--app ${app} --gi-renderer answers gi://Gdk?version=4.0 and publishes a string clipboard`, () => {
            const built = build('gdk-clipboard.ts', app, { name: 'gdk-clipboard' });
            assert.equal(built.status, 0, `build failed\n${built.output}`);
            const report = evaluate(built.outFile, app, 'application');
            assert.equal(report.error, null, `bundle failed to evaluate: ${report.error}`);
            assert.equal(report.kind, 'function', 'Gdk.ContentProvider.new_for_value is not a function');
            assert.equal(report.applicationError, undefined, `the run failed: ${report.applicationError}`);
            assert.deepEqual(report.application, {
                accepted: true,
                text: 'hello',
                offersString: true,
                refusesCursor: true,
            });
        });

        it(`--app ${app} --gi-renderer answers gi://Graphene?version=1.0 with a Point`, () => {
            const built = build('graphene-point.ts', app, { name: 'graphene-point' });
            assert.equal(built.status, 0, `build failed\n${built.output}`);
            const report = evaluate(built.outFile, app, 'application');
            assert.equal(report.error, null, `bundle failed to evaluate: ${report.error}`);
            assert.equal(report.kind, 'function', 'Graphene.Point.zero is not a function');
            assert.equal(report.applicationError, undefined, `the run failed: ${report.applicationError}`);
            assert.deepEqual(report.application, {
                zero: [0, 0],
                made: [3, -4],
                refusesMatrix: true,
            });
        });

        it(`--app ${app} --gi-renderer answers gi://Pango?version=1.0 and the desktop members of GLib`, () => {
            const built = build('pango-glib.ts', app, { name: 'pango-glib' });
            assert.equal(built.status, 0, `build failed\n${built.output}`);
            const report = evaluate(built.outFile, app, 'application');
            assert.equal(report.error, null, `bundle failed to evaluate: ${report.error}`);
            assert.equal(report.applicationError, undefined, `the run failed: ${report.applicationError}`);
            assert.deepEqual(report.application, { end: 3, decoded: [104, 105], type: 's', refusesLayout: true });
        });

        it(`--app ${app} --gi-renderer opens, reads and saves through Gtk.FileDialog`, () => {
            const built = build('file-chooser.ts', app, { name: 'file-chooser' });
            assert.equal(built.status, 0, `build failed\n${built.output}`);
            const report = evaluate(built.outFile, app, 'application');
            assert.equal(report.error, null, `bundle failed to evaluate: ${report.error}`);
            assert.equal(report.kind, 'function', 'Gtk.FileDialog is not a class');
            assert.equal(report.applicationError, undefined, `the run failed: ${report.applicationError}`);
            assert.deepEqual(report.application, {
                openedName: 'demo.asm',
                text: 'LDA #$01',
                savedName: 'out.asm',
                written: 'BRK',
                committed: true,
                refusesUri: true,
            });
        });

        it(`--app ${app} --gi-renderer answers the path, action-group and style-manager helpers`, () => {
            const built = build('gtksource-helpers.ts', app, { name: 'gtksource-helpers' });
            assert.equal(built.status, 0, `build failed\n${built.output}`);
            const report = evaluate(built.outFile, app, 'application');
            assert.equal(report.error, null, `bundle failed to evaluate: ${report.error}`);
            assert.equal(report.kind, 'function', 'GLib.build_filenamev is not a function');
            assert.equal(report.applicationError, undefined, `the run failed: ${report.applicationError}`);
            assert.deepEqual(report.application, {
                joined: 'a/b/c',
                max: 4294967295,
                dirs: ['string', true],
                ran: ['copy'],
                sameManager: true,
                dark: 'boolean',
                refusesHomeDir: true,
            });
        });

        it(`--app ${app} --gi-renderer carries @girs/adw-1 through to the same namespace`, () => {
            const withArm = build('girs-probe.ts', app, { name: 'girs-on' });
            assert.equal(withArm.status, 0, `build failed\n${withArm.output}`);
            assert.equal(evaluate(withArm.outFile, app).kind, 'function', '@girs/adw-1 did not reach the renderer');

            // The other side of the `emptyGirs` carve-out: without the arm, `@girs/*` is
            // the empty module and the same file compiles to `typeof {}.ActionRow`.
            const withoutArm = build('girs-probe.ts', app, { arm: false, name: 'girs-off' });
            assert.equal(withoutArm.status, 0, `control build failed\n${withoutArm.output}`);
            assert.equal(
                evaluate(withoutArm.outFile, app).kind,
                'undefined',
                '@girs/adw-1 was not emptied without the arm',
            );
        });

        it(`--app ${app} --gi-renderer refuses a namespace with no renderer, by name`, () => {
            const built = build('unanswered-namespace.ts', app);
            assert.notEqual(built.status, 0, `an unanswerable namespace built anyway\n${built.output}`);
            assert.match(built.output, /gi:\/\/Soup/, 'the refusal does not name the specifier it refused');
            assert.ok(built.output.includes(renderer), `the refusal does not name ${renderer}`);
            for (const namespace of Object.keys(arm.namespaces)) {
                assert.ok(built.output.includes(namespace), `the refusal does not say it answers ${namespace}`);
            }

            // And the pre-arm behaviour is untouched: the same import is still a silent
            // empty module for a build that did not ask for the arm.
            const control = build('unanswered-namespace.ts', app, { arm: false, name: 'unanswered-off' });
            assert.equal(control.status, 0, `the flag-less build stopped accepting gi://Soup\n${control.output}`);
        });

        it(`--app ${app} builds an &optional namespace with no renderer as undefined`, () => {
            for (const [flag, adw] of [
                [true, 'function'],
                [false, 'undefined'],
            ]) {
                const built = build('optional-namespace.ts', app, { arm: flag, name: `optional-${flag}` });
                assert.equal(built.status, 0, `build failed (arm: ${flag})\n${built.output}`);
                const report = evaluate(built.outFile, app, 'application');
                assert.equal(report.error, null, `bundle failed to evaluate: ${report.error}`);
                assert.deepEqual(report.application, { absent: true, adw }, `arm: ${flag}`);
            }
        });

        it(`--app ${app} --gi-renderer refuses a version it does not answer, by name`, () => {
            const built = build('wrong-version.ts', app);
            assert.notEqual(built.status, 0, `a mismatched ?version= built anyway\n${built.output}`);
            assert.match(built.output, /version 2/, 'the refusal does not name the version that was asked for');
            assert.match(built.output, /version 1/, 'the refusal does not name the version it answers');
        });

        // The two refusals above act on SPECIFIERS. This row is the other half of that
        // sentence: the same two strings, sitting in the source as literals, must be left
        // alone. A text-shaped arm would fail this build twice over.
        it(`--app ${app} --gi-renderer refuses gi:// imports, not gi:// text`, () => {
            const built = build('textual-mention.ts', app, { name: 'textual' });
            assert.equal(built.status, 0, `a gi:// string literal was read as an import\n${built.output}`);

            const bundle = readFileSync(built.outFile, 'utf-8');
            assert.match(bundle, /gi:\/\/Soup\?version=3\.0/, 'the unanswerable-namespace literal did not survive');
            assert.match(bundle, /gi:\/\/Adw\?version=9/, 'the wrong-version literal did not survive');

            // The leak guard in the `resolves gi://Adw` row reads `bundle.includes('gi://')`.
            // This bundle carries those four characters and is nevertheless clean, and the
            // proof that no occurrence is an import is the build's own exit code, not a second
            // reading of the same bytes: the arm refuses BOTH of these specifiers, so an
            // import-shaped one could not have produced a status of 0. A substring is not
            // an import — `status/open-todos/README.md` argues the guards from this bundle.
            assert.ok(
                bundle.includes('gi://'),
                'the fixture no longer puts a gi:// substring in the bundle, so this row measures nothing',
            );

            // …and the real import beside the literals still landed on the arm, so the row
            // cannot go green by the arm being absent.
            const report = evaluate(built.outFile, app);
            assert.equal(report.error, null, `bundle failed to evaluate: ${report.error}`);
            assert.equal(report.kind, 'function', 'the real gi:// import did not reach the renderer');
            assert.equal(report.protoIdentity, true, 'the subclass does not extend the namespace member');
        });

        it(`--app ${app} --gi-renderer refuses an absent MEMBER by name, at runtime`, () => {
            const built = build('absent-member.ts', app);
            assert.equal(built.status, 0, `build failed\n${built.output}`);
            const report = evaluate(built.outFile, app, 'member');
            assert.notEqual(report.refusal, null, 'reading an absent namespace member returned silently');
            assert.match(report.refusal, /SwipeTracker/, 'the refusal does not name the member');
            assert.ok(report.refusal.includes(renderer), `the refusal does not name ${renderer}`);
            // It has to print what IS there — a refusal that only says "no" leaves the
            // caller with nothing to correct the import to.
            assert.match(report.refusal, /ActionRow/, 'the refusal does not print the members that exist');
        });
    }

    // A renderer is installed on its own: whatever its sources import, a package manager has to
    // bring along. An OPTIONAL peer is left out, so a static import of one breaks that build.
    it('every package a renderer imports is installed with it', () => {
        for (const dir of ['packages/web/adwaita-web', 'packages/nativescript-bridge/adwaita']) {
            const root = join(MONOREPO_ROOT, dir);
            const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8'));
            const installed = new Set([pkg.name, ...Object.keys(pkg.dependencies ?? {})]);
            for (const peer of Object.keys(pkg.peerDependencies ?? {})) {
                if (!pkg.peerDependenciesMeta?.[peer]?.optional) installed.add(peer);
            }
            for (const file of readdirSync(join(root, 'src'), { recursive: true })) {
                if (!file.endsWith('.ts') || /\.(spec|d)\.ts$|(^|\/)(testing|conformance)\//.test(file)) continue;
                const source = readFileSync(join(root, 'src', file), 'utf-8');
                const specifiers = source.matchAll(
                    /^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?'(@gjsify\/[^/']+)[^']*'/gm,
                );
                for (const [, name] of specifiers) {
                    assert.ok(
                        installed.has(name),
                        `${dir}/src/${file} imports ${name}, which is not installed with it`,
                    );
                }
            }
        }
    });

    // ADR 0009: only the browser; the package's root imports `system` and `gettext`.
    it('--app browser --gi-renderer loads @gjsify/adwaita-app and runs its application', () => {
        const built = build('adwaita-app.ts', 'browser', { name: 'adwaita-app' });
        assert.equal(built.status, 0, `build failed\n${built.output}`);
        const report = evaluate(built.outFile, 'browser', 'application');
        assert.equal(report.error, null, `bundle failed to evaluate: ${report.error}`);
        assert.equal(report.kind, 'function', 'AdwaitaApp is not a class');
        assert.equal(report.applicationError, undefined, `the run failed: ${report.applicationError}`);
        assert.deepEqual(report.application, { seen: ['startup', 'about', 'quit', 'dialog'], code: 0 });
    });

    it('--app browser --gi-renderer answers shortcuts, Adw.SpinnerPaintable and Gio.Notification', () => {
        const built = build('shortcuts-notification.ts', 'browser', { name: 'shortcuts-notification' });
        assert.equal(built.status, 0, `build failed\n${built.output}`);
        const report = evaluate(built.outFile, 'browser', 'application');
        assert.equal(report.error, null, `bundle failed to evaluate: ${report.error}`);
        assert.equal(report.kind, 'function', 'Gtk.ShortcutController is not a class');
        assert.equal(report.applicationError, undefined, `the run failed: ${report.applicationError}`);
        assert.deepEqual(report.application, {
            trigger: '<Control>s|F2',
            action: 'action(win.save)',
            isTrigger: true,
            spinner: 1,
            refusesToSend: true,
        });
    });

    // `--app gjs` resolves with the `browser` condition as well, and must still get GNOME's shell.
    it('--app gjs builds @gjsify/adwaita-app from its root, not its browser entry', () => {
        const built = build('adwaita-app.ts', 'gjs', { arm: false, name: 'adwaita-app' });
        assert.equal(built.status, 0, `build failed\n${built.output}`);
        // The devtools export is wired by the root entry alone.
        assert.match(readFileSync(built.outFile, 'utf-8'), /org\.gjsify\.Devtools/);
    });

    // ADR 0094: both rows answer `GtkSource` — NativeScript out of its own package, the browser out of
    // the renderer's root barrel — and a member neither implements is refused by name.
    for (const app of ['nativescript', 'browser']) {
        it(`--app ${app} --gi-renderer answers gi://GtkSource?version=5 with init() and a view class`, () => {
            if (app === 'nativescript') {
                assert.ok(existsSync(GTKSOURCE_NS_BUILT), `${GTKSOURCE_NS_BUILT} is not built`);
            }
            const built = build('gtksource-probe.ts', app, { name: `gtksource-probe-${app}` });
            assert.equal(built.status, 0, `build failed\n${built.output}`);
            assert.ok(!readFileSync(built.outFile, 'utf-8').includes('gi://'), 'the bundle leaks a gi:// specifier');
            const report = evaluate(built.outFile, app);
            assert.equal(report.error, null, `bundle failed to evaluate: ${report.error}`);
            assert.equal(report.kind, 'function', 'GtkSource.init is not a function');
            assert.equal(report.initReturns, true, 'GtkSource.init() did not return undefined');
            assert.equal(report.protoIdentity, true, 'the subclass does not extend GtkSource.View');
            if (app === 'nativescript') {
                assert.equal(
                    report.reachesCore,
                    true,
                    'GtkSource.View does not descend from an @nativescript/core class',
                );
            }
        });

        it(`--app ${app} --gi-renderer refuses an absent GtkSource member by name, at runtime`, () => {
            const built = build('gtksource-absent.ts', app, { name: `gtksource-absent-${app}` });
            assert.equal(built.status, 0, `build failed\n${built.output}`);
            const report = evaluate(built.outFile, app, 'member');
            assert.notEqual(report.refusal, null, 'reading an absent GtkSource member returned silently');
            assert.match(report.refusal, /SearchContext/, 'the refusal does not name the member');
            assert.match(report.refusal, /LanguageManager/, 'the refusal does not print the members that exist');
        });
    }

    // ADR 0096 § 4: `./x.blp?template` is one specifier with one meaning per target.
    for (const arm of ARMS) {
        it(`--app ${arm.app} --gi-renderer serves ?template as the projected tree`, () => {
            const built = build('template-ok.ts', arm.app, { name: `template-ok-${arm.app}` });
            assert.equal(built.status, 0, `build failed\n${built.output}`);
            assert.ok(!readFileSync(built.outFile, 'utf-8').includes('<interface'), 'the XML string was shipped');
        });

        it(`--app ${arm.app} refuses ?template without --gi-renderer, naming the flag`, () => {
            const built = build('template-ok.ts', arm.app, { arm: false, name: `template-off-${arm.app}` });
            assert.notEqual(built.status, 0, `?template built with no renderer\n${built.output}`);
            assert.ok(built.output.includes('--gi-renderer'), 'the refusal does not name the flag');
        });
    }

    it('--app browser --gi-renderer fails the build on a refused construct, naming file and line', () => {
        const built = build('template-refused.ts', 'browser', { name: 'template-refused' });
        assert.notEqual(built.status, 0, `a refused construct built anyway\n${built.output}`);
        assert.match(built.output, /56-action-widgets-menu-ids\.blp:\d+/, 'the refusal does not name file and line');
    });

    it('--app browser --gi-renderer builds a grid layout block', () => {
        const built = build('template-layout-ok.ts', 'browser', { name: 'template-layout-ok' });
        assert.equal(built.status, 0, `a grid layout was refused\n${built.output}`);
    });

    it('--app gjs serves ?template as the GtkBuilder XML string', () => {
        const built = build('template-ok.ts', 'gjs', { arm: false, name: 'template-gjs' });
        assert.equal(built.status, 0, `build failed\n${built.output}`);
        assert.ok(readFileSync(built.outFile, 'utf-8').includes('<interface'), 'the XML string is missing');
        // The default-options plugin writes ADR 0088's sidecar beside the corpus file; the corpus is not ours to dirty.
        rmSync(join(MONOREPO_ROOT, 'packages/infra/blueprint/corpus/rules/01-object-minimal.d.blp.ts'), {
            force: true,
        });
    });

    for (const app of ['gjs', 'node']) {
        it(`--gi-renderer is refused on --app ${app}, which already answers gi://`, () => {
            const built = build('probe.ts', app, { name: `no-arm-${app}` });
            assert.notEqual(built.status, 0, `--gi-renderer was accepted and ignored on --app ${app}\n${built.output}`);
            assert.match(
                built.output,
                /--gi-renderer has no effect on --app/,
                'the refusal does not say the flag does nothing',
            );
            for (const arm of ARMS) {
                assert.ok(
                    built.output.includes(arm.app),
                    `the refusal does not name ${arm.app} as a target that has an arm`,
                );
            }
        });
    }

    // The versions the arms answer are a GIR fact, not a renderer preference, and this is
    // where the two derivations meet: `@gjsify/gtk-host`'s widget table is emitted by a
    // generator that never reads the build layer and stamps the namespace versions it was
    // built from. A GIR bump that moves `Adw-1` fails here rather than in a consumer.
    it('the arms answer the namespace versions gtk-host generated its table from', () => {
        const generated = readFileSync(
            join(MONOREPO_ROOT, 'packages/framework/gtk-host/src/generated/widgets.ts'),
            'utf-8',
        );
        const stamp = /GENERATED_PROVENANCE = '([^']+)'/.exec(generated);
        assert.ok(stamp, 'gtk-host no longer stamps GENERATED_PROVENANCE');
        const fromGir = new Map(
            stamp[1].split(' ').map((entry) => {
                const [namespaceAndVersion] = entry.split('/');
                const index = namespaceAndVersion.lastIndexOf('-');
                return [namespaceAndVersion.slice(0, index), namespaceAndVersion.slice(index + 1)];
            }),
        );
        for (const arm of ARMS) {
            for (const [namespace, version] of Object.entries(arm.namespaces)) {
                if (!fromGir.has(namespace)) {
                    // gtk-host generates no widgets from this namespace, so its stamp is silent.
                    // The version is still a GIR fact: the typings package for it must exist.
                    const girs = join(MONOREPO_ROOT, 'node_modules/@girs', `${namespace.toLowerCase()}-${version}`);
                    assert.ok(existsSync(girs), `--app ${arm.app} answers ${namespace} ${version}; no ${girs}`);
                    continue;
                }
                assert.equal(
                    fromGir.get(namespace),
                    version,
                    `--app ${arm.app} answers ${namespace} ${version}; gtk-host generated its table from ` +
                        `${namespace} ${fromGir.get(namespace)} (${stamp[1]})`,
                );
            }
        }
    });
});
