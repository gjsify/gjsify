// E2E test for @gjsify/cli build without a user-defined package.json.
// Simulates: npx @gjsify/cli build — only the CLI is installed, no explicit polyfill deps.
// The CLI transitively brings @gjsify/node-polyfills and @gjsify/web-polyfills.
// Requires: yarn build (monorepo must be built first)

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execSync, execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync, existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { createTestEnvironment, cleanupTestEnvironment, setupProject, hasCommand } from '../helpers.mjs';

describe('CLI-only E2E (no user polyfill deps)', { timeout: 10 * 60 * 1000 }, () => {
    let tmpDir;
    let tarballsDir;
    let tarballMap;
    let projectDir;

    before(() => {
        const env = createTestEnvironment('gjsify-e2e-cli-only-');
        tmpDir = env.tmpDir;
        tarballsDir = env.tarballsDir;
        tarballMap = env.tarballMap;

        // Create a minimal project with ONLY @gjsify/cli as a dependency
        projectDir = join(tmpDir, 'cli-only-project');
        mkdirSync(join(projectDir, 'src'), { recursive: true });

        setupProject(
            projectDir,
            {
                name: 'test-cli-only',
                version: '0.1.0',
                type: 'module',
                private: true,
                dependencies: {
                    '@gjsify/cli': '^0.1.0',
                },
            },
            tarballsDir,
            tarballMap,
        );
    });

    after(() => {
        cleanupTestEnvironment(tmpDir);
    });

    it('builds a minimal console-only script', () => {
        writeFileSync(join(projectDir, 'src', 'index.ts'), "console.log('Hello from gjsify!');\n");
        execSync('npx gjsify build src/index.ts --outfile dist/console-only.js', {
            cwd: projectDir,
            stdio: 'pipe',
            timeout: 60 * 1000,
        });
        assert.ok(existsSync(join(projectDir, 'dist', 'console-only.js')), 'dist/console-only.js missing');
    });

    it('builds a script importing node:path (alias resolves via CLI deps)', () => {
        writeFileSync(
            join(projectDir, 'src', 'with-path.ts'),
            "import * as path from 'node:path';\nconsole.log(path.join('a', 'b'));\n",
        );
        execSync('npx gjsify build src/with-path.ts --outfile dist/with-path.js', {
            cwd: projectDir,
            stdio: 'pipe',
            timeout: 60 * 1000,
        });
        assert.ok(existsSync(join(projectDir, 'dist', 'with-path.js')), 'dist/with-path.js missing');
    });

    it('builds a script importing node:events (alias resolves via CLI deps)', () => {
        writeFileSync(
            join(projectDir, 'src', 'with-events.ts'),
            "import { EventEmitter } from 'node:events';\nconst ee = new EventEmitter();\nconsole.log(ee);\n",
        );
        execSync('npx gjsify build src/with-events.ts --outfile dist/with-events.js', {
            cwd: projectDir,
            stdio: 'pipe',
            timeout: 60 * 1000,
        });
        assert.ok(existsSync(join(projectDir, 'dist', 'with-events.js')), 'dist/with-events.js missing');
    });

    it('builds for node an import the alias layer routes to @gjsify/empty', () => {
        // Regression: 70+ `--app node` aliases name `@gjsify/empty`, the alias plugin
        // resolves a target from the IMPORTER, and no package declared the dependency —
        // so the stub only resolved when the consumer happened to install it. A consumer
        // bundling the MCP SDK for Node (its SSE transport imports `eventsource` →
        // `@gjsify/eventsource` → `@gjsify/web-streams/register`) had to carry
        // `@gjsify/empty` as its own devDependency. The table owner
        // (`@gjsify/resolve-npm`) declares it now; this project lists only `@gjsify/cli`.
        writeFileSync(
            join(projectDir, 'src', 'node-empty.ts'),
            "import '@gjsify/web-streams/register';\nimport { EventSource } from 'eventsource';\nconsole.log('ok:' + typeof EventSource);\n",
        );
        execSync('npx gjsify build src/node-empty.ts --app node --outfile dist/node-empty.mjs', {
            cwd: projectDir,
            stdio: 'pipe',
            timeout: 60 * 1000,
        });
        const out = execFileSync('node', [join(projectDir, 'dist', 'node-empty.mjs')], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
            timeout: 30 * 1000,
        });
        assert.match(out, /ok:function/, `expected "ok:function" from the node bundle, got: ${out}`);
    });

    it('build output is valid JavaScript', () => {
        for (const file of ['dist/console-only.js', 'dist/with-path.js', 'dist/with-events.js']) {
            const fullPath = join(projectDir, file);
            if (!existsSync(fullPath)) continue;
            execFileSync('node', ['--check', fullPath], { stdio: 'pipe' });
        }
    });

    it('gjsify system-check --json skips gwebgl when project does not use @gjsify/webgl', () => {
        // After the showcase-decoupling refactor (Phase D), the CLI no longer
        // transitively depends on @gjsify/webgl through showcase example packages.
        // `gjsify system-check` correctly skips the gwebgl check for projects that don't
        // use @gjsify/webgl — whether WebGL is needed is decided per-project, not
        // per-CLI. (The `needsWebgl` manifest field this once named is gone: it was
        // declared on every showcase and read by nothing — see `discover-showcases.ts`.)
        const out = execFileSync('npx', ['gjsify', 'system-check', '--json'], {
            cwd: projectDir,
            encoding: 'utf-8',
            stdio: ['ignore', 'pipe', 'ignore'],
            timeout: 30 * 1000,
        });
        const result = JSON.parse(out);
        const gwebgl = result.deps.find((d) => d.id === 'gwebgl');
        assert.strictEqual(gwebgl, undefined, 'gwebgl should be skipped when project does not depend on @gjsify/webgl');
    });

    it('gjsify system-check --json resolves gwebgl from project deps (primary path)', () => {
        // Create a second project that has @gjsify/webgl as a direct dependency.
        // checkNpmPackage should find it from the project's own node_modules first.
        const webglProjectDir = join(tmpDir, 'webgl-project');
        mkdirSync(webglProjectDir, { recursive: true });

        setupProject(
            webglProjectDir,
            {
                name: 'test-webgl-check',
                version: '0.1.0',
                type: 'module',
                private: true,
                dependencies: {
                    '@gjsify/cli': '^0.1.0',
                    '@gjsify/webgl': '^0.1.0',
                },
            },
            tarballsDir,
            tarballMap,
        );

        const out = execFileSync('npx', ['gjsify', 'system-check', '--json'], {
            cwd: webglProjectDir,
            encoding: 'utf-8',
            stdio: ['ignore', 'pipe', 'ignore'],
            timeout: 30 * 1000,
        });
        const result = JSON.parse(out);
        const gwebgl = result.deps.find((d) => d.id === 'gwebgl');
        assert.ok(gwebgl, 'gwebgl check should be present in results');
        assert.strictEqual(gwebgl.found, true, 'gwebgl should be found from project node_modules (primary path)');
    });

    it('gjsify showcase --list succeeds without errors', () => {
        const out = execFileSync('npx', ['gjsify', 'showcase', '--json'], {
            cwd: projectDir,
            encoding: 'utf-8',
            stdio: ['ignore', 'pipe', 'ignore'],
            timeout: 30 * 1000,
        });
        const examples = JSON.parse(out);
        assert.ok(Array.isArray(examples), 'showcase --json should return an array');
        assert.ok(examples.length > 0, 'should have at least one example');
    });

    // Regression: `gjsify showcase <name>` used to pre-flight-check
    // `@gjsify/webgl` from `process.cwd()` / CLI's own `node_modules` and
    // erroneously fail with "Missing system dependencies: gwebgl" under
    // `npx @gjsify/cli` invocations (no project node_modules, CLI doesn't
    // dep on @gjsify/webgl). The check was checking something `gjsify dlx`
    // was about to install — leftover from when the CLI tarball bundled
    // showcase packages. Now removed; the command delegates to dlx
    // unconditionally for system-lib-passing showcases.
    it('gjsify showcase <name> does not pre-flight-check npm deps', () => {
        let combined = '';
        try {
            // `--runtime gjs` explicitly: the default now follows the host
            // runtime (node under npx), and this test exercises the gjs/dlx
            // delegation path specifically.
            combined = execFileSync('npx', ['gjsify', 'showcase', '--runtime', 'gjs', 'express-webserver'], {
                cwd: projectDir,
                encoding: 'utf-8',
                stdio: ['ignore', 'pipe', 'pipe'],
                timeout: 15 * 1000,
            });
        } catch (err) {
            combined = `${err.stdout ?? ''}${err.stderr ?? ''}`;
        }
        if (combined.includes('Unknown showcase')) return;
        assert.ok(
            !combined.includes('Missing system dependencies'),
            `Showcase command should not pre-flight-check npm deps; got:\n${combined}`,
        );
    });

    // Regression: stale `gjsify dlx` cache. Without the version pin, dlx
    // caches whatever version it first resolved and serves it for 7 days
    // (default TTL), even after the user upgrades the CLI. Pinning to the
    // CLI's own version makes the cache key change every release, so each
    // CLI version always runs its matching showcase tarball — fixes the
    // `@gjsify/example-node-express-webserver@0.3.16` cache-hit served to
    // `@gjsify/cli@0.3.17` users that was missing the `@gjsify/http-soup-bridge`
    // runtime dep PR #94 added.
    it("gjsify showcase <name> pins the dlx spec to the CLI's own version", () => {
        const cliPkgJson = execFileSync('node', ['-p', 'JSON.stringify(require("@gjsify/cli/package.json"))'], {
            cwd: projectDir,
            encoding: 'utf-8',
        });
        const cliVersion = JSON.parse(cliPkgJson).version;

        let combined = '';
        try {
            // `--runtime gjs`: the dlx version-pinning this test asserts is the
            // gjs delegation path; the default runtime now follows the host
            // (node under npx), which would take the direct `--app node` path.
            combined = execFileSync('npx', ['gjsify', 'showcase', '--runtime', 'gjs', 'express-webserver'], {
                cwd: projectDir,
                encoding: 'utf-8',
                stdio: ['ignore', 'pipe', 'pipe'],
                timeout: 15 * 1000,
            });
        } catch (err) {
            combined = `${err.stdout ?? ''}${err.stderr ?? ''}`;
        }
        if (combined.includes('Unknown showcase')) return;
        const expected = `via gjsify dlx @gjsify/example-node-express-webserver@${cliVersion}`;
        assert.ok(combined.includes(expected), `Expected "${expected}" in showcase output:\n${combined}`);
    });

    // -- PR #18: gjsify build --shebang -------------------------------------
    it('gjsify build --shebang prepends GJS shebang and sets +x', () => {
        writeFileSync(join(projectDir, 'src', 'shebang-app.ts'), "console.log('hello from shebanged app');\n");
        execFileSync(
            'npx',
            ['gjsify', 'build', 'src/shebang-app.ts', '--app', 'gjs', '--shebang', '--outfile', 'dist/shebang-app.mjs'],
            {
                cwd: projectDir,
                stdio: 'pipe',
                timeout: 60 * 1000,
            },
        );

        const outPath = join(projectDir, 'dist', 'shebang-app.mjs');
        assert.ok(existsSync(outPath), 'dist/shebang-app.mjs missing');

        const content = readFileSync(outPath, 'utf-8');
        const firstLine = content.split('\n', 1)[0];
        assert.equal(firstLine, '#!/usr/bin/env -S gjs -m', 'first line should be the GJS shebang');

        const mode = statSync(outPath).mode & 0o777;
        assert.equal(mode, 0o755, `outfile mode should be 0o755, got 0o${mode.toString(8)}`);
    });

    it('gjsify build --shebang is idempotent on repeated builds', () => {
        // Builds twice and verifies only ONE shebang line exists — the CLI's
        // applyShebang() skips the prepend step if the file already starts with `#!`.
        writeFileSync(join(projectDir, 'src', 'shebang-idem.ts'), "console.log('idempotent');\n");
        const args = [
            'gjsify',
            'build',
            'src/shebang-idem.ts',
            '--app',
            'gjs',
            '--shebang',
            '--outfile',
            'dist/shebang-idem.mjs',
        ];
        const opts = { cwd: projectDir, stdio: 'pipe', timeout: 60 * 1000 };
        execFileSync('npx', args, opts);
        execFileSync('npx', args, opts);

        const content = readFileSync(join(projectDir, 'dist', 'shebang-idem.mjs'), 'utf-8');
        const shebangLines = content.split('\n').filter((line) => line.startsWith('#!'));
        assert.equal(shebangLines.length, 1, `expected exactly 1 shebang line, got ${shebangLines.length}`);
    });

    // -- PR #18: gjsify gresource -------------------------------------------
    it('gjsify gresource compiles XML descriptor into binary bundle', () => {
        assert.ok(
            hasCommand('glib-compile-resources'),
            '`glib-compile-resources` is required (provided by the `glib2` rpm / `libglib2.0-bin` deb). The gjsify e2e suite hard-requires the GNOME platform toolchain — silent skipping was hiding real coverage gaps in CI.',
        );
        const dataDir = join(projectDir, 'gresource-data');
        mkdirSync(dataDir, { recursive: true });
        writeFileSync(join(dataDir, 'hello.txt'), 'world\n');
        writeFileSync(
            join(dataDir, 'app.gresource.xml'),
            `<?xml version="1.0" encoding="UTF-8"?>\n` +
                `<gresources>\n` +
                `  <gresource prefix="/test">\n` +
                `    <file>hello.txt</file>\n` +
                `  </gresource>\n` +
                `</gresources>\n`,
        );

        const outFile = join(projectDir, 'dist', 'app.gresource');
        mkdirSync(join(projectDir, 'dist'), { recursive: true });

        execFileSync(
            'npx',
            ['gjsify', 'gresource', join(dataDir, 'app.gresource.xml'), '--sourcedir', dataDir, '--target', outFile],
            {
                cwd: projectDir,
                stdio: 'pipe',
                timeout: 60 * 1000,
            },
        );

        assert.ok(existsSync(outFile), 'binary .gresource missing');

        // If the `gresource` inspection tool is available, verify the embedded path
        // is actually present in the bundle. Usually shipped together with
        // glib-compile-resources, so this is nearly always reachable.
        if (hasCommand('gresource')) {
            const listing = execFileSync('gresource', ['list', outFile], {
                encoding: 'utf-8',
                timeout: 30 * 1000,
            });
            assert.match(listing, /\/test\/hello\.txt/, 'embedded file should be listed');
        }
    });

    // -- PR #18: gjsify gettext ---------------------------------------------
    it('gjsify gettext --format mo produces a per-language locale tree', () => {
        assert.ok(
            hasCommand('msgfmt'),
            '`msgfmt` is required (provided by the `gettext` rpm / `gettext` deb). The gjsify e2e suite hard-requires the GNU gettext toolchain — silent skipping was hiding real coverage gaps in CI.',
        );
        const poDir = join(projectDir, 'po');
        mkdirSync(poDir, { recursive: true });
        writeFileSync(
            join(poDir, 'de.po'),
            'msgid ""\n' +
                'msgstr ""\n' +
                '"Content-Type: text/plain; charset=UTF-8\\n"\n' +
                '"Language: de\\n"\n\n' +
                'msgid "Hello"\n' +
                'msgstr "Hallo"\n',
        );

        const outDir = join(projectDir, 'gettext-out');
        execFileSync('npx', ['gjsify', 'gettext', poDir, outDir, '--domain', 'com.test.app', '--format', 'mo'], {
            cwd: projectDir,
            stdio: 'pipe',
            timeout: 60 * 1000,
        });

        const moFile = join(outDir, 'de', 'LC_MESSAGES', 'com.test.app.mo');
        assert.ok(existsSync(moFile), 'compiled .mo file missing at expected locale path');

        const moSize = statSync(moFile).size;
        assert.ok(moSize > 0, 'compiled .mo file should be non-empty');
    });

    // `--format=desktop` and `--format=xml` SUBSTITUTE into a template, and until now
    // neither could ever have worked: the shared per-language loop passed no
    // `--template`, and msgfmt refuses that outright (`--desktop requires a
    // "--template template" specification`, exit 1). The suite above is the only
    // coverage the command had, and it passes `--format mo` — so the broken branch
    // was never executed by anything.
    //
    // The replacement chains one msgfmt call per catalogue with `--locale=`. The form
    // it replaced (`-d <podir>`) fails SILENTLY when no LINGUAS file is present: exit
    // 0, `po/LINGUAS does not exist` on stderr, and the template written back
    // untranslated. Both assertions below therefore check the TRANSLATED keys rather
    // than the exit code.

    /** A `po/` directory with two catalogues translating the same two strings. */
    function writeCatalogues(root) {
        const poDir = join(root, 'po');
        mkdirSync(poDir, { recursive: true });
        for (const [lang, name, comment] of [
            ['de', 'Testanwendung', 'Eine Testanwendung'],
            ['fr', 'Application de test', 'Une application de test'],
        ]) {
            writeFileSync(
                join(poDir, `${lang}.po`),
                [
                    'msgid ""',
                    'msgstr ""',
                    '"Content-Type: text/plain; charset=UTF-8\\n"',
                    `"Language: ${lang}\\n"`,
                    '',
                    'msgid "Test App"',
                    `msgstr "${name}"`,
                    '',
                    'msgid "A test application"',
                    `msgstr "${comment}"`,
                    '',
                ].join('\n'),
            );
        }
        return poDir;
    }

    it('gjsify gettext --format desktop merges every catalogue into the template', () => {
        assert.ok(hasCommand('msgfmt'), '`msgfmt` is required (package: gettext).');

        const gettextDir = join(projectDir, 'gettext-desktop');
        mkdirSync(gettextDir, { recursive: true });
        const poDir = writeCatalogues(gettextDir);

        const template = join(gettextDir, 'app.desktop.in');
        writeFileSync(
            template,
            [
                '[Desktop Entry]',
                'Type=Application',
                'Name=Test App',
                'Comment=A test application',
                'Exec=test',
                '',
            ].join('\n'),
        );

        const outDir = join(gettextDir, 'out');
        execFileSync(
            'npx',
            [
                'gjsify',
                'gettext',
                poDir,
                outDir,
                '--domain',
                'com.test.app',
                '--format',
                'desktop',
                '--template',
                template,
            ],
            { cwd: projectDir, stdio: 'pipe', timeout: 60 * 1000 },
        );

        const produced = readFileSync(join(outDir, 'com.test.app.desktop'), 'utf-8');
        assert.match(produced, /^Name\[de\]=Testanwendung$/m);
        assert.match(produced, /^Name\[fr\]=Application de test$/m);
        assert.match(produced, /^Comment\[de\]=Eine Testanwendung$/m);
        assert.match(produced, /^Comment\[fr\]=Une application de test$/m);

        // An independent reader, from a different implementation family than ours.
        // It cannot see a missing translation — it accepts the untranslated file at
        // exit 0 — so it runs BESIDE the assertions above, never instead of them.
        //
        // REQUIRED, not probed. It is baked into `.docker/ci-fedora.Dockerfile` and
        // this suite runs on that image only, so a silent `if (hasCommand(...))`
        // would let the one independent reader disappear from the run without the
        // result changing — the same vacuous-green shape `tests/e2e/ship/fixture.mjs`
        // hard-fails on rather than skips.
        assert.ok(
            hasCommand('desktop-file-validate'),
            '`desktop-file-validate` is required (package: desktop-file-utils).',
        );
        execFileSync('desktop-file-validate', [join(outDir, 'com.test.app.desktop')], { stdio: 'pipe' });
    });

    /**
     * A COMPLETE AppStream component under a name msgfmt's ITS lookup accepts.
     *
     * Shared by the two `--format xml` cases rather than written twice — and the
     * second reason is the one that matters: a test that reads its template out of
     * another test's directory passes only in the order they happen to run.
     */
    function writeMetainfoTemplate(root) {
        const template = join(root, 'com.test.app.metainfo.xml.in');
        writeFileSync(
            template,
            // A COMPLETE component, not the two translatable elements this test is
            // about: `appstreamcli validate` rejects a partial one on
            // `metadata-license-missing` before it ever looks at the translations,
            // and an oracle that fails for an unrelated reason proves nothing about
            // the merge.
            [
                '<?xml version="1.0" encoding="UTF-8"?>',
                '<component type="desktop-application">',
                '  <id>com.test.app</id>',
                '  <metadata_license>CC0-1.0</metadata_license>',
                '  <project_license>MIT</project_license>',
                '  <name>Test App</name>',
                '  <summary>A test application</summary>',
                '  <description>',
                '    <p>A small application used by the gjsify end-to-end suite to prove catalogue merging.</p>',
                '  </description>',
                '  <developer id="com.test">',
                '    <name translate="no">Test Developer</name>',
                '  </developer>',
                '  <url type="homepage">https://example.org/test-app</url>',
                '  <launchable type="desktop-id">com.test.app.desktop</launchable>',
                '  <content_rating type="oars-1.1"/>',
                '</component>',
                '',
            ].join('\n'),
        );

        return template;
    }

    it('gjsify gettext --format xml merges every catalogue into an AppStream template', () => {
        assert.ok(hasCommand('msgfmt'), '`msgfmt` is required (package: gettext).');

        const gettextDir = join(projectDir, 'gettext-xml');
        mkdirSync(gettextDir, { recursive: true });
        const poDir = writeCatalogues(gettextDir);

        // The `.metainfo.xml` suffix is LOAD-BEARING, not decoration: msgfmt --xml
        // locates its ITS rules by filename. Named `app.xml.in` the same bytes die
        // with `cannot locate ITS rules for app.xml` (exit 1).
        const template = writeMetainfoTemplate(gettextDir);

        const outDir = join(gettextDir, 'out');
        execFileSync(
            'npx',
            ['gjsify', 'gettext', poDir, outDir, '--domain', 'com.test.app', '--format', 'xml', '--template', template],
            { cwd: projectDir, stdio: 'pipe', timeout: 60 * 1000 },
        );

        const produced = readFileSync(join(outDir, 'com.test.app.metainfo.xml'), 'utf-8');
        assert.match(produced, /<name xml:lang="de">Testanwendung<\/name>/);
        assert.match(produced, /<summary xml:lang="fr">Une application de test<\/summary>/);

        // Required for the same reason as `desktop-file-validate` above.
        assert.ok(hasCommand('appstreamcli'), '`appstreamcli` is required (package: appstream).');
        // `--no-net` so the assertion does not depend on resolving any `<url>`.
        execFileSync('appstreamcli', ['validate', '--no-net', join(outDir, 'com.test.app.metainfo.xml')], {
            stdio: 'pipe',
        });
    });

    it('gjsify gettext --format xml honours --filename for every catalogue count', () => {
        // The output name and the ITS lookup are two different questions, and tying
        // them together made the answer depend on how many `.po` files there were.
        // msgfmt locates its rules by filename PATTERN, and from the second catalogue
        // on the chain's own intermediates ARE the template — so intermediates named
        // after `--filename` worked for one language and failed for two with
        // `cannot locate ITS rules for <tmpdir>/0-out.xml`, a path the user cannot act
        // on. `writeCatalogues` plants two languages, which is the case that broke.
        const gettextDir = join(projectDir, 'gettext-xml-filename');
        mkdirSync(gettextDir, { recursive: true });
        const poDir = writeCatalogues(gettextDir);
        const template = writeMetainfoTemplate(gettextDir);

        const outDir = join(gettextDir, 'out');
        execFileSync(
            'npx',
            [
                'gjsify',
                'gettext',
                poDir,
                outDir,
                '--domain',
                'com.test.app',
                '--format',
                'xml',
                '--template',
                template,
                // NOT `*.metainfo.xml`: the name a caller wants the merged component
                // written under is theirs to choose, and only the template's name has
                // to satisfy msgfmt.
                '--filename',
                'out.xml',
            ],
            { cwd: projectDir, stdio: 'pipe', timeout: 60 * 1000 },
        );

        const produced = readFileSync(join(outDir, 'out.xml'), 'utf-8');
        assert.match(produced, /<name xml:lang="de">Testanwendung<\/name>/);
        assert.match(produced, /<name xml:lang="fr">Application de test<\/name>/);
    });

    it('gjsify gettext refuses a template-less --format=desktop', () => {
        const gettextDir = join(projectDir, 'gettext-no-template');
        mkdirSync(gettextDir, { recursive: true });
        const poDir = writeCatalogues(gettextDir);

        // The failure has to NAME the missing template. Before this, the command
        // reached msgfmt without one and reported the user's `--format` as the thing
        // that failed, which is the one fact they did not get wrong.
        let stderr = '';
        assert.throws(
            () => {
                try {
                    execFileSync(
                        'npx',
                        [
                            'gjsify',
                            'gettext',
                            poDir,
                            join(gettextDir, 'out'),
                            '--domain',
                            'com.test.app',
                            '--format',
                            'desktop',
                        ],
                        { cwd: projectDir, stdio: 'pipe', timeout: 60 * 1000 },
                    );
                } catch (error) {
                    stderr = String(error.stderr ?? '');
                    throw error;
                }
            },
            undefined,
            'a template-less --format=desktop must not exit 0',
        );
        assert.match(stderr, /--template/);
    });

    // -- Phase C: gjsify dlx (local-path mode) -------------------------------
    // Registry mode (`gjsify dlx <name>`) hits the npm registry and is unsuitable
    // for offline CI. Local-path mode covers entry resolution + `gjs -m` dispatch
    // without any network, and is the same code path the registry mode falls into
    // after `npm install --prefix <cache>` succeeds.

    it('gjsify dlx --help renders without invoking the runner', () => {
        const out = execFileSync('npx', ['gjsify', 'dlx', '--help'], {
            cwd: projectDir,
            encoding: 'utf-8',
            stdio: ['ignore', 'pipe', 'ignore'],
            timeout: 30 * 1000,
        });
        assert.match(out, /gjsify dlx <spec>/, 'usage banner missing');
        assert.match(out, /--cache-max-age/, '--cache-max-age option missing');
    });

    it('gjsify dlx <local-path> resolves gjsify.main and runs the bundle on gjs', () => {
        assert.ok(
            hasCommand('gjs'),
            '`gjs` is required (provided by the `gjs` rpm / `gjs` deb). The gjsify e2e suite hard-requires gjs — silent skipping was hiding real coverage gaps in CI.',
        );
        // Tiny standalone GJS bundle: prints a sentinel string and exits.
        // GJS-native `print()` writes to fd1 directly — `console.log()` would go
        // through GLib's logging facility (stderr-prefixed `Gjs-Console-Message`).
        const dlxPkgDir = join(tmpDir, 'dlx-fixture-with-main');
        mkdirSync(join(dlxPkgDir, 'dist'), { recursive: true });
        writeFileSync(
            join(dlxPkgDir, 'package.json'),
            JSON.stringify(
                {
                    name: 'dlx-fixture-with-main',
                    version: '0.0.0',
                    private: true,
                    type: 'module',
                    gjsify: { main: 'dist/entry.js' },
                },
                null,
                2,
            ),
        );
        writeFileSync(join(dlxPkgDir, 'dist', 'entry.js'), "print('DLX_OK_MAIN');\n");

        const out = execFileSync('npx', ['gjsify', 'dlx', dlxPkgDir], {
            cwd: projectDir,
            encoding: 'utf-8',
            stdio: ['ignore', 'pipe', 'ignore'],
            timeout: 30 * 1000,
        });
        assert.match(out, /DLX_OK_MAIN/, 'bundle stdout missing the sentinel string');
    });

    it('gjsify dlx <local-path> bin auto-pick resolves a single-entry gjsify.bin', () => {
        assert.ok(
            hasCommand('gjs'),
            '`gjs` is required (provided by the `gjs` rpm / `gjs` deb). The gjsify e2e suite hard-requires gjs — silent skipping was hiding real coverage gaps in CI.',
        );
        const dlxPkgDir = join(tmpDir, 'dlx-fixture-single-bin');
        mkdirSync(join(dlxPkgDir, 'dist'), { recursive: true });
        writeFileSync(
            join(dlxPkgDir, 'package.json'),
            JSON.stringify(
                {
                    name: 'dlx-fixture-single-bin',
                    version: '0.0.0',
                    private: true,
                    type: 'module',
                    gjsify: { bin: { 'demo-only': 'dist/only.js' } },
                },
                null,
                2,
            ),
        );
        writeFileSync(join(dlxPkgDir, 'dist', 'only.js'), "print('DLX_OK_SINGLE_BIN');\n");

        const out = execFileSync('npx', ['gjsify', 'dlx', dlxPkgDir], {
            cwd: projectDir,
            encoding: 'utf-8',
            stdio: ['ignore', 'pipe', 'ignore'],
            timeout: 30 * 1000,
        });
        assert.match(out, /DLX_OK_SINGLE_BIN/, 'single-bin auto-pick failed');
    });

    it('gjsify dlx <local-path> <bin-name> selects from multi-entry gjsify.bin', () => {
        assert.ok(
            hasCommand('gjs'),
            '`gjs` is required (provided by the `gjs` rpm / `gjs` deb). The gjsify e2e suite hard-requires gjs — silent skipping was hiding real coverage gaps in CI.',
        );
        const dlxPkgDir = join(tmpDir, 'dlx-fixture-multi-bin');
        mkdirSync(join(dlxPkgDir, 'dist'), { recursive: true });
        writeFileSync(
            join(dlxPkgDir, 'package.json'),
            JSON.stringify(
                {
                    name: 'dlx-fixture-multi-bin',
                    version: '0.0.0',
                    private: true,
                    type: 'module',
                    gjsify: { bin: { 'demo-a': 'dist/a.js', 'demo-b': 'dist/b.js' } },
                },
                null,
                2,
            ),
        );
        writeFileSync(join(dlxPkgDir, 'dist', 'a.js'), "print('DLX_OK_A');\n");
        writeFileSync(join(dlxPkgDir, 'dist', 'b.js'), "print('DLX_OK_B');\n");

        const outA = execFileSync('npx', ['gjsify', 'dlx', dlxPkgDir, 'demo-a'], {
            cwd: projectDir,
            encoding: 'utf-8',
            stdio: ['ignore', 'pipe', 'ignore'],
            timeout: 30 * 1000,
        });
        assert.match(outA, /DLX_OK_A/, 'demo-a not selected');
        assert.doesNotMatch(outA, /DLX_OK_B/, 'demo-b unexpectedly ran');

        const outB = execFileSync('npx', ['gjsify', 'dlx', dlxPkgDir, 'demo-b'], {
            cwd: projectDir,
            encoding: 'utf-8',
            stdio: ['ignore', 'pipe', 'ignore'],
            timeout: 30 * 1000,
        });
        assert.match(outB, /DLX_OK_B/, 'demo-b not selected');
    });

    it('gjsify dlx <local-path> hard-fails on multi-bin without a chosen name', () => {
        const dlxPkgDir = join(tmpDir, 'dlx-fixture-multi-bin-noname');
        mkdirSync(join(dlxPkgDir, 'dist'), { recursive: true });
        writeFileSync(
            join(dlxPkgDir, 'package.json'),
            JSON.stringify(
                {
                    name: 'dlx-fixture-multi-bin-noname',
                    version: '0.0.0',
                    private: true,
                    type: 'module',
                    gjsify: { bin: { 'demo-a': 'dist/a.js', 'demo-b': 'dist/b.js' } },
                },
                null,
                2,
            ),
        );
        writeFileSync(join(dlxPkgDir, 'dist', 'a.js'), "console.log('a');\n");
        writeFileSync(join(dlxPkgDir, 'dist', 'b.js'), "console.log('b');\n");

        let stderr = '';
        let exited = false;
        try {
            execFileSync('npx', ['gjsify', 'dlx', dlxPkgDir], {
                cwd: projectDir,
                encoding: 'utf-8',
                stdio: ['ignore', 'pipe', 'pipe'],
                timeout: 30 * 1000,
            });
        } catch (err) {
            exited = true;
            stderr = String(err.stderr ?? '');
        }
        assert.ok(exited, 'multi-bin without name should hard-fail');
        assert.match(stderr, /multiple GJS bins|pass one of/i, 'error message should explain the bin list');
    });

    it('gjsify dlx <local-path> falls back to package.json#main with a warning', () => {
        assert.ok(
            hasCommand('gjs'),
            '`gjs` is required (provided by the `gjs` rpm / `gjs` deb). The gjsify e2e suite hard-requires gjs — silent skipping was hiding real coverage gaps in CI.',
        );
        const dlxPkgDir = join(tmpDir, 'dlx-fixture-fallback-main');
        mkdirSync(join(dlxPkgDir, 'dist'), { recursive: true });
        writeFileSync(
            join(dlxPkgDir, 'package.json'),
            JSON.stringify(
                {
                    name: 'dlx-fixture-fallback-main',
                    version: '0.0.0',
                    private: true,
                    type: 'module',
                    main: 'dist/legacy.js',
                    // No `gjsify` field — exercise backwards-compat path.
                },
                null,
                2,
            ),
        );
        writeFileSync(join(dlxPkgDir, 'dist', 'legacy.js'), "print('DLX_OK_FALLBACK');\n");

        const result = execFileSync('npx', ['gjsify', 'dlx', dlxPkgDir], {
            cwd: projectDir,
            encoding: 'utf-8',
            stdio: ['ignore', 'pipe', 'pipe'],
            timeout: 30 * 1000,
        });
        assert.match(result, /DLX_OK_FALLBACK/, 'fallback bundle did not run');
    });

    it('gjsify dlx <local-path> hard-fails when package has no GJS entry', () => {
        const dlxPkgDir = join(tmpDir, 'dlx-fixture-no-entry');
        mkdirSync(dlxPkgDir, { recursive: true });
        writeFileSync(
            join(dlxPkgDir, 'package.json'),
            JSON.stringify(
                {
                    name: 'dlx-fixture-no-entry',
                    version: '0.0.0',
                    private: true,
                    type: 'module',
                    // No `main`, no `gjsify`.
                },
                null,
                2,
            ),
        );

        let stderr = '';
        let exited = false;
        try {
            execFileSync('npx', ['gjsify', 'dlx', dlxPkgDir], {
                cwd: projectDir,
                encoding: 'utf-8',
                stdio: ['ignore', 'pipe', 'pipe'],
                timeout: 30 * 1000,
            });
        } catch (err) {
            exited = true;
            stderr = String(err.stderr ?? '');
        }
        assert.ok(exited, 'no-entry package should hard-fail');
        assert.match(stderr, /no GJS entry|gjsify\.main/i, 'error message should hint at gjsify.main');
    });

    // -- Phase D: gjsify install --------------------------------------------
    // The install command shells out to `npm install`. The tarballMap-based
    // overrides set up by `setupProject` ensure every `@gjsify/*` resolves to
    // a local tarball, so adding @gjsify/* deps is offline. For third-party
    // packages we use `picocolors` — zero-dep, ~5KB, available on the public
    // registry that npm is already configured to reach.

    it('gjsify install --help renders', () => {
        const out = execFileSync('npx', ['gjsify', 'install', '--help'], {
            cwd: projectDir,
            encoding: 'utf-8',
            stdio: ['ignore', 'pipe', 'ignore'],
            timeout: 30 * 1000,
        });
        assert.match(out, /gjsify install/, 'usage banner missing');
        assert.match(out, /save-dev/, '--save-dev option missing');
    });

    it('gjsify install (no args) runs npm install + post-checks', () => {
        // Fresh project so we can observe the install round-trip end-to-end.
        const installProjectDir = join(tmpDir, 'install-noargs-project');
        mkdirSync(installProjectDir, { recursive: true });
        setupProject(
            installProjectDir,
            {
                name: 'test-install-noargs',
                version: '0.1.0',
                type: 'module',
                private: true,
                dependencies: {
                    '@gjsify/cli': '^0.1.0',
                },
            },
            tarballsDir,
            tarballMap,
        );

        // setupProject already ran `npm install` once. Re-run via `gjsify install`
        // — same code path, just with our post-checks at the end.
        const result = execFileSync('npx', ['gjsify', 'install'], {
            cwd: installProjectDir,
            encoding: 'utf-8',
            stdio: ['ignore', 'pipe', 'pipe'],
            timeout: 5 * 60 * 1000,
        });
        // Post-check banner is what differentiates `gjsify install` from raw `npm install`.
        assert.match(result, /gjsify post-install checks/i, 'post-check banner missing');
    });

    it('gjsify install <pkg> adds the package via npm + writes it to package.json', () => {
        const installProjectDir = join(tmpDir, 'install-add-project');
        mkdirSync(installProjectDir, { recursive: true });
        setupProject(
            installProjectDir,
            {
                name: 'test-install-add',
                version: '0.1.0',
                type: 'module',
                private: true,
                dependencies: {
                    '@gjsify/cli': '^0.1.0',
                },
            },
            tarballsDir,
            tarballMap,
        );

        execFileSync('npx', ['gjsify', 'install', 'picocolors@^1.1.1'], {
            cwd: installProjectDir,
            stdio: ['ignore', 'pipe', 'pipe'],
            timeout: 5 * 60 * 1000,
        });

        const pkg = JSON.parse(readFileSync(join(installProjectDir, 'package.json'), 'utf-8'));
        assert.ok(pkg.dependencies?.picocolors, 'picocolors should be added to dependencies');
        assert.ok(
            existsSync(join(installProjectDir, 'node_modules', 'picocolors', 'package.json')),
            'picocolors should be installed in node_modules',
        );
    });
});
