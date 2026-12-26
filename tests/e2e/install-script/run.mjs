// E2E test for Phase F — `install.mjs` bootstrap script.
//
// Exercises the two-stage bootstrap:
//   1. `gjs -m install.mjs` downloads the cli.gjs.mjs bundle from a
//      bootstrap URL (file:// in the test, GitHub-release in production),
//      verifies SHA-256, caches it.
//   2. Spawns `gjs -m <bundle> install -g <target>` against a mock npm
//      registry. The bundle handles the install, writes ~/.local/bin/<bin>.
//
// Validates: bundle downloaded, SHA-256 enforced, install completed,
// launcher created, and `--target @scope/x` routes to a non-default
// package successfully.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { packageTar, sriSha512 } from '../mock-registry.mjs';

function sha256Hex(bytes) {
    return createHash('sha256').update(bytes).digest('hex');
}

const HAS_GJS = (() => {
    try {
        const r = spawn('gjs', ['--version'], { stdio: 'ignore' });
        return new Promise((resolve) => {
            r.on('exit', (code) => resolve(code === 0));
            r.on('error', () => resolve(false));
        });
    } catch {
        return Promise.resolve(false);
    }
})();

describe('Phase F — install.mjs bootstrap', { timeout: 120_000 }, async () => {
    if (!(await HAS_GJS)) {
        it('skipped: gjs runtime not available', () => {});
        return;
    }

    let server, registryUrl, tmpRoot;
    /** Request counters for the two digest routes the retry cases use. */
    let flakyHits = 0;
    let goneHits = 0;
    let cdnHits = 0;
    let forbiddenHits = 0;
    /** Authorization header seen per path by the token cases. */
    let authSeen = {};
    /** Full request URLs of the release mock, and what the npm mock answers. */
    let releaseSeen = [];
    let npmHits = 0;
    let npmManifest = null;
    let npmTarball = null;
    // Path to the freshly-built gjs bundle we ship as the "bootstrap" asset.
    // In production this would be the GitHub-release-download URL.
    const cliBundlePath = fileURLToPath(new URL('../../../packages/infra/cli/dist/cli.gjs.mjs', import.meta.url));
    const installerPath = fileURLToPath(new URL('../../../install.mjs', import.meta.url));

    const cliBundleBytes = existsSync(cliBundlePath) ? readFileSync(cliBundlePath) : null;
    const cliBundleSha256 = cliBundleBytes ? sha256Hex(cliBundleBytes) : null;

    // Mock npm-registry index. `install -g` resolves these and lays out a fake
    // (but valid) package tree at the user-global prefix.
    //
    // `@gjsify/tsc` is here because a GLOBAL install is how the toolchain
    // reaches a Node-free host (ADR 0002): `gjsify tsc` resolves
    // `@gjsify/tsc/bundle` from two anchors, and on such a host only the second
    // one — the running CLI's own location — can answer, because the project
    // being built has no `@gjsify/tsc` of its own. That anchor works only if the
    // global install put the package BESIDE the CLI, which happens only because
    // `@gjsify/cli` declares it in `dependencies`. Modelled here; that the real
    // manifest still declares it is asserted by `tests/e2e/node-free-bootstrap`,
    // since a fixture that declares its own dependency cannot prove that half.
    const PACKAGES = {
        '@gjsify/cli': {
            versions: {
                '0.0.99-test': {
                    manifest: {
                        name: '@gjsify/cli',
                        version: '0.0.99-test',
                        dependencies: { '@gjsify/tsc': '0.0.99-test' },
                        // Pretend bin: a tiny GJS script that just prints "OK".
                        bin: { 'gjsify-test-shim': './bin.mjs' },
                        gjsify: { bin: { 'gjsify-test-shim': './bin.mjs' } },
                    },
                    files: { 'bin.mjs': '#!/usr/bin/env -S gjs -m\nprint("OK from gjsify-test-shim");\n' },
                },
            },
        },
        '@gjsify/tsc': {
            versions: {
                '0.0.99-test': {
                    manifest: {
                        name: '@gjsify/tsc',
                        version: '0.0.99-test',
                        // The subpath `gjsify tsc` resolves. A stand-in body is
                        // enough: what is under test is that the package ARRIVES
                        // and that the subpath RESOLVES, not that tsc compiles.
                        // Flat rather than the real `./dist/…` because
                        // `buildPackageTar` emits no directory header for a
                        // nested path, and the resolution under test does not
                        // care where the file sits.
                        exports: { './bundle': './tsc.gjs.mjs' },
                    },
                    files: { 'tsc.gjs.mjs': '#!/usr/bin/env -S gjs -m\nprint("stand-in tsc bundle");\n' },
                },
            },
        },
    };

    before(async () => {
        if (!cliBundleBytes) {
            throw new Error(
                `install-script test requires packages/infra/cli/dist/cli.gjs.mjs ` +
                    `to exist — run \`gjsify run build:gjs-bundle\` first.`,
            );
        }
        tmpRoot = mkdtempSync(join(tmpdir(), 'gjsify-e2e-install-script-'));

        // Build full packument index with tarball bytes. Real npm convention:
        //   packument URL: `${registry}/@scope/name`            (literal /)
        //   tarball URL:   `${registry}/@scope/name/-/<base>.tgz` (unscoped basename)
        const index = {};
        for (const [name, info] of Object.entries(PACKAGES)) {
            index[name] = { name, 'dist-tags': {}, versions: {} };
            let last = '';
            const unscoped = name.startsWith('@') ? name.slice(name.indexOf('/') + 1) : name;
            for (const [version, entry] of Object.entries(info.versions)) {
                const body = entry.manifest;
                const files = {
                    'package.json': JSON.stringify(body, null, 2) + '\n',
                    ...entry.files,
                };
                const tar = packageTar(files);
                const tgz = gzipSync(tar);
                const baseName = `${unscoped}-${version}.tgz`;
                index[name].versions[version] = {
                    ...body,
                    dist: { tarball: `__BASE__/${name}/-/${baseName}`, integrity: sriSha512(tgz) },
                    _tgz: tgz,
                    _baseName: baseName,
                };
                last = version;
            }
            index[name]['dist-tags'].latest = last;
        }

        // Build a route table: tarball URL → bytes
        const tarballRoutes = new Map();
        for (const [name, p] of Object.entries(index)) {
            for (const [_version, v] of Object.entries(p.versions)) {
                const routePath = `/${name}/-/${v._baseName}`;
                tarballRoutes.set(routePath, v._tgz);
            }
        }

        server = createServer((req, res) => {
            try {
                const url = req.url ?? '';
                if (process.env.GJSIFY_E2E_DEBUG) console.error(`[mock-registry] GET ${url}`);
                // Two digest routes for the retry cases at the bottom of this file. They
                // COUNT their hits, because "did it retry" and "did it stop retrying" are
                // both statements about the number of requests, which no exit code shows.
                if (url === '/flaky.sha256') {
                    flakyHits++;
                    // A DROPPED CONNECTION, not an HTTP status — the shape GitHub's release
                    // CDN produced (`HTTP/2 Error: NO_ERROR`) when this was written.
                    if (flakyHits === 1) {
                        req.socket.destroy();
                        return;
                    }
                    res.writeHead(200, { 'content-type': 'text/plain' });
                    res.end(`${cliBundleSha256}\n`);
                    return;
                }
                // Token cases: `/auth.sha256` redirects to the SAME server under another
                // hostname, as a release download redirects to another host. Both hops record
                // the Authorization header they received.
                if (url === '/auth.sha256' || url === '/auth-final.sha256') {
                    authSeen[url] = req.headers.authorization ?? null;
                    if (url === '/auth.sha256') {
                        res.writeHead(302, { location: `http://localhost:${server.address().port}/auth-final.sha256` });
                        res.end();
                        return;
                    }
                    res.writeHead(200, { 'content-type': 'text/plain' });
                    res.end(`${cliBundleSha256}\n`);
                    return;
                }
                // A signed-CDN hiccup: the first hop redirects to another host, which answers 403
                // once and then 200 (the second request gets a fresh redirect, as a fresh
                // signed URL would).
                if (url === '/cdn.sha256') {
                    res.writeHead(302, { location: `http://localhost:${server.address().port}/cdn-final.sha256` });
                    res.end();
                    return;
                }
                if (url === '/cdn-final.sha256') {
                    cdnHits++;
                    if (cdnHits === 1) {
                        res.writeHead(403).end('forbidden');
                        return;
                    }
                    res.writeHead(200, { 'content-type': 'text/plain' });
                    res.end(`${cliBundleSha256}\n`);
                    return;
                }
                // github.com hands out ONE signed address for about a minute, whoever asks and however
                // often; only a query of its own gets another. `/signed` refuses the shared one.
                if (url.startsWith('/releases/')) {
                    releaseSeen.push(url);
                    const { pathname, search } = new URL(url, 'http://mock');
                    const base = `http://127.0.0.1:${server.address().port}`;
                    // Like `latest/download`: a hop of its own that DROPS the query.
                    if (pathname.startsWith('/releases/latest/')) {
                        res.writeHead(302, { location: `${base}${pathname.replace('latest', 'v1')}` }).end();
                        return;
                    }
                    const isDigest = pathname.endsWith('.sha256');
                    const dead = pathname.includes('/dead/') || (pathname.includes('/half-dead/') && !isDigest);
                    const wrong = pathname.includes('/wrong/') && isDigest;
                    const sig = dead || search === '' ? 'shared' : wrong ? 'wrong' : 'fresh';
                    const to = `http://localhost:${server.address().port}/signed/${pathname.split('/').pop()}?sig=${sig}`;
                    res.writeHead(302, { location: to }).end();
                    return;
                }
                if (url.startsWith('/signed/')) {
                    releaseSeen.push(url);
                    if (url.endsWith('?sig=wrong')) {
                        res.writeHead(200).end(`${'0'.repeat(64)}\n`);
                        return;
                    }
                    if (!url.endsWith('?sig=fresh')) {
                        res.writeHead(403, { 'x-cache': 'MISS-mock' }).end('<Code>MockRefusal</Code>');
                        return;
                    }
                    res.writeHead(200).end(url.includes('.sha256') ? `${cliBundleSha256}\n` : cliBundleBytes);
                    return;
                }
                if (url === '/@gjsify%2Fcli/latest') {
                    npmHits++;
                    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(npmManifest));
                    return;
                }
                if (url === '/bootstrap.tgz') {
                    res.writeHead(200).end(npmTarball);
                    return;
                }
                if (url === '/forbidden.sha256') {
                    forbiddenHits++;
                    res.writeHead(403).end('forbidden');
                    return;
                }
                if (url === '/gone.sha256') {
                    goneHits++;
                    res.writeHead(404).end('not found');
                    return;
                }
                // Tarball: exact-path lookup (avoids regex pain with scoped paths)
                const tarball = tarballRoutes.get(url);
                if (tarball) {
                    res.writeHead(200, { 'content-type': 'application/octet-stream' });
                    res.end(tarball);
                    return;
                }
                // Packument: URL is `/@scope/name` (literal /, or %2F-encoded)
                const path = url.replace(/^\//, '');
                const pkgName = decodeURIComponent(path.replace(/%2[Ff]/g, '/'));
                const p = index[pkgName];
                if (!p) {
                    if (process.env.GJSIFY_E2E_DEBUG) console.error(`[mock-registry] 404 url=${url}`);
                    res.writeHead(404).end('not found');
                    return;
                }
                const baseUrl = `http://127.0.0.1:${server.address().port}`;
                const wire = JSON.parse(JSON.stringify(p, (k, v) => (k === '_tgz' ? undefined : v)));
                for (const v of Object.values(wire.versions)) {
                    v.dist.tarball = v.dist.tarball.replace('__BASE__', baseUrl);
                }
                res.writeHead(200, { 'content-type': 'application/json' });
                res.end(JSON.stringify(wire));
            } catch (e) {
                res.writeHead(500).end(String(e));
            }
        });
        await new Promise((r) => server.listen(0, '127.0.0.1', r));
        registryUrl = `http://127.0.0.1:${server.address().port}/`;
    });

    after(() => {
        if (server) server.close();
        if (tmpRoot) rmSync(tmpRoot, { recursive: true, force: true });
    });

    function runBootstrap(args, extraEnv = {}) {
        const prefix = join(tmpRoot, 'global');
        const binDir = join(tmpRoot, 'bin');
        const cache = join(tmpRoot, 'cache');
        const sha256Path = join(tmpRoot, 'cli.gjs.mjs.sha256');
        writeFileSync(sha256Path, cliBundleSha256 + '\n');
        return new Promise((resolve, reject) => {
            const child = spawn('gjs', ['-m', installerPath, ...args], {
                env: {
                    ...process.env,
                    GJSIFY_GLOBAL_PREFIX: prefix,
                    GJSIFY_GLOBAL_BIN_DIR: binDir,
                    GJSIFY_INSTALL_BOOTSTRAP_CACHE: cache,
                    GJSIFY_INSTALL_BOOTSTRAP_URL: `file://${cliBundlePath}`,
                    GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL: `file://${sha256Path}`,
                    // Isolate the CLI's own packument/tarball cache, not just
                    // the bootstrap one. Without this the run reads
                    // `~/.cache/gjsify/metadata`, where a developer machine
                    // already holds the REAL `@gjsify/cli` packument — the
                    // shadowing `tests/e2e/global-install-engine` records. CI is
                    // clean, so this fails only on the machine of whoever is
                    // working on it, which is the worst place for it to fail.
                    XDG_CACHE_HOME: cache,
                    npm_config_registry: registryUrl,
                    ...extraEnv,
                },
                stdio: ['ignore', 'pipe', 'pipe'],
            });
            let stdout = '',
                stderr = '';
            child.stdout.setEncoding('utf-8');
            child.stderr.setEncoding('utf-8');
            child.stdout.on('data', (c) => {
                stdout += c;
            });
            child.stderr.on('data', (c) => {
                stderr += c;
            });
            const kill = setTimeout(() => {
                // ChildProcess.kill with a known signal never throws — failure
                // to deliver just returns false (the process already exited).
                child.kill('SIGKILL');
            }, 60_000);
            child.on('close', (code) => {
                clearTimeout(kill);
                resolve({ status: code, stdout, stderr, prefix, binDir, cache });
            });
            child.on('error', (e) => {
                clearTimeout(kill);
                reject(e);
            });
        });
    }

    it('downloads bootstrap bundle and runs it (default target = @gjsify/cli)', async () => {
        const r = await runBootstrap(['--tag', '0.0.99-test']);
        assert.equal(r.status, 0, `bootstrap failed:\nstdout:\n${r.stdout}\nstderr:\n${r.stderr}`);
        // Bundle cached in our override path, under its CONTENT-ADDRESSED name.
        // The digest in the filename is what makes the cache reachable at all —
        // the old fixed `cli.gjs.mjs` was written and never read back, so every
        // run re-downloaded the bundle (see `resolveBootstrap` in install.mjs).
        assert.ok(
            existsSync(join(r.cache, `cli-${cliBundleSha256}.gjs.mjs`)),
            `bundle not cached under its digest; cache holds: ${readdirSync(r.cache).join(', ')}`,
        );
        // Package laid out at user prefix.
        assert.ok(
            existsSync(join(r.prefix, 'node_modules', '@gjsify', 'cli', 'package.json')),
            'package not installed at prefix',
        );
        // Bin launcher created.
        assert.ok(existsSync(join(r.binDir, 'gjsify-test-shim')), 'bin shim not created');
    });

    it('carries @gjsify/tsc into the prefix, where anchor 2 can reach it', async () => {
        // ADR 0002's toolchain half. On a Node-free host `gjsify tsc` cannot
        // resolve `@gjsify/tsc/bundle` from the project — the project has none —
        // so it falls to the second anchor, the running CLI's own location
        // (`commands/tsc.ts`). That anchor answers only if the global install
        // placed the package BESIDE the CLI. Nothing asserted that before, and
        // it is the step the whole Node-free claim rests on: without it
        // `build:infra` dies at its first entry, which is a `gjsify tsc`.
        const r = await runBootstrap(['--tag', '0.0.99-test']);
        assert.equal(r.status, 0, `bootstrap failed:\nstdout:\n${r.stdout}\nstderr:\n${r.stderr}`);

        const cliDir = join(r.prefix, 'node_modules', '@gjsify', 'cli');
        assert.ok(existsSync(join(cliDir, 'package.json')), 'the CLI itself is not at the prefix');
        assert.ok(
            existsSync(join(r.prefix, 'node_modules', '@gjsify', 'tsc', 'package.json')),
            'the CLI declared @gjsify/tsc but the install did not lay it down beside it',
        );

        // Resolve exactly the way the CLI does — `createRequire` anchored at a
        // file inside the installed CLI — rather than re-deriving the path.
        // A hand-built path would still pass if `exports["./bundle"]` were
        // renamed, which is one of the two ways this can actually break.
        const anchor = pathToFileURL(join(cliDir, 'bin.mjs')).href;
        const resolved = createRequire(anchor).resolve('@gjsify/tsc/bundle');
        assert.ok(existsSync(resolved), `anchor 2 resolved to a file that is not there: ${resolved}`);
    });

    it('fails fast on SHA-256 mismatch', async () => {
        const badSha = join(tmpRoot, 'wrong.sha256');
        writeFileSync(badSha, '0000000000000000000000000000000000000000000000000000000000000000\n');
        const r = await runBootstrap([], {
            GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL: `file://${badSha}`,
        });
        assert.notEqual(r.status, 0, `expected SHA-256 mismatch failure, got status=${r.status}`);
        assert.match(r.stderr + r.stdout, /SHA-256 mismatch/, 'expected error message about SHA-256 mismatch');
    });

    it('refuses to install when the digest URL is unreachable (no silent downgrade)', async () => {
        // The hole this closes: a failed `.sha256` fetch used to log
        // "skipping verification" and CARRY ON, so anyone able to break that one
        // request — a proxy, a 404, a captive portal — silently downgraded the
        // install to no verification at all, while the bundle fetch itself
        // succeeded. Opting out must be an explicit act, never a fetch failure.
        //
        // Its own EMPTY cache, and that is the claim getting sharper rather than
        // weaker: with a verified bundle in the cache an unreachable digest now falls
        // back to it (nothing unverified, older at worst — see the case below), so
        // "unreachable digest ⇒ refusal" is precisely the NO-CACHE statement. Sharing
        // the suite's cache would have this case answered by another case's leftovers.
        const cache = join(tmpRoot, 'unreachable-digest-cache');
        mkdirSync(cache, { recursive: true });
        const r = await runBootstrap([], {
            GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL: `file://${join(tmpRoot, 'does-not-exist.sha256')}`,
            GJSIFY_INSTALL_BOOTSTRAP_CACHE: cache,
        });
        assert.notEqual(r.status, 0, `expected a hard failure, got status=${r.status}`);
        assert.match(
            r.stderr + r.stdout,
            /Refusing to install an UNVERIFIED bootstrap bundle/,
            'expected a refusal naming the unverified bundle',
        );
    });

    it('reuses the cached bundle on a second run instead of re-downloading', async () => {
        // `runBootstrap` points every invocation at the same cache dir, so the
        // first run populates it and the second must short-circuit. Guards the
        // property the old fixed-name cache could never have: being warm.
        //
        // Deliberately asserts ONLY on the bootstrap stage's own output and does
        // not require the spawned `install -g` to succeed. Caching is decided
        // before the CLI is ever spawned, so coupling this to the mock-registry
        // half would make it fail for reasons that have nothing to do with the
        // cache — which is exactly what the sibling test above does today.
        // Its OWN cache dir: the sibling tests share `runBootstrap`'s default
        // one and have already populated it, so a shared dir would make this
        // test's "first" run warm and assert nothing.
        const env = { GJSIFY_INSTALL_BOOTSTRAP_CACHE: join(tmpRoot, 'cache-warm') };
        const first = await runBootstrap(['--tag', '0.0.99-test'], env);
        assert.match(first.stdout, /Downloading bootstrap from/, 'first run did not download');
        const second = await runBootstrap(['--tag', '0.0.99-test'], env);
        assert.match(second.stdout, /Reusing verified bootstrap/, 'second run did not hit the cache');
        assert.doesNotMatch(second.stdout, /Downloading bootstrap from/, 'second run re-downloaded the bundle');
    });
    // A DROPPED CONNECTION IS A HICCUP; AN HTTP ANSWER IS AN ANSWER.
    //
    // The incident these two hold: on 2026-08-12 GitHub's release CDN dropped HTTP/2
    // connections for a stretch and took four CI jobs across two PRs with it, each dying
    // inside `gjsify-setup` before a line of the change under test ran. Measured from a
    // workstation in the same window, one `curl` in three returned "Connection died".
    // Single-shot fetching turned that into "Refusing to install an UNVERIFIED bootstrap
    // bundle" — the one message that must never be a false alarm, because the documented
    // response to it is to switch verification OFF.
    //
    // Both cases assert the REQUEST COUNT, not just the exit code: "it retried" and "it
    // stopped retrying" are statements about how many requests were made, and an exit code
    // shows neither.

    it('retries a dropped connection instead of calling the digest unfetchable', async () => {
        flakyHits = 0;
        const r = await runBootstrap(['--tag', '0.0.99-test'], {
            GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL: `${registryUrl}flaky.sha256`,
        });
        const out = r.stderr + r.stdout;
        // Scoped to the FETCH, deliberately, rather than to `r.status`: whether the install
        // then completes is what the cases above hold, and hanging it here would make this
        // case fail for every unrelated reason a full install can fail for.
        assert.equal(flakyHits, 2, `expected one retry after the drop, saw ${flakyHits} request(s):\n${out}`);
        assert.doesNotMatch(
            out,
            /Refusing to install an UNVERIFIED bootstrap bundle/,
            'a single dropped connection was reported as an unverifiable digest',
        );
        assert.match(out, /retry 2\/5/, 'the retry happened but was not announced');
    });

    it('falls back to a cached, self-verifying bundle when the digest is unreachable', async () => {
        // A bundle in the cache carries its digest in its NAME and is re-hashed to prove
        // it, so reusing it installs nothing unverified — the concession is FRESHNESS, not
        // verification. The case that forced it: a release CDN dropping every connection
        // from the CI runners for over an hour, with a warm cache sitting there unusable
        // because the digest fetch comes first.
        goneHits = 0;
        const cache = join(tmpRoot, 'fallback-cache');
        mkdirSync(cache, { recursive: true });
        writeFileSync(join(cache, `cli-${cliBundleSha256}.gjs.mjs`), cliBundleBytes);
        const r = await runBootstrap(['--tag', '0.0.99-test'], {
            GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL: `${registryUrl}gone.sha256`,
            GJSIFY_INSTALL_BOOTSTRAP_CACHE: cache,
        });
        const out = r.stderr + r.stdout;
        assert.match(out, /Falling back to the cached bootstrap/, out);
        assert.doesNotMatch(out, /Refusing to install an UNVERIFIED bootstrap bundle/, out);
    });

    it('still refuses when the digest is unreachable and the cache holds a CORRUPT entry', async () => {
        // The name is a claim; the bytes are the evidence. An entry whose contents do not
        // hash to the digest in its own name must not be a fallback — otherwise the
        // fallback would be the hole the digest-first design closed.
        const cache = join(tmpRoot, 'corrupt-cache');
        mkdirSync(cache, { recursive: true });
        writeFileSync(join(cache, `cli-${cliBundleSha256}.gjs.mjs`), 'not the bundle\n');
        const r = await runBootstrap([], {
            GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL: `${registryUrl}gone.sha256`,
            GJSIFY_INSTALL_BOOTSTRAP_CACHE: cache,
        });
        assert.notEqual(r.status, 0);
        assert.match(r.stderr + r.stdout, /Refusing to install an UNVERIFIED bootstrap bundle/);
    });

    it('does NOT retry a 404 — the registry answered', async () => {
        goneHits = 0;
        // An EMPTY cache dir of its own, and that is not tidiness: `runBootstrap` points
        // every case at one shared cache, so by the time this runs an earlier case has
        // warmed it — and the fallback above would then answer the 404 instead of the
        // refusal this case is about. Isolating the cache keeps the two claims separable.
        const cache = join(tmpRoot, 'no-fallback-cache');
        mkdirSync(cache, { recursive: true });
        const r = await runBootstrap([], {
            GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL: `${registryUrl}gone.sha256`,
            GJSIFY_INSTALL_BOOTSTRAP_CACHE: cache,
        });
        assert.notEqual(r.status, 0, 'a missing digest must still be fatal');
        assert.match(r.stderr + r.stdout, /Refusing to install an UNVERIFIED bootstrap bundle/);
        // Retrying a 404 would only delay the same answer while making a real outage look
        // like a hang — and this is the path a user is told to reach for the opt-out on.
        assert.equal(goneHits, 1, `a 404 must not be retried, saw ${goneHits} request(s)`);
    });

    it('retries a 403 from a redirect target — the CDN hiccuped', async () => {
        cdnHits = 0;
        const r = await runBootstrap(['--tag', '0.0.99-test'], {
            GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL: `${registryUrl}cdn.sha256`,
        });
        const out = r.stderr + r.stdout;
        assert.equal(cdnHits, 2, `expected one retry after the CDN 403, saw ${cdnHits} request(s):\n${out}`);
        assert.match(out, /retry 2\/5/, 'the retry happened but was not announced');
        assert.doesNotMatch(out, /Refusing to install an UNVERIFIED bootstrap bundle/, out);
    });

    it('does NOT retry a 403 from the first hop — the host answered', async () => {
        forbiddenHits = 0;
        const cache = join(tmpRoot, 'no-fallback-cache-403');
        mkdirSync(cache, { recursive: true });
        const r = await runBootstrap([], {
            GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL: `${registryUrl}forbidden.sha256`,
            GJSIFY_INSTALL_BOOTSTRAP_CACHE: cache,
        });
        assert.notEqual(r.status, 0, 'a refused digest must still be fatal');
        assert.equal(forbiddenHits, 1, `a first-hop 403 must not be retried, saw ${forbiddenHits} request(s)`);
    });

    // The token travels to github.com / api.github.com only. The mock cannot be those
    // hosts, so GJSIFY_INSTALL_AUTH_HOSTS names 127.0.0.1 as the "GitHub" host; the
    // redirect target `localhost` is then the "objects.githubusercontent.com".
    it('sends the token to an allowed host and drops it on a redirect to another host', async () => {
        authSeen = {};
        await runBootstrap(['--tag', '0.0.99-test'], {
            GITHUB_TOKEN: 'test-token',
            GJSIFY_INSTALL_AUTH_HOSTS: '127.0.0.1',
            GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL: `${registryUrl}auth.sha256`,
        });
        assert.equal(authSeen['/auth.sha256'], 'Bearer test-token');
        assert.equal(authSeen['/auth-final.sha256'], null, 'the token followed a cross-host redirect');
    });

    it('sends no token to a host that is not allowed', async () => {
        authSeen = {};
        const r = await runBootstrap(['--tag', '0.0.99-test'], {
            GITHUB_TOKEN: 'test-token',
            GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL: `${registryUrl}auth.sha256`,
        });
        assert.equal(authSeen['/auth.sha256'], null);
        assert.doesNotMatch(r.stderr + r.stdout, /test-token/, 'the token was logged');
    });

    it('sends no Authorization header without a token', async () => {
        authSeen = {};
        await runBootstrap(['--tag', '0.0.99-test'], {
            GITHUB_TOKEN: '',
            GH_TOKEN: '',
            GJSIFY_INSTALL_AUTH_HOSTS: '127.0.0.1',
            GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL: `${registryUrl}auth.sha256`,
        });
        assert.equal(authSeen['/auth.sha256'], null);
    });

    // THE THIRD INCIDENT (2026-12): five attempts, five times 403, five times the SAME signed
    // address, because github.com answers the same request with the same signature for about a minute.
    describe('a release download that is refused', () => {
        let n = 0;
        /** `--fetch-only` with a cache of its own; the release answers from `release`. */
        async function fetchOnly(release, extraEnv = {}) {
            releaseSeen = [];
            npmHits = 0;
            const cache = join(tmpRoot, `refused-${n++}`);
            mkdirSync(cache, { recursive: true });
            const r = await runBootstrap(['--fetch-only'], {
                GJSIFY_INSTALL_AUTH_HOSTS: '127.0.0.1',
                GITHUB_TOKEN: '',
                GH_TOKEN: '',
                GJSIFY_INSTALL_FETCH_ATTEMPTS: '2',
                GJSIFY_INSTALL_BOOTSTRAP_URL: `${registryUrl}${release}`,
                GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL: `${registryUrl}${release}.sha256`,
                GJSIFY_INSTALL_REGISTRY: registryUrl,
                GJSIFY_INSTALL_BOOTSTRAP_CACHE: cache,
                ...extraEnv,
            });
            return { ...r, cache, out: r.stderr + r.stdout, cached: readdirSync(cache) };
        }
        /** What the npm mock serves: `bundle` inside a package tarball. */
        function publish(bundle, dist = {}) {
            npmTarball = gzipSync(packageTar({ 'package.json': '{}', 'dist/cli.gjs.mjs': bundle }));
            npmManifest = {
                name: '@gjsify/cli',
                version: '1.2.3',
                dist: { tarball: `${registryUrl}bootstrap.tgz`, integrity: sriSha512(npmTarball), ...dist },
            };
        }
        /** Makes `release` the default download, the only one npm stands in for. */
        const asDefault = (release) => ({ GJSIFY_INSTALL_BOOTSTRAP_NPM_FOR: `${registryUrl}${release}` });

        it('asks for another signed address on a retry, on every hop to the host itself', async () => {
            const r = await fetchOnly('releases/latest/download/cli.gjs.mjs');
            assert.equal(r.status, 0, r.out);
            assert.deepEqual(r.cached, [`cli-${cliBundleSha256}.gjs.mjs`]);
            const digest = releaseSeen.filter((url) => url.includes('.sha256'));
            assert.equal(digest.filter((url) => url.endsWith('sig=shared')).length, 1, digest.join('\n'));
            assert.equal(digest.at(-1), '/signed/cli.gjs.mjs.sha256?sig=fresh', 'the signed address was changed');
        });

        it('says who refused, without printing the signed address', async () => {
            const r = await fetchOnly('releases/dead/cli.gjs.mjs');
            assert.notEqual(r.status, 0);
            assert.match(r.out, /HTTP 403 from http:\/\/localhost:\d+\/signed\/cli\.gjs\.mjs\.sha256 /);
            assert.match(r.out, /MISS-mock/);
            assert.match(r.out, /MockRefusal/);
            assert.doesNotMatch(r.out, /sig=shared/);
        });

        it('takes the bundle from npm, checked against the integrity of the registry', async () => {
            publish(cliBundleBytes);
            const r = await fetchOnly('releases/dead/cli.gjs.mjs', asDefault('releases/dead/cli.gjs.mjs'));
            assert.equal(r.status, 0, r.out);
            assert.equal(r.stdout.trim(), join(r.cache, `cli-${cliBundleSha256}.gjs.mjs`), 'stdout is the path alone');
            assert.equal(sha256Hex(readFileSync(r.stdout.trim())), cliBundleSha256);
        });

        for (const [what, spoil] of [
            [
                'a tarball that does not match the integrity',
                () => (npmTarball = Buffer.concat([npmTarball, Buffer.from('x')])),
            ],
            [
                'a manifest without a sha512 integrity',
                () => (npmManifest.dist.integrity = 'sha1-2jmj7l5rSw0yVb/vlWAYkK/YBwk='),
            ],
            ['a manifest without any integrity', () => delete npmManifest.dist.integrity],
        ]) {
            it(`refuses ${what}`, async () => {
                publish(cliBundleBytes);
                spoil();
                const r = await fetchOnly('releases/dead/cli.gjs.mjs', asDefault('releases/dead/cli.gjs.mjs'));
                assert.notEqual(r.status, 0, r.out);
                assert.equal(npmHits, 1, 'npm was not asked');
                assert.match(r.out, /integrity/);
                assert.match(r.out, /Refusing to install an UNVERIFIED bootstrap bundle/);
                assert.deepEqual(r.cached, []);
            });
        }

        it('holds the bundle from npm to the published SHA-256 when that one arrived', async () => {
            publish('print("another build");\n');
            const r = await fetchOnly('releases/half-dead/cli.gjs.mjs', asDefault('releases/half-dead/cli.gjs.mjs'));
            assert.notEqual(r.status, 0, r.out);
            assert.equal(npmHits, 1, 'npm was not asked');
            assert.match(r.out, /SHA-256 mismatch/);
            assert.deepEqual(r.cached, []);
        });

        it('does not ask npm when the release answered with the wrong bytes', async () => {
            publish(cliBundleBytes);
            const r = await fetchOnly('releases/wrong/cli.gjs.mjs', asDefault('releases/wrong/cli.gjs.mjs'));
            assert.notEqual(r.status, 0, r.out);
            assert.match(r.out, /SHA-256 mismatch/);
            assert.equal(npmHits, 0, 'a mismatch is an answer, not an outage');
        });

        // npm can only offer its newest version. Swapped in for a pinned release, or for a digest
        // somebody named, that would be another program than the one asked for.
        it('does not replace a pinned release with the newest one from npm', async () => {
            publish(cliBundleBytes);
            const r = await fetchOnly('releases/download/dead/cli.gjs.mjs', asDefault('releases/dead/cli.gjs.mjs'));
            assert.notEqual(r.status, 0, r.out);
            assert.equal(npmHits, 0);
        });

        it('does not go around a digest somebody named', async () => {
            publish(cliBundleBytes);
            const r = await fetchOnly('releases/dead/cli.gjs.mjs', {
                ...asDefault('releases/dead/cli.gjs.mjs'),
                GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL: `${registryUrl}releases/download/dead/cli.gjs.mjs.sha256`,
            });
            assert.notEqual(r.status, 0, r.out);
            assert.match(r.out, /Refusing to install an UNVERIFIED bootstrap bundle/);
            assert.equal(npmHits, 0);
        });
    });
});
