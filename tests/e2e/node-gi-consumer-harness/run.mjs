// Unit test for the failure CLASSIFIER of `scripts/node-gi-consumer-harness.mjs`
// — the node-gi consumer survey harness (AGENTS.md "Axis 5 active track").
//
// Why this is worth pinning: the harness's grouped output IS
// `docs/reports/node-gi-consumer-survey.{md,json}`, and that report drives the
// prioritised P1/P2/P3 work list. A bucket assigned from the wrong text sends
// engine work at a root cause that isn't there.
//
// The bug this guards against: `classify()` used to match its rules against the
// samples PLUS the run's whole captured stdout —
//
//     const hay = (samples.join('\n') + '\n' + fullText).slice(0, 8000);
//
// — so a suite that is 95% GREEN could be filed under whatever a PASSING test
// name happened to mention. `@gjsify/node-globals` is the committed instance:
// three `structuredClone` assertion failures, filed under `mainloop-drain`
// because unrelated passing tests in the same run mention microtask/MainLoop.
//
// Two properties are pinned here, because both are load-bearing for the report:
//
//   1. SCOPE — a bucket may only come from the failure region (the failed
//      tests' messages, or the error lines of a build/load failure), never from
//      passing output; and a test NAME is prose, not a signature.
//   2. PRECEDENCE — `REASON_RULES` is an ordered ARRAY and the order decides;
//      it is never incidental to object-key order. The bucket NAMES are pinned
//      too: they are the report's committed vocabulary, so a rename has to be a
//      deliberate edit here.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readlinkSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
// tests/e2e/node-gi-consumer-harness/ → monorepo root is 3 levels up.
const MONOREPO_ROOT = join(__dirname, '..', '..', '..');
const HARNESS = join(MONOREPO_ROOT, 'scripts', 'node-gi-consumer-harness.mjs');

const {
    classify,
    collectFailures,
    formatFailure,
    formatGateFailure,
    parseSummary,
    stageTestAssets,
    REASON_RULES,
    STAGED_ASSET_DIRS,
} = await import(pathToFileURL(HARNESS).href);

/** A CLI runner for cases that must not reach the CLI at all. */
const noGjsify = (args) => assert.fail(`gjsify ${args.join(' ')} must not run here`);

/** Bucket a raw captured run, exactly as the harness does. */
const bucketOf = (stdout) => classify(collectFailures(stdout));

/** A run that is mostly green: `passing` test names, then the given failures. */
function run(passing, failures, summary) {
    const lines = passing.map((name) => `  ✔ ${name}  (0.4ms)`);
    for (const [name, message] of failures) {
        lines.push(`  ❌ ${name}  (1.2ms)`, message);
    }
    if (summary) lines.push('', summary);
    return lines.join('\n');
}

describe('node-gi consumer harness: classification scope', () => {
    it('ignores passing-test noise — the @gjsify/node-globals regression', () => {
        // Verbatim shape of the committed survey's node-globals[bun] row: three
        // structuredClone assertion failures in an otherwise green run whose
        // PASSING names mention microtask / MainLoop / g_main.
        const stdout = run(
            [
                'queueMicrotask should drain the microtask queue',
                'setTimeout should not need a MainLoop',
                'g_main context is not required for timers',
            ],
            [
                ['should clone Error with cause', 'Expected values to match using ==='],
                ['should clone Blob preserving type and size', 'Expected values to match using ==='],
                ['should clone File preserving name and lastModified', 'Expected values to match using ==='],
            ],
            '❌ [Node.js 24.3.0] 3 of 221 tests failed (2.4s)',
        );
        assert.equal(bucketOf(stdout), 'assertion-mismatch');
    });

    it('does not bucket on a passing test name that mentions a typelib', () => {
        const stdout = run(
            ['resolves a Typelib file for namespace Gtk lazily', 'cannot open display is reported as an error'],
            [['should compute the checksum', 'Expected values to match using ===']],
            '❌ [Node.js 24.15.0] 1 of 40 tests failed (0.9s)',
        );
        assert.equal(bucketOf(stdout), 'assertion-mismatch');
    });

    it('does not bucket on a FAILING test name either — only on its message', () => {
        // `@gjsify/unit`'s TimeoutError quotes the test name into its message,
        // which is the one way a name reaches the haystack at all.
        const stdout = run(
            [],
            [
                [
                    'should assert the typelib is marshalled',
                    'Timeout: "should assert the typelib is marshalled" exceeded 5000ms',
                ],
            ],
            '❌ [Node.js 24.15.0] 1 of 85 tests failed (5.1s)',
        );
        assert.equal(bucketOf(stdout), 'mainloop-drain');
    });

    it('keys off the failure region for a build/load failure with no per-test markers', () => {
        const stdout = [
            'file:///x/dist/test.node-gi.harness.http.mjs:12',
            'Error: Failed to require GjsifyHttpSoupBridge 1.0: Typelib file for namespace' +
                " 'GjsifyHttpSoupBridge', version '1.0' not found",
        ].join('\n');
        assert.equal(bucketOf(stdout), 'missing-typelib');
    });

    it('returns `other` rather than guessing when no rule matches the failure', () => {
        const stdout = run(
            ['round-trips a GBytes through the marshaller'], // would have matched marshalling-gap
            [['Int32Array', 'The value of "sourceStart" is out of range. It must be >= 0 && <= 17. Received 2445']],
            '❌ [Node.js 24.15.0] 1 of 60 tests failed (0.7s)',
        );
        assert.equal(bucketOf(stdout), 'other');
    });

    it('classifies exactly the samples the report prints beside the reason', () => {
        // The attribution has to be checkable by eye in the committed report:
        // if none of the listed samples carries the signature, the bucket is
        // wrong. Same records feed `classify()` and the report.
        const stdout = run(
            ['a microtask drains'],
            [['should read subprocess stdout', "Cannot read properties of undefined (reading 'fromGBytes')"]],
            '❌ [Node.js 24.15.0] 1 of 12 tests failed (0.5s)',
        );
        const failures = collectFailures(stdout);
        const samples = failures.map(formatFailure);
        assert.deepEqual(samples, [
            "should read subprocess stdout — Cannot read properties of undefined (reading 'fromGBytes')",
        ]);
        assert.equal(classify(failures), 'marshalling-gap');
    });

    it('does not treat the @gjsify/unit summary line as a failure sample', () => {
        // The summary also starts with ❌; it is a counter, and `parseSummary`
        // already reads it.
        const stdout = run(
            [],
            [['gunzip async should decompress concatenated gzip members', 'failed to write whole buffer']],
            '❌ [Node.js 24.15.0] 1 of 53375 tests failed (41.2s)',
        );
        const samples = collectFailures(stdout).map(formatFailure);
        assert.equal(samples.length, 1);
        assert.ok(!samples.some((s) => /tests failed/.test(s)), `summary leaked into samples: ${samples.join(' | ')}`);
        assert.deepEqual(parseSummary(stdout), { total: 53375, failed: 1, passed: 53374 });
    });

    it('does not count a test that was cut off as passed', () => {
        const line = '❌ [Node.js 24.15.0] 1 of 12 tests failed, and 1 failure outside any test';
        assert.deepEqual(parseSummary(`${line}  · 30 assertions · 2 cut off · 1 ignored  (30.1s)`), {
            total: 12,
            failed: 1,
            passed: 9,
        });
    });
});

describe('node-gi consumer harness: rule precedence', () => {
    it('is an ordered array, so precedence cannot drift with key order', () => {
        assert.ok(Array.isArray(REASON_RULES));
        for (const [pattern, group] of REASON_RULES) {
            assert.ok(pattern instanceof RegExp);
            assert.equal(typeof group, 'string');
        }
    });

    it('pins the bucket vocabulary + order the committed report depends on', () => {
        assert.deepEqual(
            REASON_RULES.map(([, group]) => group),
            [
                'needs-GTK-display',
                'needs-GStreamer',
                'needs-Soup-typelib',
                'needs-WebKit',
                'needs-Manette',
                'missing-typelib',
                'needs-gjs-imports-runtime',
                'marshalling-gap',
                'runtime-typeerror-or-unimpl',
                'mainloop-drain',
                'assertion-mismatch',
                'build-error',
            ],
        );
    });

    it('prefers the specific signature when a message matches several rules', () => {
        // "…(reading 'fromGBytes')" is both a GBytes marshalling signature and
        // the generic `Cannot read propert…` TypeError shape — marshalling wins.
        assert.equal(
            classify([{ name: 'x', message: "Cannot read properties of undefined (reading 'fromGBytes')" }]),
            'marshalling-gap',
        );
        // A NAMED typelib beats the generic typelib catch-all.
        assert.equal(
            classify([{ name: 'x', message: "Typelib file for namespace 'Gtk', version '4.0' not found" }]),
            'needs-GTK-display',
        );
        // A timed-out test never reached its assertion.
        assert.equal(
            classify([{ name: 'x', message: 'Timeout: "expect toBe eventually" exceeded 5000ms' }]),
            'mainloop-drain',
        );
    });
});

// A suite resolves its on-disk assets RELATIVE TO THE BUNDLE. The package's own
// test bundle sits at the package root; the harness builds into `dist/`, so
// every such path is off by one directory unless the harness bridges it. When
// it does not, the suite fails for a HARNESS reason and lands in the survey as
// if it were a node-gi finding — `@gjsify/fs` was recorded as a hard fail for
// exactly this (`join(__dirname, 'test/watch.js')`, survey gap 7), so what is
// pinned here is the SET of bridged dirs, not just that bridging happens.
// What the CI gate PRINTS when it fails. Tested because it runs only on failure:
// the path that carries the diagnosis is the one no green run exercises, and this
// gate spent a day reporting `@gjsify/zlib — partial` as its entire evidence.
describe('node-gi consumer harness: --require-pass output', () => {
    const partial = {
        name: '@gjsify/zlib',
        build: { ok: true },
        runtimes: {
            node: {
                status: 'partial',
                passed: 53374,
                total: 53375,
                failed: 1,
                reason: 'other',
                samples: ['deflateSync round-trip — expected 3, got 4'],
            },
        },
    };

    it('names the failing test, not just the package', () => {
        const out = formatGateFailure(partial);
        assert.match(out, /@gjsify\/zlib — partial/);
        assert.match(out, /deflateSync round-trip/, `the sample is the whole point: ${out}`);
    });

    it('prints failed alongside passed/total, because the two can disagree', () => {
        // `@gjsify/unit` bumps countTestsFailed without bumping countTestsOverall for
        // a stale `it.failing`, an unexercised axis, and a stray assertion — so a
        // total SMALLER than the standalone run is expected in those cases and reads
        // as flake without the failed count beside it.
        const out = formatGateFailure(partial);
        assert.match(out, /53374\/53375 passed, 1 failed/, out);
    });

    it('says so when the collector captured nothing, instead of printing silence', () => {
        const noSamples = {
            name: '@gjsify/ws',
            build: { ok: true },
            runtimes: { node: { status: 'partial', passed: 10, total: 12, failed: 2, reason: 'other', samples: [] } },
        };
        assert.match(formatGateFailure(noSamples), /no failure samples captured/);
    });

    it('falls back to the BUILD samples when the package never ran', () => {
        const buildFail = {
            name: '@gjsify/http2',
            build: { ok: false, reason: 'missing-typelib', samples: ['cannot resolve gi://Soup'] },
            runtimes: {},
        };
        const out = formatGateFailure(buildFail);
        assert.match(out, /build missing-typelib/);
        assert.match(out, /cannot resolve gi:\/\/Soup/, out);
    });
});

describe('node-gi consumer harness: test-asset staging', () => {
    it('bridges every on-disk asset dir the suite may resolve from the bundle', () => {
        assert.ok(STAGED_ASSET_DIRS.includes('fixtures'), 'fixtures/ must stay bridged');
        assert.ok(
            STAGED_ASSET_DIRS.includes('test'),
            'test/ must be bridged — @gjsify/fs writes join(__dirname, "test/watch.js") (survey gap 7)',
        );
    });

    it('links each present dir to its package-root original, and skips absent ones', () => {
        const pkgDir = mkdtempSync(join(tmpdir(), 'gjsify-harness-assets-'));
        const distDir = join(pkgDir, 'dist');
        mkdirSync(distDir);
        // `fixtures/` and `test/` present, a third name absent.
        mkdirSync(join(pkgDir, 'fixtures'));
        mkdirSync(join(pkgDir, 'test'));
        writeFileSync(join(pkgDir, 'test', 'file.txt'), 'asset\n');
        writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ name: 'probe' }));

        stageTestAssets(pkgDir, distDir, noGjsify, 1000);

        for (const name of STAGED_ASSET_DIRS) {
            assert.equal(
                realpathSync(join(distDir, name)),
                realpathSync(join(pkgDir, name)),
                `${name} must link to the package root`,
            );
            // Relative off win32; a win32 junction stores an absolute target by design.
            if (process.platform !== 'win32') assert.equal(readlinkSync(join(distDir, name)), `../${name}`);
        }
        // The link RESOLVES — the whole point is that the bundle's own relative
        // path lands on the real asset, not merely that a symlink exists.
        assert.equal(readFileSync(join(distDir, 'test', 'file.txt'), 'utf-8'), 'asset\n');
        assert.ok(!existsSync(join(distDir, 'absent')), 'a dir the package does not have must not be invented');

        rmSync(pkgDir, { recursive: true, force: true });
    });

    // The link used to sit in a swallowing `catch`: on a Windows host without the
    // symlink privilege nothing was staged, and the suite's asset reads were filed
    // as the PACKAGE's failures. A dist dir that is not there makes any host's link
    // fail, which is what shows the error now reaches the caller.
    it('throws when an asset dir cannot be linked, instead of staging nothing', () => {
        const pkgDir = mkdtempSync(join(tmpdir(), 'gjsify-harness-assets-'));
        mkdirSync(join(pkgDir, 'test'));
        writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ name: 'probe' }));

        assert.throws(
            () => stageTestAssets(pkgDir, join(pkgDir, 'no-such-dist'), noGjsify, 1000),
            /cannot stage test assets: link .* -> \.\.\/test failed/,
        );

        rmSync(pkgDir, { recursive: true, force: true });
    });

    // The CLI used to be a command STRING, `node_modules/.bin/gjsify`, which on
    // Windows is the unspawnable `sh` member of npm's shim trio (ENOENT). A string
    // cannot carry the cmd.exe form, whose line embeds the arguments, so every
    // call now goes through a runner. This pins that the fixture step does.
    it('runs `prebuild:test:fixtures` through the CLI runner it is handed', () => {
        const pkgDir = mkdtempSync(join(tmpdir(), 'gjsify-harness-assets-'));
        const distDir = join(pkgDir, 'dist');
        mkdirSync(distDir);
        writeFileSync(
            join(pkgDir, 'package.json'),
            JSON.stringify({ name: 'probe', scripts: { 'prebuild:test:fixtures': 'echo fixtures' } }),
        );
        const calls = [];
        stageTestAssets(pkgDir, distDir, (args, opts) => calls.push({ args, cwd: opts.cwd }), 1000);

        assert.deepEqual(calls, [{ args: ['run', 'prebuild:test:fixtures'], cwd: pkgDir }]);
        rmSync(pkgDir, { recursive: true, force: true });
    });

    it('is idempotent — a second stage over an existing link is a no-op', () => {
        const pkgDir = mkdtempSync(join(tmpdir(), 'gjsify-harness-assets-'));
        const distDir = join(pkgDir, 'dist');
        mkdirSync(distDir);
        mkdirSync(join(pkgDir, 'test'));
        writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ name: 'probe' }));

        stageTestAssets(pkgDir, distDir, noGjsify, 1000);
        stageTestAssets(pkgDir, distDir, noGjsify, 1000);

        assert.equal(readlinkSync(join(distDir, 'test')), '../test');
        rmSync(pkgDir, { recursive: true, force: true });
    });
});
