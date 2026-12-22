import { describe, it, expect } from '@gjsify/unit';
import {
    DEFAULT_REGISTRY,
    parseNpmrc,
    packumentUrl,
    registryFor,
    resolveAuthForUrl,
    buildHeaders,
    verifyIntegrity,
    fetchPackument,
    fetchPackumentConditional,
    fetchTarball,
    PackageNotFoundError,
    IntegrityError,
    RegistryUnreachableError,
    type NpmrcConfig,
} from './index.js';

const sampleNpmrc = `
# default registry override
registry = https://registry.example.com/

# scoped registry
@gjsify:registry = https://registry.npmjs.org/
@private:registry = "https://artifacts.example.com/api/npm/"

# token auth
//registry.npmjs.org/:_authToken = npm_FAKETOKEN_abc123
//artifacts.example.com/api/npm/:_authToken = \${NPM_TOKEN_BASIC}

# basic auth
//mirror.example.com/:username = alice
//mirror.example.com/:_password = c2VjcmV0
`;

function makeMockFetch(handler: (url: string, init?: RequestInit) => Promise<Response>): typeof fetch {
    return ((url: string | URL | Request, init?: RequestInit) => {
        const u = typeof url === 'string' ? url : url.toString();
        return handler(u, init);
    }) as typeof fetch;
}

export default async () => {
    await describe('@gjsify/npm-registry — packumentUrl + registryFor', async () => {
        await it('plain name', async () => {
            expect(packumentUrl('lodash', DEFAULT_REGISTRY)).toBe('https://registry.npmjs.org/lodash');
        });

        await it('scoped name encodes slash', async () => {
            expect(packumentUrl('@gjsify/path', DEFAULT_REGISTRY)).toBe('https://registry.npmjs.org/%40gjsify/path');
        });

        await it('registryFor picks scope override', async () => {
            const npmrc: NpmrcConfig = {
                registry: 'https://default/',
                scopes: { '@gjsify': 'https://gjsify-registry/' },
                authTokens: {},
                basicAuth: {},
            };
            expect(registryFor('@gjsify/cli', npmrc)).toBe('https://gjsify-registry/');
            expect(registryFor('lodash', npmrc)).toBe('https://default/');
            expect(registryFor('lodash', undefined)).toBe(DEFAULT_REGISTRY);
        });
    });

    await describe('@gjsify/npm-registry — parseNpmrc', async () => {
        await it('parses registry + scopes + tokens + basic', async () => {
            const cfg = parseNpmrc(sampleNpmrc);
            expect(cfg.registry).toBe('https://registry.example.com/');
            expect(cfg.scopes['@gjsify']).toBe('https://registry.npmjs.org/');
            expect(cfg.scopes['@private']).toBe('https://artifacts.example.com/api/npm/');
            expect(cfg.authTokens['//registry.npmjs.org']).toBe('npm_FAKETOKEN_abc123');
            expect(cfg.basicAuth['//mirror.example.com'].username).toBe('alice');
            expect(cfg.basicAuth['//mirror.example.com'].password).toBe('secret');
        });

        await it('expands ${ENV_VAR} from process.env when present', async () => {
            const proc = (globalThis as { process?: { env?: Record<string, string> } }).process;
            const original = proc?.env?.NPM_TOKEN_BASIC;
            if (proc?.env) proc.env.NPM_TOKEN_BASIC = 'from-env-token';
            try {
                const cfg = parseNpmrc(sampleNpmrc);
                expect(cfg.authTokens['//artifacts.example.com/api/npm']).toBe('from-env-token');
            } finally {
                if (proc?.env) {
                    if (original === undefined) delete proc.env.NPM_TOKEN_BASIC;
                    else proc.env.NPM_TOKEN_BASIC = original;
                }
            }
        });

        await it('ignores comments + blank lines', async () => {
            const cfg = parseNpmrc('\n# comment\n;another\n   \nregistry=https://x/\n');
            expect(cfg.registry).toBe('https://x/');
        });
    });

    await describe('@gjsify/npm-registry — auth resolution', async () => {
        await it('longest path-prefix wins', async () => {
            const cfg: NpmrcConfig = {
                registry: DEFAULT_REGISTRY,
                scopes: {},
                authTokens: {
                    '//artifacts.example.com': 'wide-token',
                    '//artifacts.example.com/api/npm': 'narrow-token',
                },
                basicAuth: {},
            };
            expect(resolveAuthForUrl('https://artifacts.example.com/api/npm/lodash', cfg)).toBe('Bearer narrow-token');
        });

        await it('host-only token applies to root URLs', async () => {
            const cfg: NpmrcConfig = {
                registry: DEFAULT_REGISTRY,
                scopes: {},
                authTokens: { '//registry.npmjs.org': 'tok-1' },
                basicAuth: {},
            };
            expect(resolveAuthForUrl('https://registry.npmjs.org/lodash', cfg)).toBe('Bearer tok-1');
        });

        await it('buildHeaders attaches token + UA', async () => {
            const cfg: NpmrcConfig = {
                registry: DEFAULT_REGISTRY,
                scopes: {},
                authTokens: { '//registry.npmjs.org': 'tok-x' },
                basicAuth: {},
            };
            const h = buildHeaders('https://registry.npmjs.org/lodash', { npmrc: cfg });
            expect(h['authorization']).toBe('Bearer tok-x');
            expect(typeof h['user-agent']).toBe('string');
        });

        await it('buildHeaders UA carries the package version, not a hard-coded one', async () => {
            // Guards the `gjsify.defineFromPackageJson` wiring end-to-end: the
            // build must substitute `__PACKAGE_VERSION__` with this package's
            // own `package.json#version`. Asserting the SHAPE (a real semver,
            // never the `0.0.0-dev` define-did-not-run marker) rather than a
            // literal keeps the test from becoming the next thing that drifts.
            const ua = buildHeaders('https://registry.npmjs.org/lodash', {})['user-agent'];
            expect(ua.startsWith('gjsify-install/')).toBe(true);
            const version = ua.slice('gjsify-install/'.length);
            expect(/^\d+\.\d+\.\d+/.test(version)).toBe(true);
            expect(version).not.toBe('0.0.0-dev');
        });

        await it('buildHeaders defaults accept-encoding to identity', async () => {
            const h = buildHeaders('https://registry.npmjs.org/lodash', {});
            expect(h['accept-encoding']).toBe('identity');
        });

        await it('buildHeaders honours an explicit acceptEncoding', async () => {
            const h = buildHeaders('https://registry.npmjs.org/lodash', { acceptEncoding: 'gzip' });
            expect(h['accept-encoding']).toBe('gzip');
        });
    });

    await describe('@gjsify/npm-registry — verifyIntegrity', async () => {
        await it('verifies sha256 of known bytes', async () => {
            const data = new TextEncoder().encode('hello world');
            // sha256("hello world") = uU0nuZNNPgilLlLX2n2r+sSE7+N6U4DukIj3rOLvzek=
            const expected = 'sha256-uU0nuZNNPgilLlLX2n2r+sSE7+N6U4DukIj3rOLvzek=';
            expect(await verifyIntegrity(data, expected)).toBe(true);
        });

        await it('rejects bad digest', async () => {
            const data = new TextEncoder().encode('hello world');
            expect(await verifyIntegrity(data, 'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=')).toBe(false);
        });

        await it('accepts any of multiple digests', async () => {
            const data = new TextEncoder().encode('hello world');
            const composite =
                'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA= ' +
                'sha256-uU0nuZNNPgilLlLX2n2r+sSE7+N6U4DukIj3rOLvzek=';
            expect(await verifyIntegrity(data, composite)).toBe(true);
        });
    });

    await describe('@gjsify/npm-registry — the strongest hash decides', async () => {
        const data = new TextEncoder().encode('hello world');
        const SHA1 = 'sha1-Kq5sNclPz7QV2+lfQIuc6R7oRu0=';
        const SHA256 = 'sha256-uU0nuZNNPgilLlLX2n2r+sSE7+N6U4DukIj3rOLvzek=';

        await it('refuses a wrong sha512 beside a valid sha1', async () => {
            expect(await verifyIntegrity(data, SHA1)).toBe(true);
            expect(await verifyIntegrity(data, `${SHA1} sha512-${'A'.repeat(86)}==`)).toBe(false);
            expect(await verifyIntegrity(data, `${SHA1} sha512-short`)).toBe(false);
        });

        await it('accepts any of several hashes of the strongest algorithm', async () => {
            expect(await verifyIntegrity(data, `sha256-${'A'.repeat(43)}= ${SHA256}?opt sha1-AAAA`)).toBe(true);
        });
    });

    await describe('@gjsify/npm-registry — credentials in a registry URL', async () => {
        const registry = 'https://me:p%40ss@r.example/';

        await it('sends them as a header and never as part of the URL', async () => {
            const seen: { url: string; authorization: string | null }[] = [];
            const mock = makeMockFetch(async (url, init) => {
                seen.push({ url, authorization: new Headers(init?.headers).get('authorization') });
                return new Response('{"name":"x","versions":{}}', { status: 200 });
            });
            await fetchPackument('x', { registry, fetch: mock });
            await fetchPackument('x', { registry, fetch: mock, headers: { Authorization: 'Bearer t' } });
            expect(seen).toStrictEqual([
                { url: 'https://r.example/x', authorization: `Basic ${btoa('me:p@ss')}` },
                { url: 'https://r.example/x', authorization: 'Bearer t' },
            ]);
        });

        await it('keeps them out of every error', async () => {
            const errors: unknown[] = [];
            for (const status of [404, 400]) {
                const mock = makeMockFetch(async () => new Response('', { status }));
                const opts = { registry, fetch: mock, retries: 0 };
                errors.push(await fetchPackument('x', opts).catch((err) => err));
                errors.push(await fetchTarball(`${registry}x.tgz`, opts).catch((err) => err));
            }
            const ok = makeMockFetch(async () => new Response('x', { status: 200 }));
            errors.push(await fetchTarball(`${registry}x.tgz`, { fetch: ok, integrity: 'sha1-x' }).catch((err) => err));
            const down = makeMockFetch(async (url) => {
                throw new TypeError(`cannot reach ${url} for ${registry}`);
            });
            errors.push(await fetchPackument('x', { registry, fetch: down, retries: 0 }).catch((err) => err));
            const hang = makeMockFetch(
                (_url, init) =>
                    new Promise((_resolve, reject) => {
                        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
                    }),
            );
            errors.push(
                await fetchPackument('x', { registry, fetch: hang, retries: 0, timeoutMs: 5 }).catch((err) => err),
            );
            expect(errors.length).toBe(7);
            for (const err of errors) {
                expect(err instanceof Error).toBe(true);
                const { message, url } = err as Error & { url?: string };
                expect(`${message} ${url}`).toContain('r.example');
                expect(`${message} ${url}`).not.toContain('p%40ss');
            }
        });
    });

    await describe('@gjsify/npm-registry — fetchPackument (mocked)', async () => {
        await it('parses a happy-path packument', async () => {
            const mock = makeMockFetch(async (url) => {
                if (url === 'https://registry.npmjs.org/lodash') {
                    return new Response(
                        JSON.stringify({
                            name: 'lodash',
                            'dist-tags': { latest: '4.17.21' },
                            versions: {
                                '4.17.21': {
                                    name: 'lodash',
                                    version: '4.17.21',
                                    dist: { tarball: 'https://registry.npmjs.org/lodash/-/lodash-4.17.21.tgz' },
                                },
                            },
                        }),
                        { status: 200, headers: { 'content-type': 'application/json' } },
                    );
                }
                return new Response('nope', { status: 404 });
            });
            const p = await fetchPackument('lodash', { fetch: mock });
            expect(p.name).toBe('lodash');
            expect(p['dist-tags'].latest).toBe('4.17.21');
            expect(p.versions['4.17.21'].dist.tarball).toMatch(/lodash-4\.17\.21\.tgz$/);
        });

        await it('rejects on schema mismatch', async () => {
            const mock = makeMockFetch(async () => new Response(JSON.stringify({ name: 'lodash' }), { status: 200 }));
            let threw = false;
            try {
                await fetchPackument('lodash', { fetch: mock });
            } catch (e) {
                threw = true;
                expect(String((e as Error).message)).toMatch(/missing versions map/);
            }
            expect(threw).toBe(true);
        });

        await it('404 → PackageNotFoundError', async () => {
            const mock = makeMockFetch(async () => new Response('not found', { status: 404, statusText: 'Not Found' }));
            let caught: Error | null = null;
            try {
                await fetchPackument('definitely-not-real-pkg', { fetch: mock });
            } catch (e) {
                caught = e as Error;
            }
            expect(caught).toBeTruthy();
            expect(caught instanceof PackageNotFoundError).toBe(true);
        });

        await it('includes auth header when npmrc provides a token', async () => {
            let seenAuth: string | null = null;
            const mock = makeMockFetch(async (url, init) => {
                seenAuth = (init?.headers as Record<string, string> | undefined)?.['authorization'] ?? null;
                return new Response(
                    JSON.stringify({
                        name: 'lodash',
                        'dist-tags': {},
                        versions: {},
                    }),
                    { status: 200 },
                );
            });
            await fetchPackument('lodash', {
                fetch: mock,
                npmrc: {
                    registry: DEFAULT_REGISTRY,
                    scopes: {},
                    authTokens: { '//registry.npmjs.org': 'secret-tok' },
                    basicAuth: {},
                },
            });
            expect(seenAuth).toBe('Bearer secret-tok');
        });
    });

    await describe('@gjsify/npm-registry — fetchPackumentConditional (mocked)', async () => {
        const FRESH_BODY = JSON.stringify({
            name: 'lodash',
            'dist-tags': { latest: '4.17.21' },
            versions: {
                '4.17.21': {
                    name: 'lodash',
                    version: '4.17.21',
                    dist: { tarball: 'https://registry.npmjs.org/lodash/-/lodash-4.17.21.tgz' },
                },
            },
        });

        await it('200 → fresh, surfaces the ETag', async () => {
            const mock = makeMockFetch(
                async () => new Response(FRESH_BODY, { status: 200, headers: { etag: '"abc123"' } }),
            );
            const r = await fetchPackumentConditional('lodash', { fetch: mock });
            expect(r.status).toBe('fresh');
            expect(r.etag).toBe('"abc123"');
            expect(r.packument?.name).toBe('lodash');
        });

        await it('sends If-None-Match and treats 304 as not-modified', async () => {
            let seenINM: string | null = null;
            const mock = makeMockFetch(async (_url, init) => {
                seenINM = (init?.headers as Record<string, string> | undefined)?.['if-none-match'] ?? null;
                return new Response(null, { status: 304 });
            });
            const r = await fetchPackumentConditional('lodash', { fetch: mock, ifNoneMatch: '"abc123"' });
            expect(seenINM).toBe('"abc123"');
            expect(r.status).toBe('not-modified');
            expect(r.etag).toBe('"abc123"');
            expect(r.packument).toBeUndefined();
        });

        await it('omits If-None-Match when no etag is supplied', async () => {
            let hadINM = true;
            const mock = makeMockFetch(async (_url, init) => {
                hadINM = 'if-none-match' in ((init?.headers as Record<string, string> | undefined) ?? {});
                return new Response(FRESH_BODY, { status: 200 });
            });
            const r = await fetchPackumentConditional('lodash', { fetch: mock });
            expect(hadINM).toBe(false);
            expect(r.status).toBe('fresh');
        });

        await it('404 → PackageNotFoundError', async () => {
            const mock = makeMockFetch(async () => new Response('not found', { status: 404 }));
            let caught: Error | null = null;
            try {
                await fetchPackumentConditional('nope-pkg', { fetch: mock });
            } catch (e) {
                caught = e as Error;
            }
            expect(caught instanceof PackageNotFoundError).toBe(true);
        });

        await it('requests gzip for packuments (fetch decompresses transparently)', async () => {
            let seenEnc: string | null = null;
            let seenCompress: unknown = 'unset';
            const mock = makeMockFetch(async (_url, init) => {
                seenEnc = (init?.headers as Record<string, string> | undefined)?.['accept-encoding'] ?? null;
                seenCompress = (init as { compress?: unknown } | undefined)?.compress;
                return new Response(FRESH_BODY, { status: 200 });
            });
            await fetchPackumentConditional('lodash', { fetch: mock });
            // gzip lets the registry compress the JSON (~4×); fetch's buffer-first
            // DecompressionStream handles it transparently — no compress:false needed.
            expect(seenEnc).toBe('gzip');
            expect(seenCompress).toBeUndefined(); // compress option no longer set
        });

        await it('parses packument after fetch transparent gzip decompression', async () => {
            // The mock replaces fetch entirely, including its gzip decompression.
            // Real @gjsify/fetch handles Content-Encoding: gzip transparently
            // (buffer-first Blob.stream().pipeThrough(DecompressionStream)); the
            // mock simulates this by returning already-decoded JSON directly.
            // Verifies that decodeJsonBody no longer does any gzip magic itself.
            const mock = makeMockFetch(async () => new Response(FRESH_BODY, { status: 200 }));
            const r = await fetchPackumentConditional('lodash', { fetch: mock });
            expect(r.status).toBe('fresh');
            expect(r.packument?.name).toBe('lodash');
            expect(r.packument?.['dist-tags'].latest).toBe('4.17.21');
        });
    });

    await describe('@gjsify/npm-registry — fetchTarball (mocked)', async () => {
        await it('returns Uint8Array bytes', async () => {
            const bytes = new Uint8Array([0x1f, 0x8b, 0x08, 0x00]); // gzip magic
            const mock = makeMockFetch(async () => new Response(bytes, { status: 200 }));
            const got = await fetchTarball('https://r/x.tgz', { fetch: mock });
            expect(got.length).toBe(4);
            expect(got[0]).toBe(0x1f);
            expect(got[1]).toBe(0x8b);
        });

        await it('requests accept-encoding: identity (never gzip)', async () => {
            // Tarballs are already-gzipped .tgz; transport-gzip would change the
            // raw bytes verifyIntegrity checks the SRI against. This guards that
            // the per-call-site encoding split never flips tarballs to gzip.
            let seenEnc: string | null = null;
            const mock = makeMockFetch(async (_url, init) => {
                seenEnc = (init?.headers as Record<string, string> | undefined)?.['accept-encoding'] ?? null;
                return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
            });
            await fetchTarball('https://r/x.tgz', { fetch: mock });
            expect(seenEnc).toBe('identity');
        });

        await it('verifies integrity when supplied', async () => {
            const data = new TextEncoder().encode('hello world');
            const ok = 'sha256-uU0nuZNNPgilLlLX2n2r+sSE7+N6U4DukIj3rOLvzek=';
            const mock = makeMockFetch(async () => new Response(data, { status: 200 }));
            const got = await fetchTarball('https://r/x.tgz', { fetch: mock, integrity: ok });
            expect(got.length).toBe(11);
        });

        await it('integrity mismatch → IntegrityError', async () => {
            const data = new TextEncoder().encode('hello world');
            const bad = 'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
            const mock = makeMockFetch(async () => new Response(data, { status: 200 }));
            let caught: Error | null = null;
            try {
                await fetchTarball('https://r/x.tgz', { fetch: mock, integrity: bad });
            } catch (e) {
                caught = e as Error;
            }
            expect(caught instanceof IntegrityError).toBe(true);
        });
    });

    await describe('@gjsify/npm-registry — retry-with-backoff', async () => {
        await it("retries on TypeError 'fetch failed' and eventually succeeds", async () => {
            let calls = 0;
            const retries: number[] = [];
            const mock = makeMockFetch(async () => {
                calls++;
                if (calls < 3) {
                    // Mimic Node undici's network-error shape.
                    throw new TypeError('fetch failed');
                }
                return new Response(JSON.stringify({ name: 'lodash', 'dist-tags': {}, versions: {} }), { status: 200 });
            });
            const p = await fetchPackument('lodash', {
                fetch: mock,
                retries: 3,
                retryDelayMs: 1,
                onRetry: ({ attempt }) => retries.push(attempt),
            });
            expect(p.name).toBe('lodash');
            expect(calls).toBe(3);
            expect(retries).toStrictEqual([1, 2]);
        });

        await it('retries on GJS-style FetchError (TLS handshake reset)', async () => {
            let calls = 0;
            const mock = makeMockFetch(async () => {
                calls++;
                if (calls < 2) {
                    const err = new Error('Gio.TlsError: TLS handshake was not finished cleanly');
                    (err as { name: string }).name = 'FetchError';
                    throw err;
                }
                return new Response(new Uint8Array([0x1f, 0x8b]), { status: 200 });
            });
            const got = await fetchTarball('https://r/x.tgz', {
                fetch: mock,
                retries: 3,
                retryDelayMs: 1,
            });
            expect(got.length).toBe(2);
            expect(calls).toBe(2);
        });

        await it('retries on 503 then succeeds', async () => {
            let calls = 0;
            const mock = makeMockFetch(async () => {
                calls++;
                if (calls < 3) {
                    return new Response('temporarily unavailable', {
                        status: 503,
                        statusText: 'Service Unavailable',
                    });
                }
                return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
            });
            const got = await fetchTarball('https://r/x.tgz', {
                fetch: mock,
                retries: 3,
                retryDelayMs: 1,
            });
            expect(got.length).toBe(3);
            expect(calls).toBe(3);
        });

        await it('does NOT retry on 404 — surfaces immediately', async () => {
            let calls = 0;
            const mock = makeMockFetch(async () => {
                calls++;
                return new Response('not found', { status: 404 });
            });
            let caught: Error | null = null;
            try {
                await fetchPackument('nope', { fetch: mock, retries: 3, retryDelayMs: 1 });
            } catch (e) {
                caught = e as Error;
            }
            expect(caught instanceof PackageNotFoundError).toBe(true);
            expect(calls).toBe(1);
        });

        await it('fetchTarball retries a transient 404 (tarball URL came from a valid packument)', async () => {
            // A `.tgz` URL is handed out by a successfully-resolved packument, so a
            // 404 on it is a CDN hiccup under load (observed on heavy parallel
            // @girs installs), not a missing artifact — fetchTarball retries it.
            let calls = 0;
            const mock = makeMockFetch(async () => {
                calls++;
                if (calls < 3) return new Response('not found', { status: 404, statusText: 'Not Found' });
                return new Response(new Uint8Array([0x1f, 0x8b, 0x08]), { status: 200 });
            });
            const got = await fetchTarball('https://r/@girs/gtk-4.0/-/gtk-4.0-4.23.0-4.0.4.tgz', {
                fetch: mock,
                retries: 3,
                retryDelayMs: 1,
            });
            expect(got.length).toBe(3);
            expect(calls).toBe(3);
        });

        await it('fetchTarball gives up on a persistent 404 after exhausting retries', async () => {
            let calls = 0;
            const mock = makeMockFetch(async () => {
                calls++;
                return new Response('not found', { status: 404 });
            });
            let caught: Error | null = null;
            try {
                await fetchTarball('https://r/x.tgz', { fetch: mock, retries: 2, retryDelayMs: 1 });
            } catch (e) {
                caught = e as Error;
            }
            expect(caught instanceof Error).toBe(true);
            expect(calls).toBe(3); // initial + 2 retries
        });

        await it('names the URL and the attempts after exhausting retries', async () => {
            // A bare `TypeError: fetch failed` used to propagate, which says
            // nothing about which request of an install died or how hard it was
            // tried — what made the red macOS run of 2026-09-08 unreadable. The
            // underlying error stays reachable as `cause`.
            let calls = 0;
            const underlying = new TypeError('fetch failed');
            const mock = makeMockFetch(async () => {
                calls++;
                throw underlying;
            });
            let caught: Error | null = null;
            try {
                await fetchPackument('lodash', { fetch: mock, retries: 2, retryDelayMs: 1 });
            } catch (e) {
                caught = e as Error;
            }
            expect(caught instanceof RegistryUnreachableError).toBe(true);
            expect((caught as RegistryUnreachableError).attempts).toBe(3);
            expect((caught as RegistryUnreachableError).url).toMatch(/lodash$/);
            expect(String(caught?.message)).toMatch(/3 attempt\(s\)/);
            expect(String(caught?.message)).toMatch(/fetch failed/);
            expect((caught as { cause?: unknown }).cause).toBe(underlying);
            // 1 initial + 2 retries = 3 total.
            expect(calls).toBe(3);
        });

        await it('respects AbortSignal — aborts during backoff delay', async () => {
            const ctrl = new AbortController();
            let calls = 0;
            const mock = makeMockFetch(async () => {
                calls++;
                throw new TypeError('fetch failed');
            });
            // Abort while the first backoff timer is pending.
            setTimeout(() => ctrl.abort(), 5);
            let caught: Error | null = null;
            try {
                await fetchPackument('lodash', {
                    fetch: mock,
                    retries: 5,
                    retryDelayMs: 50,
                    signal: ctrl.signal,
                });
            } catch (e) {
                caught = e as Error;
            }
            expect(caught).toBeTruthy();
            expect(caught?.name).toBe('AbortError');
            // 1 initial attempt, then the abort fires during backoff.
            expect(calls).toBe(1);
        });

        await it('retries a tarball body that dies mid-stream', async () => {
            // The regression: fetchWithRetry used to return as soon as the
            // HEADERS were in, so `res.arrayBuffer()` ran outside every retry
            // and a connection dropped mid-body ended the install where it stood.
            let calls = 0;
            const mock = makeMockFetch(async () => {
                calls++;
                if (calls < 3) {
                    // undici's shape for a body that stops arriving: the status
                    // line was fine, the stream was not.
                    return new Response(
                        new ReadableStream({
                            start(controller) {
                                controller.error(new TypeError('terminated'));
                            },
                        }),
                        { status: 200 },
                    );
                }
                return new Response(new Uint8Array([0x1f, 0x8b, 0x08]), { status: 200 });
            });
            const got = await fetchTarball('https://r/x.tgz', { fetch: mock, retries: 3, retryDelayMs: 1 });
            expect(got.length).toBe(3);
            expect(calls).toBe(3);
        });

        await it('retries a packument body that dies mid-stream', async () => {
            let calls = 0;
            const mock = makeMockFetch(async () => {
                calls++;
                if (calls < 2) {
                    return new Response(
                        new ReadableStream({
                            start(controller) {
                                controller.enqueue(new TextEncoder().encode('{"name":"lod'));
                                controller.error(new TypeError('terminated'));
                            },
                        }),
                        { status: 200, headers: { 'content-type': 'application/json' } },
                    );
                }
                return new Response(JSON.stringify({ name: 'lodash', 'dist-tags': {}, versions: {} }), {
                    status: 200,
                });
            });
            const p = await fetchPackument('lodash', { fetch: mock, retries: 3, retryDelayMs: 1 });
            expect(p.name).toBe('lodash');
            expect(calls).toBe(2);
        });

        await it('does NOT retry a packument that arrived whole but malformed', async () => {
            // `assertPackument` throws TypeError, which isRetryableError reads
            // as transient, so it has to stay OUTSIDE the retried read or a bad
            // packument costs the whole budget before anyone is told why.
            let calls = 0;
            const mock = makeMockFetch(async () => {
                calls++;
                return new Response(JSON.stringify({ name: 'lodash' }), { status: 200 });
            });
            let threw = false;
            try {
                await fetchPackument('lodash', { fetch: mock, retries: 3, retryDelayMs: 1 });
            } catch (e) {
                threw = true;
                expect(String((e as Error).message)).toMatch(/missing versions map/);
            }
            expect(threw).toBe(true);
            expect(calls).toBe(1);
        });

        await it('defaults to 6 attempts', async () => {
            // The shipped budget, asserted because it is the number that decides
            // whether a real registry blip fails an install. retryDelayMs is
            // overridden so the test does not actually wait the default ~23s.
            let calls = 0;
            const mock = makeMockFetch(async () => {
                calls++;
                throw new TypeError('fetch failed');
            });
            try {
                await fetchPackument('lodash', { fetch: mock, retryDelayMs: 1 });
            } catch {
                /* expected — we are counting attempts, not asserting the throw */
            }
            expect(calls).toBe(6);
        });

        await it('retries: 0 disables retry path', async () => {
            let calls = 0;
            const mock = makeMockFetch(async () => {
                calls++;
                throw new TypeError('fetch failed');
            });
            let threw = false;
            try {
                await fetchPackument('lodash', { fetch: mock, retries: 0 });
            } catch {
                threw = true;
            }
            expect(threw).toBe(true);
            expect(calls).toBe(1);
        });
    });
};
