// The prefix API end to end against a loopback registry: resolve, download, extract,
// launchers, update, removal. Runs on Node and GJS, so a green GJS row is the proof that
// an application can install from inside its own GJS process.

import { describe, expect, it } from '@gjsify/unit';
import { createTarball } from '@gjsify/tar';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { install, installedVersion, uninstall, type PrefixInstallOptions } from './prefix.js';

interface Published {
    name: string;
    version: string;
    dependencies?: Record<string, string>;
    os?: string[];
    /** Text of `cli.js`, which the package then declares as its bin. */
    bin?: string;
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
    { name: 'hostile', version: '1.0.0', dependencies: { '../../victim': '*' } },
];

/** `latest` per name; a test moves it to publish a newer version. */
type Tags = Record<string, string>;

async function withRegistry(run: (opts: PrefixInstallOptions & { binDir: string }, tags: Tags) => Promise<void>) {
    const tarballs = new Map<string, Uint8Array>();
    for (const pkg of PACKAGES) {
        const { bin, ...manifest } = pkg;
        const enc = new TextEncoder();
        tarballs.set(
            `/${pkg.name}/-/${pkg.version}.tgz`,
            await createTarball([
                {
                    name: 'package/package.json',
                    body: enc.encode(JSON.stringify({ ...manifest, ...(bin && { bin: { agent: 'cli.js' } }) })),
                },
                ...(bin ? [{ name: 'package/cli.js', body: enc.encode(bin) }] : []),
            ]),
        );
    }
    const tags: Tags = {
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
                    versions.map(({ bin: _bin, ...manifest }) => {
                        const path = `/${manifest.name}/-/${manifest.version}.tgz`;
                        const sha512 = createHash('sha512').update(tarballs.get(path)!).digest('base64');
                        return [
                            manifest.version,
                            { ...manifest, dist: { tarball: origin + path, integrity: `sha512-${sha512}` } },
                        ];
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
            });
        });
    });
};
