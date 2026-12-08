// The `.apk` packer (Alpine, postmarketOS).
//
// Hand-written for the reason `deb.ts` is: no `abuild`, no `apk` binary on the packing host, so it
// runs under GJS offline on a Fedora CI image. An apk v2 package is just concatenated gzip
// streams — control (`.PKGINFO` + scripts) then data — and the two quirks that make it NOT a
// plain `cat control.tar.gz data.tar.gz` are both here:
//
//   * the control tar has NO end-of-archive blocks. apk reads the control stream until its
//     tar ends and then starts the next gzip member; a trailer would be read as the end of the
//     whole package (abuild strips it with `abuild-tar --cut` for the same reason).
//   * `.PKGINFO` carries `datahash`, the sha256 of the data stream's gzip BYTES, which is the
//     only thing binding the two streams together.
//
// UNSIGNED: no signature stream is written, so installing needs `apk add --allow-untrusted`.
// Signing needs an RSA key the user owns and is a separate step.

import { createHash } from 'node:crypto';
import { posix } from 'node:path';

import { createTarball, type TarWriteEntry } from '@gjsify/tar';

import { ancestorDirectories } from './deb.js';
import { parseDepend } from './depends.js';
import { concatBytes } from './bytes.js';
import { gzipDeterministic } from './gzip.js';
import { readPayloadFacts, type PayloadEntry } from './payload.js';
import { cacheRefreshCommands } from './scripts.js';
import type { PackSettings } from './types.js';
import { apkRelease, apkVersion } from './version.js';

export interface ApkInputs {
    settings: PackSettings;
    payload: readonly PayloadEntry[];
    prefix: string;
    /** Already-derived dependency list, in `name`/`name >= version` form. */
    depends: readonly string[];
    /**
     * Accepted for the shared pack input, ignored: apk has no soft-dependency field, and a hard
     * `depend` on an optional typelib would let it decide whether the package installs.
     */
    recommends?: readonly string[];
    /** apk architecture (`x86_64`, `aarch64`, `noarch`, …). */
    archLabel: string;
    mtime: number;
}

/** The end-of-archive marker `createTarball` appends: two zero blocks. */
const TAR_TRAILER = 1024;

export async function buildApk(inputs: ApkInputs): Promise<Uint8Array> {
    const { settings, payload, mtime } = inputs;
    const prefix = inputs.prefix.replace(/^\/+|\/+$/g, '');

    const named = payload.map((entry) => ({ ...entry, tarPath: posix.join(prefix, entry.path) }));
    const directories = ancestorDirectories(named.map((entry) => `./${entry.tarPath}`)).filter((d) => d !== './');
    const dataChunks: Uint8Array[] = [
        ...directories.map((name) =>
            createTarball([{ name: name.slice(2), mode: 0o755, mtime, directory: true as const }]).subarray(
                0,
                -TAR_TRAILER,
            ),
        ),
        ...named.flatMap((entry) => [
            checksumHeader(entry.tarPath, entry.data, mtime),
            createTarball([{ name: entry.tarPath, body: entry.data, mode: entry.mode, mtime }]).subarray(
                0,
                -TAR_TRAILER,
            ),
        ]),
        new Uint8Array(TAR_TRAILER),
    ];
    const data = await gzipDeterministic(concatBytes(dataChunks));

    const size = named.reduce((total, entry) => total + entry.data.byteLength, 0);
    const pkginfo = renderPkginfo(inputs, size, createHash('sha256').update(data).digest('hex'));

    const controlEntries: TarWriteEntry[] = [{ name: '.PKGINFO', body: pkginfo, mode: 0o644, mtime }];
    const commands = cacheRefreshCommands(readPayloadFacts(payload), inputs.prefix);
    if (commands.length > 0) {
        // apk runs the same script on install and on upgrade; there is no `$1` convention to guard on.
        const script = ['#!/bin/sh', ...commands, ''].join('\n');
        controlEntries.push(
            { name: '.post-install', body: script, mode: 0o755, mtime },
            { name: '.post-deinstall', body: script, mode: 0o755, mtime },
        );
    }
    const tar = createTarball(controlEntries);
    const control = await gzipDeterministic(tar.subarray(0, tar.byteLength - TAR_TRAILER));

    return concatBytes([control, data]);
}

/**
 * The PAX header apk-tools 2.x requires in front of every regular file: `APK-TOOLS.checksum.SHA1`,
 * the hex SHA-1 of the content. Without it apk refuses to extract ("file format is obsolete (e.g.
 * missing embedded checksum)"). `createTarball` writes no PAX headers, so this one is built by
 * taking a one-entry archive's header block and turning it into an `x` record.
 */
function checksumHeader(name: string, body: Uint8Array, mtime: number): Uint8Array {
    const record = (() => {
        const rest = ` APK-TOOLS.checksum.SHA1=${createHash('sha1').update(body).digest('hex')}\n`;
        // The length counts its own digits, so settle it by iterating.
        let length = rest.length;
        while (String(length).length + rest.length !== length) length = String(length).length + rest.length;
        return `${length}${rest}`;
    })();
    const block = createTarball([{ name: `./PaxHeaders/${posix.basename(name)}`, body: record, mode: 0o644, mtime }]);
    const out = block.slice(0, block.byteLength - TAR_TRAILER);
    out[156] = 0x78; // typeflag 'x'
    out.fill(0x20, 148, 156);
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += out[i] as number;
    out.set(encoderAscii(`${sum.toString(8).padStart(6, '0')}\0 `), 148);
    return out;
}

function encoderAscii(value: string): Uint8Array {
    return Uint8Array.from(value, (c) => c.charCodeAt(0));
}

function singleLine(value: string): string {
    return value.replace(/[\r\n]+/g, ' ').trim();
}

function renderPkginfo(inputs: ApkInputs, size: number, datahash: string): string {
    const { settings } = inputs;
    const fields: Array<[string, string]> = [
        ['pkgname', settings.binaryName],
        ['pkgver', `${apkVersion(settings.version)}-r${apkRelease(settings.release)}`],
        ['pkgdesc', singleLine(settings.summary)],
    ];
    if (settings.homepage) fields.push(['url', settings.homepage]);
    fields.push(
        ['builddate', String(inputs.mtime)],
        ['packager', settings.maintainer],
        ['size', String(size)],
        ['arch', inputs.archLabel],
        ['origin', settings.binaryName],
        ['license', settings.license],
    );
    for (const depend of inputs.depends) fields.push(['depend', formatApkDepend(depend)]);
    fields.push(['datahash', datahash]);
    return `# Generated by gjsify ship\n${fields.map(([key, value]) => `${key} = ${singleLine(value)}`).join('\n')}\n`;
}

/** `gjs >= 1.86` → `gjs>=1.86`: apk has no spaces and no parentheses. */
export function formatApkDepend(depend: string): string {
    const parsed = parseDepend(depend);
    return parsed.relation === undefined ? parsed.name : `${parsed.name}${parsed.relation}${parsed.version}`;
}
