// SPDX-License-Identifier: MIT
// Targets gjsify used to ship native parts for and no longer does.
//
// An optional bridge that is absent is a fallback path (`native-library.ts`), which is
// right for a host nobody ever built for and wrong for one that HAD the bridge: an app
// updated on an Intel Mac would lose raw mode, OCSP or HTTP/2 without a word. ADR 0161
// drops `darwin-x64`, and there the absence is an error that says so.
//
// node-gi does not depend on this package and carries the same text in its
// `native-paths.js`; its `addon-load-failure.test.mjs` compares the two.

import { mapMachine } from './platform-names.js';

/** The last release that carries a retired target's native parts, by target. */
const RETIRED_TARGETS: Readonly<Record<string, { host: string; instead: string; lastVersion: string }>> = {
    'darwin-x64': { host: 'Intel macOS', instead: 'an Apple-silicon Mac', lastVersion: '0.64.75' },
};

/** Why `target` has no native parts, or `null` when it was never retired. */
export function retiredTargetNotice(target: string | undefined): string | null {
    const retired = target !== undefined && Object.hasOwn(RETIRED_TARGETS, target) ? RETIRED_TARGETS[target] : null;
    if (!retired) return null;
    return (
        `${retired.host} (${target}) is no longer a gjsify target, and no native part ships for it (ADR 0161). ` +
        `Use ${retired.instead}, or pin every @gjsify package to ${retired.lastVersion}, the last release with ${target} binaries.`
    );
}

/** A native part was asked for on a target gjsify no longer ships. */
export class RetiredTargetError extends Error {
    constructor(part: string, notice: string, cause?: unknown) {
        super(`${part}: ${notice}`, { cause });
        this.name = 'RetiredTargetError';
    }
}

/** The slots of `imports.gi` the host probe reads. */
interface GLibView {
    file_test(path: string, test: number): boolean;
    FileTest: { EXISTS: number };
    spawn_command_line_sync?(command: string): [boolean, Uint8Array | null, ...unknown[]];
}

let probedMacTarget: string | undefined;

/**
 * This process's `<os>-<arch>` where a target can be retired, i.e. on macOS; `undefined`
 * on every other GJS host, which then pays one `file_test` and no spawn.
 *
 * Not read from `globalThis.process` under GJS: `@gjsify/process` loads a native bridge
 * while it is still installing itself, so that object may be the banner stub.
 */
export function hostRetirableTarget(): string | undefined {
    const host = globalThis as {
        process?: { platform?: string; arch?: string; release?: { name?: unknown } };
        imports?: { gi?: { GLib?: GLibView } };
    };
    // Only a real Node, Bun or Deno sets `release` (`runtimeProcess()` in `@gjsify/process`).
    if (typeof host.process?.release?.name === 'string') return `${host.process.platform}-${host.process.arch}`;
    const GLib = host.imports?.gi?.GLib;
    if (!GLib?.file_test('/System/Library/CoreServices', GLib.FileTest.EXISTS)) return undefined;
    if (probedMacTarget === undefined) {
        const stdout = GLib.spawn_command_line_sync?.('/usr/bin/uname -m')[1];
        probedMacTarget = `darwin-${stdout ? mapMachine(new TextDecoder().decode(stdout)) : 'unknown'}`;
    }
    return probedMacTarget;
}

/**
 * The error for a native `part` that did not load on a retired target, `null` elsewhere.
 * Ask it AFTER the load failed: a bridge someone built for the host themselves works.
 */
export function retiredTargetError(
    part: string,
    cause?: unknown,
    target: string | undefined = hostRetirableTarget(),
): RetiredTargetError | null {
    const notice = retiredTargetNotice(target);
    return notice ? new RetiredTargetError(part, notice, cause) : null;
}
