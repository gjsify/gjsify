#!/usr/bin/env -S gjs -m
/**
 * gjsify universal installer — bootstraps `@gjsify/cli` (or any GJS app on npm)
 * on a system that has only `gjs` and libsoup: no Node, no npm. Decision and
 * history: docs/adr/0002-bootstrap-bundle-minimization.md.
 *
 * Two stages: download a self-contained GJS bundle of `@gjsify/cli`
 * (`cli.gjs.mjs`) from this repo's GitHub releases and verify its SHA-256, then
 * spawn it as `gjs -m <bundle> install -g <target>@<tag>`. Dependency
 * resolution, native prebuilds, lockfiles and the `~/.local/bin` launchers all
 * live in that bundle — this bootstrapper re-implements none of it on purpose.
 *
 * `gjsify generate-installer` re-emits this file for end-user GJS apps with the
 * marked constants substituted.
 *
 * `--help` documents the user-facing flags and env vars. Three more exist only for
 * tests/e2e/install-script/run.mjs: GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL,
 * GJSIFY_INSTALL_BOOTSTRAP_CACHE and GJSIFY_INSTALL_BOOTSTRAP_NPM_FOR.
 */

import GLib from 'gi://GLib?version=2.0';
import Gio from 'gi://Gio?version=2.0';
import system, { exit } from 'system';

/**
 * Soup, loaded late and — on a macOS that cannot find it — through one re-exec.
 *
 * WHY THIS IS NOT A PLAIN IMPORT. GI resolves a typelib's shared library with a
 * bare-leaf `dlopen("libsoup-3.0.0.dylib")`. Homebrew installs that dylib in
 * `/usr/local/lib` (Intel) or `/opt/homebrew/lib` (arm64), and `gjs` carries an
 * rpath only for glib's own directory, so on a stock Homebrew macOS dyld never
 * looks where the library actually is. Measured 2026-08-13 on macOS 15.7.9:
 *
 *     $ curl -fsSL .../install.mjs -o /tmp/g.mjs && gjs -m /tmp/g.mjs
 *     Failed to load shared library 'libsoup-3.0.0.dylib' referenced by the typelib
 *     JS ERROR: Error: Unsupported type void, deriving from fundamental void
 *
 * That is the DOCUMENTED install path for a platform this project advertises,
 * and it fails before the first byte is downloaded — the bootstrap's own fetcher
 * is Soup. `DYLD_FALLBACK_LIBRARY_PATH=/usr/local/lib` fixes it, but nothing can
 * export that on the user's behalf from inside this process: the variable is
 * read by dyld at image load, long before any JS runs. Hence a re-exec.
 *
 * Repaired ONLY when the load actually fails, so a healthy host (arm64 Homebrew,
 * a distro-packaged gjs, anything with a working rpath) re-execs never.
 *
 * Note the probe touches `Session` rather than just importing the namespace:
 * `imports.gi.Soup` SUCCEEDS on a broken host — the library is resolved lazily,
 * when a type is first needed. A namespace-only check reports a healthy
 * environment and is the reason this looked like a network bug for so long.
 */
const DYLD_REEXEC_MARKER = 'GJSIFY_INSTALL_DYLD_REEXEC';

/** dyld's documented default fallback list, plus both Homebrew prefixes. */
function dyldFallbackDirs() {
    const home = GLib.get_home_dir();
    return [`${home}/lib`, '/usr/local/lib', '/opt/homebrew/lib', '/lib', '/usr/lib'].join(':');
}

async function loadSoup() {
    const mod = await import('gi://Soup?version=3.0');
    void mod.default.Session; // forces the dlopen; see above
    return mod.default;
}

let Soup;
try {
    Soup = await loadSoup();
} catch (error) {
    const onMacos = GLib.file_test('/usr/lib/dyld', GLib.FileTest.EXISTS);
    if (!onMacos || GLib.getenv(DYLD_REEXEC_MARKER)) throw error;

    const self = GLib.filename_from_uri(import.meta.url)[0];
    const gjs = GLib.find_program_in_path('gjs');
    if (!gjs) throw error;

    // SIP strips an INHERITED DYLD_* when a protected binary is exec'd, but a
    // value this process sets itself survives into Homebrew's unprotected `gjs`.
    const launcher = new Gio.SubprocessLauncher({ flags: Gio.SubprocessFlags.NONE });
    launcher.setenv('DYLD_FALLBACK_LIBRARY_PATH', dyldFallbackDirs(), true);
    launcher.setenv(DYLD_REEXEC_MARKER, '1', true);
    const child = launcher.spawnv([gjs, '-m', self, ...(system?.programArgs ?? [])]);
    child.wait(null);
    exit(child.get_exit_status() === 0 ? 0 : 1);
}

Gio._promisify(Soup.Session.prototype, 'send_and_read_async');
Gio._promisify(Gio.Subprocess.prototype, 'wait_check_async');

// Substituted by `gjsify generate-installer` for end-user apps.
const DEFAULT_TARGET = '@gjsify/cli';
const DEFAULT_BIN_NAME = 'gjsify';
const DEFAULT_BOOTSTRAP_URL = 'https://github.com/gjsify/gjsify/releases/latest/download/cli.gjs.mjs';
const DEFAULT_BOOTSTRAP_SHA256_URL = `${DEFAULT_BOOTSTRAP_URL}.sha256`;

/**
 * The npm package that carries the same bundle, and where in it. It stands in for
 * the newest gjsify release and its own digest only: npm offers its newest version, so a
 * pinned release, a digest or a mirror somebody chose must never be swapped for it. Not
 * DEFAULT_BOOTSTRAP_URL, which `generate-installer` may have set to such a mirror.
 */
const BOOTSTRAP_NPM_PACKAGE = '@gjsify/cli';
const BOOTSTRAP_NPM_FILE = 'package/dist/cli.gjs.mjs';
const BOOTSTRAP_NPM_FOR =
    GLib.getenv('GJSIFY_INSTALL_BOOTSTRAP_NPM_FOR') ||
    'https://github.com/gjsify/gjsify/releases/latest/download/cli.gjs.mjs';

const USER_AGENT = 'gjsify-installer/1.0';

// Content-addressed cache: `cli-<sha256>.gjs.mjs`. Why the digest and not a
// fixed name keys it: `resolveBootstrap()`.
const CACHE_PREFIX = 'cli-';
const CACHE_SUFFIX = '.gjs.mjs';

/**
 * Under `--fetch-only` stdout carries nothing but the bundle path, so progress
 * goes to stderr. A caller does `BOOTSTRAP=$(gjs -m install.mjs --fetch-only)`,
 * where one stray `info()` line glues a log message to the front of the path and
 * surfaces later as a confusing "file not found".
 */
let logToStderr = false;

function info(msg) {
    if (logToStderr) printerr(`[gjsify] ${msg}`);
    else print(`[gjsify] ${msg}`);
}
function error(msg) {
    printerr(`[gjsify] ERROR: ${msg}`);
}

function parseArgs() {
    const argv = system?.programArgs ?? [];
    let target = DEFAULT_TARGET;
    let tag = 'latest';
    let force = false;
    let help = false;
    let fetchOnly = false;
    let bootstrapUrl = GLib.getenv('GJSIFY_INSTALL_BOOTSTRAP_URL') || DEFAULT_BOOTSTRAP_URL;
    let bootstrapSha256Url = GLib.getenv('GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL');
    if (bootstrapSha256Url === null || bootstrapSha256Url === undefined) {
        bootstrapSha256Url =
            bootstrapUrl === DEFAULT_BOOTSTRAP_URL ? DEFAULT_BOOTSTRAP_SHA256_URL : `${bootstrapUrl}.sha256`;
    }
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--force' || a === '-f') force = true;
        else if (a === '--help' || a === '-h') help = true;
        else if (a === '--target') target = argv[++i];
        else if (a.startsWith('--target=')) target = a.slice('--target='.length);
        else if (a === '--tag') tag = argv[++i];
        else if (a.startsWith('--tag=')) tag = a.slice('--tag='.length);
        else if (a === '--bootstrap-url') bootstrapUrl = argv[++i];
        else if (a.startsWith('--bootstrap-url=')) bootstrapUrl = a.slice('--bootstrap-url='.length);
        else if (a === '--fetch-only') fetchOnly = true;
    }
    return { target, tag, force, help, bootstrapUrl, bootstrapSha256Url, fetchOnly };
}

function printUsage() {
    print(`Usage: gjs -m install.mjs [options]

Installs (or updates) ${DEFAULT_TARGET} into the user-global XDG location,
using a self-contained GJS bundle of @gjsify/cli as a one-shot bootstrap.

Options:
  --target <pkg>     npm package to install   (default: ${DEFAULT_TARGET})
  --tag <tag>        npm dist-tag or version  (default: latest)
  --force, -f        Reinstall even when present.
  --bootstrap-url <url>  Override the cli.gjs.mjs download URL.
  --fetch-only       Download + verify the bootstrap bundle, print its cached
                     path to stdout and exit — no install. Lets a caller (CI)
                     reuse this downloader instead of growing a second one
                     beside it; progress goes to stderr so stdout is the path.
  --help, -h         Show this message.

Env vars:
  GJSIFY_INSTALL_BOOTSTRAP_URL   alternate bootstrap bundle URL (file:// OK)
  GJSIFY_GLOBAL_PREFIX           install prefix (default: ~/.local/share/gjsify/global)
  GJSIFY_GLOBAL_BIN_DIR          bin dir       (default: ~/.local/bin)
  GJSIFY_INSTALL_REGISTRY        npm registry the bootstrap falls back to when
                                 GitHub refuses it

Examples:
  # Install / update the gjsify CLI itself:
  gjs -m install.mjs

  # Install some other GJS-runnable package from npm:
  gjs -m install.mjs --target @ts-for-gir/cli

  # Pin a specific version:
  gjs -m install.mjs --tag 0.4.9
`);
}

function checkGjsVersion() {
    // `system.version` is packed: major*10000 + minor*100 + micro
    const v = system?.version;
    if (typeof v !== 'number') return;
    const major = Math.floor(v / 10000);
    const minor = Math.floor((v - major * 10000) / 100);
    if (major < 1 || (major === 1 && minor < 86)) {
        error(`gjs ${major}.${minor} is too old — gjsify requires gjs 1.86 or newer.`);
        error('Install hints:');
        error('  Fedora 43+:      sudo dnf install gjs');
        error('  Arch:            sudo pacman -S gjs');
        // NOT "Debian 13+". Measured 2026-08-16 against tracker.debian.org: trixie
        // (13, stable) ships 1.82.3, forky (testing) 1.88.1, sid 1.89.2 — 1.84 and
        // 1.86 were skipped entirely. Sending a trixie user to `apt install gjs`
        // hands them the very version this branch just rejected, from the branch
        // that rejected it. Same fact, same wording as `utils/ship/depends.ts`.
        error('  Debian forky/sid: sudo apt install gjs   (trixie ships 1.82.3 — too old)');
        exit(1);
    }
}

/** Total attempts per URL, and the wait before each retry. Override for tests / slow links. */
const FETCH_ATTEMPTS = Number(GLib.getenv('GJSIFY_INSTALL_FETCH_ATTEMPTS') || '5');
const RETRY_BACKOFF_MS = [1000, 2000, 4000, 8000];

/** Half to one and a half times the step: jobs refused together must not come back together. */
function backoffMs(attempt) {
    const step = RETRY_BACKOFF_MS[Math.min(attempt - 1, RETRY_BACKOFF_MS.length - 1)];
    return Math.round(step * (0.5 + Math.random()));
}

function sleepMs(ms) {
    return new Promise((resolve) => {
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            resolve();
            return GLib.SOURCE_REMOVE;
        });
    });
}

/**
 * Hosts that may receive the GitHub token. Release downloads redirect to
 * objects.githubusercontent.com / release-assets.githubusercontent.com, which are
 * deliberately NOT here. The env override exists so the e2e test can aim it at a mock.
 */
const AUTH_HOSTS = (GLib.getenv('GJSIFY_INSTALL_AUTH_HOSTS') || 'github.com,api.github.com').split(',');
const MAX_REDIRECTS = 5;

/**
 * The `Authorization` value for `url`, or null. An authenticated request escapes the
 * unauthenticated rate/timeout tier GitHub sheds first during an incident, but the token
 * must reach github.com and api.github.com ONLY, over https.
 */
function authorizationFor(url, token = GLib.getenv('GITHUB_TOKEN') || GLib.getenv('GH_TOKEN')) {
    if (!token) return null;
    const uri = GLib.Uri.parse(url, GLib.UriFlags.NONE);
    const secure = uri.get_scheme() === 'https' || GLib.getenv('GJSIFY_INSTALL_AUTH_HOSTS');
    if (!secure || !AUTH_HOSTS.includes(uri.get_host())) return null;
    return `Bearer ${token}`;
}

/**
 * `url` with a query of its own when it asks GitHub for a release file.
 *
 * github.com answers the same request with the SAME signed CDN address for about a minute, so a
 * plain retry asks the address that just refused. A query it does not know changes nothing
 * but gets another signature. Only for the host itself: a signed address must stay as it is.
 */
function withFreshSignature(url, nonce) {
    const uri = GLib.Uri.parse(url, GLib.UriFlags.NONE);
    if (!AUTH_HOSTS.includes(uri.get_host()) || !uri.get_path().includes('/releases/')) return url;
    return `${url}${uri.get_query() ? '&' : '?'}retry=${nonce}`;
}

/** A URL without its query: a signed address is long, and its signature is nobody's business. */
function withoutQuery(url) {
    return url.split('?')[0];
}

/** Who refused and why, as far as the answer says: the next incident should not need guessing. */
function describeRefusal(message, bytes) {
    const headers = message.get_response_headers();
    const named = ['server', 'x-served-by', 'x-cache', 'x-ms-error-code', 'x-github-request-id']
        .map((name) => [name, headers.get_one(name)])
        .filter(([, value]) => value)
        .map(([name, value]) => `${name}: ${value}`);
    const body = new TextDecoder()
        .decode(bytes.get_data() ?? new Uint8Array())
        .replace(/[^\x20-\x7e]+/g, ' ')
        .trim()
        .slice(0, 200);
    return [...named, ...(body ? [`body: ${body}`] : [])].join('; ');
}

async function fetchOnce(session, startUrl, { attempt = 1 } = {}) {
    const nonce = `${attempt}-${GLib.random_int()}`;
    // Redirects are followed by hand: libsoup would replay our headers on every hop, and a
    // redirect to another host must not carry the token. The header is recomputed per hop.
    let url = startUrl;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        // Per hop: `latest/download` redirects to the tag and drops the query.
        const message = Soup.Message.new('GET', attempt > 1 ? withFreshSignature(url, nonce) : url);
        message.set_flags(Soup.MessageFlags.NO_REDIRECT);
        message.request_headers.append('User-Agent', USER_AGENT);
        const auth = authorizationFor(url);
        if (auth) message.request_headers.append('Authorization', auth);
        // The failure this retries against announces its own protocol — libsoup reports it
        // verbatim as `HTTP/2 Error: NO_ERROR`, a stream closed mid-response. Retrying over
        // HTTP/1.1 sidesteps the multiplexing that produces it, so the first attempt keeps the
        // faster protocol and every retry drops to the one that cannot fail that way. Guarded:
        // `set_force_http1` is libsoup 3.4+, and this script must still run on older hosts.
        if (attempt > 1 && typeof message.set_force_http1 === 'function') message.set_force_http1(true);
        const bytes = await session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, null);
        const status = message.get_status();
        if ([301, 302, 303, 307, 308].includes(status)) {
            const location = message.get_response_headers().get_one('Location');
            if (!location)
                throw Object.assign(new Error(`HTTP ${status} without Location from ${url}`), { httpStatus: status });
            url = GLib.Uri.parse(url, GLib.UriFlags.NONE).parse_relative(location, GLib.UriFlags.NONE).to_string();
            continue;
        }
        if (status !== Soup.Status.OK) {
            const details = describeRefusal(message, bytes);
            const err = new Error(`HTTP ${status} from ${withoutQuery(url)}${details ? ` (${details})` : ''}`);
            err.httpStatus = status;
            // Who said no: a refusal from a redirect TARGET is the CDN's signed URL
            // misbehaving; from the first hop it is the host we asked answering.
            err.fromRedirect = hop > 0;
            throw err;
        }
        return bytes.get_data();
    }
    throw new Error(`Too many redirects from ${startUrl}`);
}

/**
 * A dropped connection is a HICCUP; an HTTP answer is an ANSWER.
 *
 * THE INCIDENT. `https://github.com/gjsify/gjsify/releases/latest/download/…` dropped
 * HTTP/2 connections for a stretch on 2026-08-12 and took four CI jobs across two PRs
 * with it, each dying in `gjsify-setup` before a line of the change under test ran.
 * Measured from a workstation during the same window: one in three `curl` attempts
 * returned `Connection died, tried 5 times before giving up`. A single-shot fetch turns
 * that into "Refusing to install an UNVERIFIED bootstrap bundle", which reads like the
 * digest is missing or hostile — the one message that must never be a false alarm, since
 * the correct response to it is to disable verification.
 *
 * So retries are scoped to what CANNOT be an answer: a transport failure (no status at
 * all), plus 429 and 5xx. A 404 is the registry saying the asset does not exist and a 403
 * is it saying no; retrying either would only delay the same result while making a real
 * outage look like a hang.
 *
 * SECOND INCIDENT (2026-11-14, PR #2639): three CI attempts in a row died on `HTTP 403 from
 * https://release-assets.githubusercontent.com/…`, for the `.sha256` and the bundle alike.
 * github.com answers 302 to a short-lived SIGNED CDN URL and that CDN transiently answers
 * 403. So a 403 from a REDIRECT TARGET (hop > 0) is a hiccup too and is retried. A 403 from the FIRST
 * hop (the host we asked, github.com itself) stays an answer, exactly like a 404.
 *
 * THIRD INCIDENT (2026-12-25/26): five attempts, five times 403, in three jobs of three runs,
 * while other jobs in the same region fetched the same file. All five carried the SAME
 * signature: restarting at the original URL does NOT mint a fresh signed URL, github.com
 * hands out one for about a minute. Hence {@link withFreshSignature}, and npm as a second source
 * ({@link bootstrapFromNpm}) for the case that a fresh signature does not help either.
 *
 * FIVE attempts, not three, and the numbers come from a run rather than a preference:
 * with three the CI log showed `retry 2/3` and `retry 3/3` and still failed, because each
 * attempt takes ~20 s to give up — so the 500ms/1500ms backoff was noise beside it and the
 * whole sequence covered barely 40 s of a longer wobble. 1/2/4/8 s over five attempts
 * covers about two minutes of slow failures (a refusal comes at once: about 15 s). Beyond that it is an outage, not a hiccup, and waiting longer
 * only turns a clear failure into a hang.
 */
async function fetchBytes(session, url) {
    if (url.startsWith('file://')) {
        const path = url.slice('file://'.length);
        const file = Gio.File.new_for_path(path);
        const [, bytes] = file.load_contents(null);
        return bytes;
    }
    const attempts = Number.isFinite(FETCH_ATTEMPTS) && FETCH_ATTEMPTS >= 1 ? FETCH_ATTEMPTS : 1;
    let lastErr = null;
    for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
            return await fetchOnce(session, url, { attempt });
        } catch (err) {
            lastErr = err;
            const status = err.httpStatus;
            const retriable =
                status === undefined ||
                status === 429 ||
                status >= 500 ||
                (status === 403 && err.fromRedirect === true);
            if (!retriable || attempt === attempts) break;
            const wait = backoffMs(attempt);
            info(`Fetch of ${url} failed (${err.message}) — retry ${attempt + 1}/${attempts} in ${wait}ms`);
            await sleepMs(wait);
        }
    }
    throw lastErr;
}

function sha256Hex(bytes) {
    const checksum = GLib.Checksum.new(GLib.ChecksumType.SHA256);
    checksum.update(bytes);
    return checksum.get_string();
}

/** The file `name` out of a gzipped tarball, or null. */
function fileFromTarball(tarball, name) {
    const out = Gio.MemoryOutputStream.new_resizable();
    out.splice(
        Gio.ConverterInputStream.new(
            Gio.MemoryInputStream.new_from_bytes(GLib.Bytes.new(tarball)),
            Gio.ZlibDecompressor.new(Gio.ZlibCompressorFormat.GZIP),
        ),
        Gio.OutputStreamSpliceFlags.CLOSE_SOURCE | Gio.OutputStreamSpliceFlags.CLOSE_TARGET,
        null,
    );
    const tar = out.steal_as_bytes().get_data();
    const text = (start, length) =>
        new TextDecoder()
            .decode(tar.subarray(start, start + length))
            .split('\0')[0]
            .trim();
    for (let at = 0; at + 512 <= tar.length && tar[at] !== 0;) {
        const size = Number.parseInt(text(at + 124, 12), 8);
        if (!Number.isFinite(size)) return null;
        if (text(at, 100) === name) return tar.slice(at + 512, at + 512 + size);
        at += 512 + Math.ceil(size / 512) * 512;
    }
    return null;
}

/** The sha512 of an npm `integrity` string as hex, or null when it names none. */
function sha512OfIntegrity(integrity) {
    const entry = String(integrity ?? '')
        .split(/\s+/)
        .find((part) => /^sha512-[A-Za-z0-9+/]{86}==$/.test(part));
    if (!entry) return null;
    return Array.from(GLib.base64_decode(entry.slice('sha512-'.length)), (b) => b.toString(16).padStart(2, '0')).join(
        '',
    );
}

/**
 * The bundle out of the npm package, when GitHub's release files cannot be had.
 *
 * As strict as the first source, and independent of it: the tarball must match the SHA-512
 * the REGISTRY publishes for it, never a sum of the source that just failed. It asks for no
 * new trust either: the install this bundle then runs takes its packages from the same
 * registry by the same rule. Throws when anything is missing or does not match.
 */
async function bootstrapFromNpm(session, packageName) {
    const registry = (GLib.getenv('GJSIFY_INSTALL_REGISTRY') || 'https://registry.npmjs.org').replace(/\/+$/, '');
    info(`Taking the bootstrap from the npm package ${packageName} instead (${registry}) ...`);
    const manifestBytes = await fetchBytes(session, `${registry}/${packageName.replace('/', '%2F')}/latest`);
    const { version, dist } = JSON.parse(new TextDecoder().decode(manifestBytes));
    const expected = sha512OfIntegrity(dist?.integrity);
    if (!expected) throw new Error(`the registry names no sha512 integrity for ${packageName}@${version}`);
    const tarball = await fetchBytes(session, dist.tarball);
    const checksum = GLib.Checksum.new(GLib.ChecksumType.SHA512);
    checksum.update(tarball);
    if (checksum.get_string() !== expected) {
        throw new Error(`${dist.tarball} does not match the integrity the registry publishes`);
    }
    const bundle = fileFromTarball(tarball, BOOTSTRAP_NPM_FILE);
    if (!bundle) throw new Error(`${packageName}@${version} carries no ${BOOTSTRAP_NPM_FILE}`);
    info(`Integrity of ${packageName}@${version} verified.`);
    return bundle;
}

function cacheDir() {
    const override = GLib.getenv('GJSIFY_INSTALL_BOOTSTRAP_CACHE');
    if (override) return override;
    const xdg = GLib.getenv('XDG_CACHE_HOME') || GLib.build_filenamev([GLib.get_home_dir(), '.cache']);
    return GLib.build_filenamev([xdg, 'gjsify', 'bootstrap']);
}

function ensureDir(dir) {
    Gio.File.new_for_path(dir).make_directory_with_parents(null);
}

function writeBytes(path, bytes) {
    Gio.File.new_for_path(path).replace_contents(bytes, null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, null);
}

function readBytesOrNull(path) {
    try {
        const [, bytes] = Gio.File.new_for_path(path).load_contents(null);
        return bytes;
    } catch {
        // An absent or unreadable entry (truncated by a killed earlier run) is a
        // MISS, not an error. `load_contents` is `throws="1"`, so this catch has
        // a genuine throw path.
        return null;
    }
}

/**
 * Drop every other cached bootstrap. Each entry is a ~6.6 MB bundle and the
 * digest changes every release, so without pruning, content-addressing would
 * trade "the cache can never be warm" for "the cache grows forever".
 */
function pruneCache(dir, keepBasename) {
    const children = Gio.File.new_for_path(dir).enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
    for (;;) {
        const info_ = children.next_file(null);
        if (info_ === null) break;
        const name = info_.get_name();
        if (name === keepBasename || !name.startsWith(CACHE_PREFIX) || !name.endsWith(CACHE_SUFFIX)) continue;
        Gio.File.new_for_path(GLib.build_filenamev([dir, name])).delete(null);
    }
}

/**
 * The newest cached bootstrap whose CONTENTS hash to the digest in its own name, or
 * null. Re-hashing is the whole point: the filename is a claim, and a truncated entry
 * keeps its name — the same reason the warm-cache path below re-hashes rather than
 * trusting it.
 */
function newestCachedBootstrap(dir) {
    let best = null;
    let children;
    try {
        children = Gio.File.new_for_path(dir).enumerate_children(
            'standard::name,time::modified',
            Gio.FileQueryInfoFlags.NONE,
            null,
        );
    } catch {
        // No cache directory yet — `enumerate_children` is `throws="1"`.
        return null;
    }
    for (;;) {
        const entry = children.next_file(null);
        if (entry === null) break;
        const name = entry.get_name();
        if (!name.startsWith(CACHE_PREFIX) || !name.endsWith(CACHE_SUFFIX)) continue;
        const claimed = name.slice(CACHE_PREFIX.length, name.length - CACHE_SUFFIX.length).toLowerCase();
        if (!/^[0-9a-f]{64}$/.test(claimed)) continue;
        const path = GLib.build_filenamev([dir, name]);
        const bytes = readBytesOrNull(path);
        if (!bytes || sha256Hex(bytes).toLowerCase() !== claimed) continue;
        const mtime = entry.get_modification_date_time()?.to_unix() ?? 0;
        if (!best || mtime > best.mtime) best = { path, basename: name, mtime };
    }
    return best;
}

/**
 * Resolve a VERIFIED bootstrap bundle and return its path.
 *
 * Fetching the digest BEFORE the bundle, and keying the cache by it, is the
 * mechanism rather than an optimisation; the reverse order cost two defects.
 * Verifying after downloading made verification skippable by anyone who could
 * break ONE request — a failed `.sha256` fetch logged "skipping verification"
 * and carried on, so a proxy, a 404 or a captive portal silently downgraded the
 * install. And a fixed `cli.gjs.mjs` name that was never read back meant every
 * run re-downloaded ~6.6 MB; a content-addressed name short-circuits that.
 *
 * Skipping verification remains possible only as an EXPLICIT act
 * (`GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL=''`), and it says so on stderr.
 */
async function resolveBootstrap(session, bootstrapUrl, sha256Url) {
    const npmPackage =
        bootstrapUrl === BOOTSTRAP_NPM_FOR && sha256Url === `${BOOTSTRAP_NPM_FOR}.sha256`
            ? BOOTSTRAP_NPM_PACKAGE
            : null;
    let expected = null;
    if (sha256Url) {
        info(`Fetching published SHA-256 from ${sha256Url} ...`);
        let sumBytes;
        try {
            sumBytes = await fetchBytes(session, sha256Url);
        } catch (err) {
            error(`Could not fetch ${sha256Url}: ${err.message}`);
            if (npmPackage) {
                try {
                    const bundle = await bootstrapFromNpm(session, npmPackage);
                    return cacheBootstrap(bundle, sha256Hex(bundle).toLowerCase());
                } catch (npmErr) {
                    error(`npm could not stand in: ${npmErr.message}`);
                }
            }
            // Before refusing: a bundle already in the cache carries its own digest in
            // its NAME, and re-hashing the bytes proves the name. Those bytes were
            // verified on an earlier run, against a digest or an integrity that WAS
            // fetched, so reusing them installs nothing unverified. That is a different
            // thing from the defect this function's header records, where a failed digest
            // fetch waved a FRESH download through with no digest at all.
            //
            // What it does concede is FRESHNESS: someone who can block the network can
            // hold you on the release you already have. So it is loud, it names the
            // digest, and it only ever runs after the retries above are exhausted — which
            // on 2026-08-12 was a GitHub release CDN dropping every connection from the
            // CI runners for over an hour, with a warm cache sitting right there, unusable
            // because the digest fetch comes first.
            const cached = newestCachedBootstrap(cacheDir());
            if (cached) {
                info(`Falling back to the cached bootstrap verified earlier: ${cached.basename}`);
                info('It may be OLDER than `latest` — re-run once the network recovers.');
                return cached.path;
            }
            error('Refusing to install an UNVERIFIED bootstrap bundle.');
            error("To bootstrap without verification, set GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL='' explicitly.");
            exit(1);
        }
        expected = (new TextDecoder().decode(sumBytes).trim().split(/\s+/)[0] ?? '').toLowerCase();
        if (!/^[0-9a-f]{64}$/.test(expected)) {
            error(`${sha256Url} did not contain a SHA-256 digest (read ${JSON.stringify(expected.slice(0, 80))}).`);
            exit(1);
        }
    } else {
        error("SHA-256 verification is DISABLED (GJSIFY_INSTALL_BOOTSTRAP_SHA256_URL='') — the bundle is unverified.");
    }

    if (expected) {
        const bundlePath = cachedBootstrapPath(expected);
        // Re-hash rather than trusting the filename: the name is only a CLAIM
        // about the contents, and a truncated entry keeps its name.
        const cached = readBytesOrNull(bundlePath);
        if (cached && sha256Hex(cached).toLowerCase() === expected) {
            info(`Reusing verified bootstrap ${bundlePath} (${cached.length} bytes)`);
            return bundlePath;
        }
    }

    info(`Downloading bootstrap from ${bootstrapUrl} ...`);
    let bundleBytes;
    try {
        bundleBytes = await fetchBytes(session, bootstrapUrl);
    } catch (err) {
        if (!npmPackage) throw err;
        error(`Could not fetch ${bootstrapUrl}: ${err.message}`);
        bundleBytes = await bootstrapFromNpm(session, npmPackage);
    }
    if (expected) {
        // Also for the bundle from npm: where GitHub's digest arrived, both must agree.
        const actual = sha256Hex(bundleBytes).toLowerCase();
        if (actual !== expected) {
            error(`SHA-256 mismatch: expected ${expected}, got ${actual}`);
            exit(1);
        }
        info('SHA-256 verified.');
    }
    return cacheBootstrap(bundleBytes, expected);
}

/** Where the bundle with this digest lives; `null` is the one nobody verified. */
function cachedBootstrapPath(digest) {
    return GLib.build_filenamev([cacheDir(), `${CACHE_PREFIX}${digest ?? 'unverified'}${CACHE_SUFFIX}`]);
}

/** Keep `bytes` under their digest, drop every older entry, and return the path. */
function cacheBootstrap(bytes, digest) {
    const bundlePath = cachedBootstrapPath(digest);
    try {
        ensureDir(cacheDir());
    } catch {
        /* exists */
    }
    writeBytes(bundlePath, bytes);
    info(`Bootstrap cached at ${bundlePath} (${bytes.length} bytes)`);
    try {
        pruneCache(cacheDir(), GLib.path_get_basename(bundlePath));
    } catch (err) {
        // Housekeeping only: a read-only or concurrently-modified cache dir
        // must never fail an install.
        info(`Could not prune the bootstrap cache: ${err.message}`);
    }
    return bundlePath;
}

function buildSpec(target, tag) {
    if (!tag || tag === 'latest') return target;
    return `${target}@${tag}`;
}

async function runInstall(bundlePath, spec) {
    // `gjsify install -g <spec>` rewrites the tree unconditionally, so there is
    // no force flag to forward and `--force` needs nothing here.
    info(`Running: gjs -m <bootstrap> install -g ${spec}`);
    const argv = ['gjs', '-m', bundlePath, 'install', '-g', spec];
    // No `envp`: the launcher inherits ours, so override env vars set by tests
    // and power-users reach the spawned CLI.
    const launcher = new Gio.SubprocessLauncher({
        flags: Gio.SubprocessFlags.NONE,
    });
    const proc = launcher.spawnv(argv);
    await proc.wait_check_async(null);
}

async function main() {
    const opts = parseArgs();
    if (opts.help) {
        printUsage();
        exit(0);
    }
    // Set BEFORE the first `info()` — resolveBootstrap logs while downloading,
    // and those lines would otherwise land on stdout ahead of the path.
    logToStderr = opts.fetchOnly;
    checkGjsVersion();

    const session = new Soup.Session();
    let bundlePath;
    try {
        bundlePath = await resolveBootstrap(session, opts.bootstrapUrl, opts.bootstrapSha256Url);
    } catch (err) {
        error(`Bootstrap download failed: ${err.message}`);
        exit(1);
    }

    if (opts.fetchOnly) {
        print(bundlePath);
        exit(0);
    }

    const spec = buildSpec(opts.target, opts.tag);
    try {
        await runInstall(bundlePath, spec);
    } catch (err) {
        error(`Install failed: ${err.message}`);
        exit(1);
    }

    info('');
    info(`Installed ${spec}`);
    info(`Run: ${DEFAULT_BIN_NAME} --help`);
}

await main();
