// The prefix API end to end against a loopback registry: resolve, download, extract,
// launchers, update, removal. Runs on Node and GJS, so a green GJS row is the proof that
// an application can install from inside its own GJS process.

import { describe, expect, it } from '@gjsify/unit';
import { createTarball, gzip } from '@gjsify/tar';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parseNpmrc } from '@gjsify/npm-registry';

import { install, installedVersion, uninstall, type PrefixInstallOptions } from './prefix.js';

interface Published {
    name: string;
    version: string;
    dependencies?: Record<string, string>;
    os?: string[];
    /** Text of `cli.js`, which the package then declares as its bin `agent`. */
    bin?: string;
    scripts?: Record<string, string>;
    /** What the registry says about the tarball instead of an SRI `integrity`. */
    dist?: 'shasum' | 'wrong-shasum' | 'nothing';
}

const PACKAGES: Published[] = [
    {
        name: '@acme/agent',
        version: '1.0.0',
        dependencies: { shared: '^1.0.0' },
        bin: '#!/bin/sh\necho agent 1 "$@"\n',
    },
    {
        name: '@acme/agent',
        version: '1.1.0',
        dependencies: { shared: '^1.0.0' },
        bin: '#!/bin/sh\necho agent 1.1 "$@"\n',
    },
    { name: '@acme/agent', version: '2.0.0', bin: '#!/bin/sh\necho agent 2 "$@"\n' },
    { name: 'other', version: '1.0.0', dependencies: { shared: '^2.0.0', leaf: '*' } },
    { name: 'other', version: '1.1.0', dependencies: { shared: '^2.0.0', leaf: '*' } },
    { name: 'shared', version: '1.0.0' },
    { name: 'shared', version: '2.0.0' },
    { name: 'leaf', version: '1.0.0' },
    { name: 'foreign', version: '1.0.0', os: ['no-such-os'] },
    { name: 'broken', version: '1.0.0', dependencies: { shared: '^1.0.0', truncated: '*' } },
    { name: 'truncated', version: '1.0.0' },
    { name: '@acme/app', version: '1.0.0', dependencies: { shared: '^1.0.0' }, bin: '#!/bin/sh\n' },
    { name: '@acme/app', version: '2.0.0', dependencies: { shared: '^2.0.0', truncated: '*' } },
    { name: '@acme/app', version: '3.0.0', dependencies: { shared: '^2.0.0', '@zz/last': '*' } },
    { name: '@zz/last', version: '1.0.0' },
    { name: 'rival', version: '1.0.0', bin: '#!/bin/sh\necho rival\n' },
    { name: 'scripted', version: '1.0.0', scripts: { postinstall: 'node download.js' } },
    { name: 'old-registry', version: '1.0.0', dist: 'shasum' },
    { name: 'tampered', version: '1.0.0', dist: 'wrong-shasum' },
    { name: 'unverified', version: '1.0.0', dist: 'nothing' },
    { name: 'hostile', version: '1.0.0', dependencies: { '../../victim': '*' } },
];

/** `latest` per name; a test moves it to publish a newer version. */
type Tags = Record<string, string>;

async function withRegistry(run: (opts: PrefixInstallOptions & { binDir: string }, tags: Tags) => Promise<void>) {
    const tarballs = new Map<string, Uint8Array>();
    for (const pkg of PACKAGES) {
        const { bin, dist: _dist, ...manifest } = pkg;
        const enc = new TextEncoder();
        tarballs.set(
            `/${pkg.name}/-/${pkg.version}.tgz`,
            await gzip(
                await createTarball([
                    {
                        name: 'package/package.json',
                        body: enc.encode(JSON.stringify({ ...manifest, ...(bin && { bin: { agent: 'cli.js' } }) })),
                    },
                    ...(bin ? [{ name: 'package/cli.js', body: enc.encode(bin) }] : []),
                ]),
            ),
        );
    }
    const tags: Tags = {
        ...Object.fromEntries(PACKAGES.map(({ name, version }) => [name, version])),
        '@acme/agent': '1.0.0',
        other: '1.0.0',
        shared: '2.0.0',
        leaf: '1.0.0',
        foreign: '1.0.0',
        broken: '1.0.0',
        truncated: '1.0.0',
        hostile: '1.0.0',
    };
    let origin = '';
    const server = createServer((req, res) => {
        const url = decodeURIComponent(req.url ?? '');
        const tarball = tarballs.get(url);
        if (tarball) {
            res.writeHead(200, { 'content-type': 'application/octet-stream' });
            res.end(url.startsWith('/truncated/') ? Buffer.from('not a tarball') : Buffer.from(tarball));
            return;
        }
        const versions = PACKAGES.filter((pkg) => `/${pkg.name}` === url);
        if (versions.length === 0) {
            res.writeHead(404).end('{}');
            return;
        }
        res.writeHead(200, { 'content-type': 'application/json' }).end(
            JSON.stringify({
                name: versions[0]!.name,
                'dist-tags': { latest: tags[versions[0]!.name] },
                versions: Object.fromEntries(
                    versions.map(({ bin: _bin, dist, ...manifest }) => {
                        const path = `/${manifest.name}/-/${manifest.version}.tgz`;
                        const hash = (algorithm: string) => createHash(algorithm).update(tarballs.get(path)!);
                        const claim = {
                            shasum: { shasum: hash('sha1').digest('hex') },
                            'wrong-shasum': { shasum: '0'.repeat(40) },
                            nothing: {},
                            integrity: { integrity: `sha512-${hash('sha512').digest('base64')}` },
                        }[dist ?? 'integrity'];
                        return [manifest.version, { ...manifest, dist: { tarball: origin + path, ...claim } }];
                    }),
                ),
            }),
        );
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const root = mkdtempSync(join(tmpdir(), 'gjsify-prefix-'));
    const cacheBefore = process.env.XDG_CACHE_HOME;
    process.env.XDG_CACHE_HOME = join(root, 'cache');
    try {
        await run({ prefix: join(root, 'prefix'), binDir: join(root, 'bin'), registry: origin }, tags);
    } finally {
        if (cacheBefore === undefined) delete process.env.XDG_CACHE_HOME;
        else process.env.XDG_CACHE_HOME = cacheBefore;
        server.close();
        rmSync(root, { recursive: true, force: true });
    }
}

const readLock = (prefix: string) => JSON.parse(readFileSync(join(prefix, 'gjsify-lock.json'), 'utf-8'));

/** What the installer keeps in `node_modules/` for itself and must not leave behind. */
const leftovers = (prefix: string) =>
    readdirSync(join(prefix, 'node_modules')).filter((name) => name.startsWith('.') && name !== '.bin');

/** Abort `controller` when the next tarball starts to decompress. */
function abortDuringGunzip(controller: AbortController): () => void {
    const original = globalThis.DecompressionStream;
    globalThis.DecompressionStream = class extends original {
        constructor(format: CompressionFormat) {
            super(format);
            queueMicrotask(() => controller.abort());
        }
    };
    return () => {
        globalThis.DecompressionStream = original;
    };
}

const failure = (promise: Promise<unknown>): Promise<string> =>
    promise.then(
        () => '<no error>',
        (err: unknown) => String(err),
    );

export default async () => {
    await describe('install into a prefix', async () => {
        await it('installs a package with its dependencies and a launcher that runs', async () => {
            await withRegistry(async (opts) => {
                const phases: string[] = [];
                const result = await install(['@acme/agent'], {
                    ...opts,
                    progress: { beginPhase: (phase) => phases.push(phase), update() {}, endPhase() {} },
                });

                expect(result.installed).toStrictEqual([{ name: '@acme/agent', version: '1.0.0' }]);
                expect(installedVersion('@acme/agent', opts.prefix)).toBe('1.0.0');
                expect(installedVersion('shared', opts.prefix)).toBe('1.0.0');
                expect(phases).toStrictEqual(['resolve', 'download']);
                expect(result.bins.map((bin) => bin.link)).toStrictEqual([join(opts.binDir, 'agent')]);
                if (process.platform !== 'win32') {
                    const out = spawnSync(join(opts.binDir, 'agent'), ['hi'], { encoding: 'utf-8' });
                    expect(out.stdout).toBe('agent 1 hi\n');
                }
            });
        });

        await it('orders calls that name one prefix through a symlink', async () => {
            await withRegistry(async (opts) => {
                mkdirSync(opts.prefix, { recursive: true });
                const alias = join(opts.prefix, '..', 'alias');
                symlinkSync(opts.prefix, alias, 'junction');
                await Promise.all([install(['@acme/agent'], opts), install(['other'], { ...opts, prefix: alias })]);
                expect(readLock(opts.prefix).requested.length).toBe(2);
                // The launcher was written through the alias; its owner is found through either name.
                await uninstall(['@acme/agent'], { ...opts, prefix: alias });
                expect(readdirSync(opts.binDir)).toStrictEqual([]);
            });
        });

        await it('lets `registry` win over a scope of the npmrc', async () => {
            await withRegistry(async (opts) => {
                const npmrc = parseNpmrc('@acme:registry=http://127.0.0.1:1/\n');
                await install(['@acme/agent'], { ...opts, npmrc });
                expect(installedVersion('@acme/agent', opts.prefix)).toBe('1.0.0');
            });
        });

        await it('names the packages whose install script did not run', async () => {
            await withRegistry(async (opts) => {
                const { skippedScripts } = await install(['scripted', 'other'], opts);
                expect(skippedScripts).toStrictEqual([{ name: 'scripted', version: '1.0.0', script: 'postinstall' }]);
            });
        });

        await it('answers null for a package the prefix does not hold', () => {
            expect(installedVersion('nothing', join(tmpdir(), 'gjsify-no-such-prefix'))).toBeNull();
        });

        await it('updates to a pinned version and drops the dependency it no longer has', async () => {
            await withRegistry(async (opts) => {
                await install(['@acme/agent@1.0.0'], opts);
                await install(['@acme/agent@2.0.0'], opts);
                expect(installedVersion('@acme/agent', opts.prefix)).toBe('2.0.0');
                expect(installedVersion('shared', opts.prefix)).toBeNull();
            });
        });

        await it('follows a moved `latest` and a widened range when asked again', async () => {
            await withRegistry(async (opts, tags) => {
                await install(['other@latest', '@acme/agent@1.0.0'], opts);
                tags.other = '1.1.0';
                await install(['other@latest'], opts);
                expect(installedVersion('other', opts.prefix)).toBe('1.1.0');
                await install(['@acme/agent@^1'], opts);
                expect(installedVersion('@acme/agent', opts.prefix)).toBe('1.1.0');
            });
        });

        await it('keeps packages it was not asked about, and gives each its own dependency version', async () => {
            await withRegistry(async (opts, tags) => {
                await install(['@acme/agent'], opts);
                tags['@acme/agent'] = '2.0.0';
                await install(['other'], opts);

                expect(installedVersion('@acme/agent', opts.prefix)).toBe('1.0.0');
                expect(installedVersion('shared', opts.prefix)).toBe('1.0.0');
                expect(installedVersion('shared', join(opts.prefix, 'node_modules', 'other'))).toBe('2.0.0');
            });
        });

        await it('orders two calls for one prefix made at the same time', async () => {
            await withRegistry(async (opts) => {
                await Promise.all([install(['@acme/agent'], opts), install(['other'], opts)]);
                expect(installedVersion('@acme/agent', opts.prefix)).toBe('1.0.0');
                expect(installedVersion('other', opts.prefix)).toBe('1.0.0');
            });
        });
    });

    await describe('a failed install into a prefix', async () => {
        await it('leaves no trace of a package this platform cannot run', async () => {
            await withRegistry(async (opts) => {
                await install(['@acme/agent'], opts);
                expect(await failure(install(['foreign'], opts))).toContain('Unsupported platform for foreign@1.0.0');
                // The record must not name it, or this next call would fail on it again.
                await install(['other'], opts);
                expect(installedVersion('foreign', opts.prefix)).toBeNull();
                expect(installedVersion('@acme/agent', opts.prefix)).toBe('1.0.0');
            });
        });

        await it('removes what it placed when a tarball is corrupt', async () => {
            await withRegistry(async (opts) => {
                expect(await failure(install(['broken'], opts))).not.toBe('<no error>');
                expect(installedVersion('broken', opts.prefix)).toBeNull();
                expect(existsSync(join(opts.prefix, 'gjsify-lock.json'))).toBe(false);
                const left = readdirSync(join(opts.prefix, 'node_modules')).filter((n) => n !== '.bin');
                expect(left).toStrictEqual([]);
            });
        });

        await it('refuses a dependency whose name is a path, and touches nothing there', async () => {
            await withRegistry(async (opts) => {
                const victim = join(opts.prefix, '..', 'victim');
                mkdirSync(victim, { recursive: true });
                expect(await failure(install(['hostile'], opts))).toContain('Invalid package name "../../victim"');
                expect(existsSync(victim)).toBe(true);
                expect(installedVersion('hostile', opts.prefix)).toBeNull();
            });
        });

        await it('keeps the old tree when a package of an update is corrupt', async () => {
            await withRegistry(async (opts) => {
                await install(['@acme/app@1.0.0'], opts);
                const lock = readLock(opts.prefix);
                expect(await failure(install(['@acme/app@2.0.0'], opts))).not.toBe('<no error>');
                expect(installedVersion('@acme/app', opts.prefix)).toBe('1.0.0');
                expect(installedVersion('shared', opts.prefix)).toBe('1.0.0');
                expect(readLock(opts.prefix)).toStrictEqual(lock);
                expect(leftovers(opts.prefix)).toStrictEqual([]);
            });
        });

        await it('puts the old tree back when the last package cannot be moved in', async () => {
            await withRegistry(async (opts) => {
                await install(['@acme/app@1.0.0'], opts);
                writeFileSync(join(opts.prefix, 'node_modules', '@zz'), 'a file where the scope goes');
                expect(await failure(install(['@acme/app@3.0.0'], opts))).not.toBe('<no error>');
                expect(installedVersion('@acme/app', opts.prefix)).toBe('1.0.0');
                expect(installedVersion('shared', opts.prefix)).toBe('1.0.0');
                expect(leftovers(opts.prefix)).toStrictEqual([]);
            });
        });

        await it('writes nothing after an abort in the middle of an extract', async () => {
            await withRegistry(async (opts) => {
                const controller = new AbortController();
                const restore = abortDuringGunzip(controller);
                try {
                    const message = await failure(install(['@acme/agent'], { ...opts, signal: controller.signal }));
                    expect(message).not.toBe('<no error>');
                    // An extract that outlived the call would have written by now.
                    await new Promise((done) => setTimeout(done, 200));
                } finally {
                    restore();
                }
                expect(readdirSync(join(opts.prefix, 'node_modules'))).toStrictEqual([]);
            });
        });

        await it('sweeps what a killed install left', async () => {
            await withRegistry(async (opts) => {
                mkdirSync(join(opts.prefix, 'node_modules', '.gjsify-staging', '1-1', 'half'), { recursive: true });
                await install(['@acme/agent'], opts);
                expect(leftovers(opts.prefix)).toStrictEqual([]);
            });
        });

        await it('does not sweep through a link in place of its staging directory', async () => {
            await withRegistry(async (opts) => {
                const outside = join(opts.prefix, 'outside');
                mkdirSync(join(outside, 'photos'), { recursive: true });
                mkdirSync(join(opts.prefix, 'node_modules'));
                symlinkSync(outside, join(opts.prefix, 'node_modules', '.gjsify-staging'), 'junction');
                await install(['@acme/agent'], opts);
                expect(readdirSync(outside)).toStrictEqual(['photos']);
                expect(leftovers(opts.prefix)).toStrictEqual([]);
            });
        });

        await it('checks a tarball by its shasum when there is no integrity, and refuses one with neither', async () => {
            await withRegistry(async (opts) => {
                await install(['old-registry'], opts);
                expect(readLock(opts.prefix).packages['node_modules/old-registry'].integrity).toMatch(/^sha1-/);
                expect(await failure(install(['tampered'], opts))).toContain('integrity mismatch');
                expect(await failure(install(['unverified'], opts))).toContain('neither integrity nor shasum');
                expect(installedVersion('tampered', opts.prefix)).toBeNull();
                expect(installedVersion('unverified', opts.prefix)).toBeNull();
            });
        });

        await it('does not name the password of a registry URL', async () => {
            await withRegistry(async (opts) => {
                const registry = opts.registry!.replace('://', '://me:s3cret@');
                const message = await failure(install(['no-such-package'], { ...opts, registry }));
                expect(message).toContain('no-such-package');
                expect(message).not.toContain('s3cret');
                await install(['@acme/agent'], { ...opts, registry });
                expect(installedVersion('@acme/agent', opts.prefix)).toBe('1.0.0');
            });
        });

        await it('undoes an update whose launcher cannot be written', async () => {
            await withRegistry(async (opts) => {
                await install(['@acme/agent@1.0.0'], opts);
                const lock = readLock(opts.prefix);
                const launcher = readFileSync(join(opts.binDir, 'agent'), 'utf-8');
                // No directory can be made below a file, whoever runs this.
                const binDir = join(opts.prefix, 'gjsify-lock.json', 'bin');
                expect(await failure(install(['@acme/agent@2.0.0'], { ...opts, binDir }))).not.toBe('<no error>');
                expect(installedVersion('@acme/agent', opts.prefix)).toBe('1.0.0');
                expect(installedVersion('shared', opts.prefix)).toBe('1.0.0');
                expect(readLock(opts.prefix)).toStrictEqual(lock);
                expect(readFileSync(join(opts.binDir, 'agent'), 'utf-8')).toBe(launcher);
                expect(leftovers(opts.prefix)).toStrictEqual([]);
            });
        });

        await it('leaves no .bin entry of a package it rolled back', async () => {
            await withRegistry(async (opts) => {
                await install(['shared'], opts);
                const binDir = join(opts.prefix, 'gjsify-lock.json', 'bin');
                expect(await failure(install(['rival'], { ...opts, binDir }))).not.toBe('<no error>');
                const dotBin = join(opts.prefix, 'node_modules', '.bin');
                expect(existsSync(dotBin) ? readdirSync(dotBin) : []).toStrictEqual([]);
            });
        });

        await it('keeps the old lockfile until the new tree is in place', async () => {
            await withRegistry(async (opts) => {
                await install(['@acme/agent@1.0.0'], opts);
                const seen: string[] = [];
                const note = () => {
                    seen.push(readLock(opts.prefix).packages['node_modules/@acme/agent'].version);
                };
                await install(['@acme/agent@2.0.0'], {
                    ...opts,
                    progress: { beginPhase: note, update: note, endPhase: note },
                });
                expect([...new Set(seen)]).toStrictEqual(['1.0.0']);
                expect(readLock(opts.prefix).packages['node_modules/@acme/agent'].version).toBe('2.0.0');
            });
        });

        await it('does not start to decompress after an abort', async () => {
            await withRegistry(async (opts) => {
                await install(['leaf'], opts);
                // The second install reads the tarball from the cache, and the abort comes while
                // that is hashed: after the pool's own check, before the extract.
                const controller = new AbortController();
                const { subtle } = globalThis.crypto;
                const digest = subtle.digest;
                const Original = globalThis.DecompressionStream;
                let started = 0;
                subtle.digest = async (...args: Parameters<typeof digest>) => {
                    const hash = await digest.apply(subtle, args);
                    controller.abort();
                    return hash;
                };
                globalThis.DecompressionStream = class extends Original {
                    constructor(format: CompressionFormat) {
                        super(format);
                        started++;
                    }
                };
                try {
                    const again = { ...opts, prefix: `${opts.prefix}-2`, signal: controller.signal };
                    expect(await failure(install(['leaf'], again))).not.toBe('<no error>');
                    expect(controller.signal.aborted).toBe(true);
                    expect(started).toBe(0);
                } finally {
                    subtle.digest = digest;
                    globalThis.DecompressionStream = Original;
                }
            });
        });

        await it('stops on an aborted signal', async () => {
            await withRegistry(async (opts) => {
                const controller = new AbortController();
                controller.abort();
                const message = await failure(install(['@acme/agent'], { ...opts, signal: controller.signal }));
                expect(message).not.toBe('<no error>');
                expect(installedVersion('@acme/agent', opts.prefix)).toBeNull();
            });
        });
    });

    await describe('launchers in binDir', async () => {
        await it('leaves a file and a launcher the package does not own, and reports them', async () => {
            await withRegistry(async (opts) => {
                const link = join(opts.binDir, 'agent');
                mkdirSync(opts.binDir, { recursive: true });
                writeFileSync(link, 'mine');
                const first = await install(['rival'], opts);
                expect(readFileSync(link, 'utf-8')).toBe('mine');
                expect(first.bins).toStrictEqual([]);
                expect(first.refusedBins.map((bin) => bin.link)).toStrictEqual([link]);

                rmSync(link);
                expect((await install(['rival'], opts)).bins.length).toBe(1);
                const launcher = readFileSync(link, 'utf-8');
                const second = await install(['@acme/agent'], opts);
                expect(second.refusedBins.map((bin) => bin.name)).toStrictEqual(['agent']);
                expect(readFileSync(link, 'utf-8')).toBe(launcher);

                await uninstall(['@acme/agent'], opts);
                expect(existsSync(link)).toBe(true);
                // Its own launcher it does replace.
                expect((await install(['rival'], opts)).refusedBins).toStrictEqual([]);
            });
        });
    });

    await describe('a prefix with an apostrophe', async () => {
        await it('recognises its own launchers', async () => {
            await withRegistry(async (base) => {
                const opts = { ...base, prefix: join(base.prefix, "it's mine") };
                await install(['@acme/agent@1.0.0'], opts);
                expect((await install(['@acme/agent@2.0.0'], opts)).refusedBins).toStrictEqual([]);
                await uninstall(['@acme/agent'], opts);
                expect(readdirSync(opts.binDir)).toStrictEqual([]);
            });
        });
    });

    await describe('uninstall from a prefix', async () => {
        await it('removes the package, its launcher and the dependencies only it needed', async () => {
            await withRegistry(async (opts) => {
                await install(['@acme/agent', 'other'], opts);
                expect(await uninstall(['other', 'never-installed'], opts)).toStrictEqual(['other']);
                expect(installedVersion('other', opts.prefix)).toBeNull();
                expect(installedVersion('leaf', opts.prefix)).toBeNull();
                expect(installedVersion('shared', opts.prefix)).toBe('1.0.0');
                expect(existsSync(join(opts.binDir, 'agent'))).toBe(true);

                writeFileSync(join(opts.binDir, 'unrelated'), '#!/bin/sh\n');
                await uninstall(['@acme/agent'], opts);
                expect(readdirSync(opts.binDir)).toStrictEqual(['unrelated']);
                const lock = JSON.parse(readFileSync(join(opts.prefix, 'gjsify-lock.json'), 'utf-8'));
                expect(lock.requested).toStrictEqual([]);
                expect(lock.packages).toStrictEqual({});
                expect(readdirSync(join(opts.prefix, 'node_modules', '.bin'))).toStrictEqual([]);
            });
        });
    });
};
