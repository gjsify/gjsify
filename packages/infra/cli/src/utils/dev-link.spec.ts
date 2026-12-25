// SPDX-License-Identifier: MIT
// Unit tests for the `gjsify link` development override.
//
// The rules worth holding here are the ones whose failure is SILENT. A link that
// quietly falls back to the registry, an `--immutable` build that quietly accepts
// a developer's checkout, an `unlink` that quietly deletes a real package
// directory — each produces a tree that looks right and is not. So every refusal
// is asserted on its MESSAGE carrying the measured path, because a refusal
// without the path is only half an answer.
//
// The intersection rule gets its own arm: linking is the checkout's workspace set
// ∩ what the consumer depends on, and "∩" is the whole reason a 200-member
// monorepo does not dump 200 directories into a consumer that uses two.
//
// Three rows are named REGRESSION and run through a real entry point, because the
// defects they hold down all lived in a SEQUENCE rather than in a function: a
// second `link` with a narrower selection, and an `applyDevLinks` whose idempotent
// skip hid an unbuilt target. A unit of either piece passed while the sequence was
// broken, which is how both shipped.

import { describe, it, expect } from '@gjsify/unit';
import { execFileSync } from 'node:child_process';
import {
    existsSync,
    lstatSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    applyDevLinks,
    assertNoDevLinkUnderImmutable,
    consumerKnownNames,
    DEV_LINK_FILE,
    ensureLocallyIgnored,
    planDevLinks,
    prepareDevLinks,
    readDevLinkOverride,
    removeDevLinks,
    removeLocalIgnore,
    retireDevLinks,
    resolveCheckoutWorkspaces,
    scanDevLinks,
    tscArgsUnderLink,
    writeDevLinkOverride,
} from './dev-link.js';
import { linkCommand, unlinkCommand } from '../commands/link.js';
import { nodeBinary } from './run-node.js';

/** `realpathSync` because macOS `tmpdir()` is `/var/…` → `/private/var/…`. */
function scratch(): string {
    return realpathSync(mkdtempSync(join(tmpdir(), 'gjsify-dev-link-')));
}

function writeJson(path: string, value: unknown): void {
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, JSON.stringify(value, null, 2));
}

/** A minimal gjsify-shaped checkout with two workspace packages. */
function makeCheckout(root: string): string {
    writeJson(join(root, 'package.json'), { name: 'gjsify-fixture', version: '0.0.0', workspaces: ['packages/*'] });
    for (const name of ['utils', 'gtk-host']) {
        writeJson(join(root, 'packages', name, 'package.json'), { name: `@gjsify/${name}`, version: '0.51.1' });
    }
    return root;
}

const workspacesOf = (checkout: string) => resolveCheckoutWorkspaces(checkout, join(checkout, 'irrelevant.json'));

/**
 * Run `gjsify link` the way a terminal does — real handler, real cwd — with the
 * output swallowed.
 *
 * Through the COMMAND on purpose. The two rules below are about what a SECOND
 * `link` does to what the first one left, and no unit of `dev-link.ts` owns that
 * sequence; testing the pieces would have passed while the sequence stayed broken,
 * which is exactly how it shipped.
 */
function runLink(consumerRoot: string, args: { checkout: string; packages?: string[] }): void {
    const previousCwd = process.cwd();
    const quiet = (): void => {};
    const saved = { log: console.log, warn: console.warn, error: console.error };
    try {
        process.chdir(consumerRoot);
        console.log = quiet;
        console.warn = quiet;
        console.error = quiet;
        linkCommand.handler({ ...args, 'dry-run': false } as never);
    } finally {
        console.log = saved.log;
        console.warn = saved.warn;
        console.error = saved.error;
        process.chdir(previousCwd);
    }
}

/** `gjsify unlink --no-install` through the real handler, output muted. */
async function runUnlink(cwd: string): Promise<void> {
    const previousCwd = process.cwd();
    const saved = { log: console.log, warn: console.warn, error: console.error };
    try {
        process.chdir(cwd);
        console.log = console.warn = console.error = (): void => {};
        await unlinkCommand.handler({ install: false, 'dry-run': false } as never);
    } finally {
        Object.assign(console, saved);
        process.chdir(previousCwd);
    }
}

/** A consumer that declares `names` as dependencies and has a `node_modules`. */
function makeConsumer(root: string, names: readonly string[]): string {
    writeJson(join(root, 'package.json'), {
        name: 'consumer',
        version: '1.0.0',
        dependencies: Object.fromEntries(names.map((n) => [n, '^1.0.0'])),
    });
    mkdirSync(join(root, 'node_modules'), { recursive: true });
    return root;
}

export default async () => {
    await describe('planDevLinks', async () => {
        await it('links only the checkout packages the consumer actually depends on', async () => {
            const root = scratch();
            const checkout = makeCheckout(join(root, 'checkout'));
            const links = planDevLinks({
                consumerRoot: join(root, 'consumer'),
                workspaces: workspacesOf(checkout),
                patterns: [],
                knownNames: new Set(['@gjsify/utils', 'some-other-package']),
            });
            expect(links.length).toBe(1);
            expect(links[0]?.name).toBe('@gjsify/utils');
            expect(links[0]?.target).toBe(join(checkout, 'packages', 'utils'));
            expect(links[0]?.linkPath).toBe(join(root, 'consumer', 'node_modules', '@gjsify/utils'));
            rmSync(root, { recursive: true, force: true });
        });

        await it('narrows further by --packages glob', async () => {
            const root = scratch();
            const checkout = makeCheckout(join(root, 'checkout'));
            const links = planDevLinks({
                consumerRoot: join(root, 'consumer'),
                workspaces: workspacesOf(checkout),
                patterns: ['@gjsify/gtk-*'],
                knownNames: new Set(['@gjsify/utils', '@gjsify/gtk-host']),
            });
            expect(links.map((l) => l.name).join(',')).toBe('@gjsify/gtk-host');
            rmSync(root, { recursive: true, force: true });
        });
    });

    await describe('the override file', async () => {
        await it('round-trips, and resolves a hand-written relative checkout against the consumer', async () => {
            const root = scratch();
            const consumer = join(root, 'consumer');
            mkdirSync(consumer, { recursive: true });
            writeDevLinkOverride(consumer, { version: 1, checkout: join(root, 'checkout'), packages: [] });
            expect(readDevLinkOverride(consumer)?.checkout).toBe(join(root, 'checkout'));

            writeFileSync(join(consumer, DEV_LINK_FILE), JSON.stringify({ version: 1, checkout: '../checkout' }));
            const relative = readDevLinkOverride(consumer);
            expect(relative?.checkout).toBe(join(root, 'checkout'));
            // An absent selector means EVERY package, spelled as the empty list:
            // `['*']` would select none, since the glob dialect's `*` does not
            // cross the `/` in a scoped name.
            expect(relative?.packages.length).toBe(0);
            rmSync(root, { recursive: true, force: true });
        });

        await it('refuses a malformed or future-versioned file instead of answering null', async () => {
            // `null` here would mean "no link", i.e. a silent fall back to the
            // registry while the developer believes their checkout is in play.
            const root = scratch();
            writeFileSync(join(root, DEV_LINK_FILE), '{ not json');
            expect(() => readDevLinkOverride(root)).toThrow();
            writeFileSync(join(root, DEV_LINK_FILE), JSON.stringify({ version: 2, checkout: '/somewhere' }));
            expect(() => readDevLinkOverride(root)).toThrow();
            writeFileSync(join(root, DEV_LINK_FILE), JSON.stringify({ version: 1 }));
            expect(() => readDevLinkOverride(root)).toThrow();
            rmSync(root, { recursive: true, force: true });
        });
    });

    await describe('resolveCheckoutWorkspaces', async () => {
        await it('names the measured path when the checkout is gone', async () => {
            const root = scratch();
            const missing = join(root, 'not-here');
            let message = '';
            try {
                resolveCheckoutWorkspaces(missing, join(root, DEV_LINK_FILE));
            } catch (err) {
                message = String(err);
            }
            expect(message).toContain(missing);
            expect(message).toContain(DEV_LINK_FILE);
            rmSync(root, { recursive: true, force: true });
        });

        await it('names the path when the directory is not a gjsify workspace', async () => {
            const root = scratch();
            writeJson(join(root, 'plain', 'package.json'), { name: 'plain', version: '1.0.0' });
            let message = '';
            try {
                resolveCheckoutWorkspaces(join(root, 'plain'), join(root, DEV_LINK_FILE));
            } catch (err) {
                message = String(err);
            }
            expect(message).toContain(join(root, 'plain'));
            expect(message).toContain('workspaces');
            rmSync(root, { recursive: true, force: true });
        });
    });

    await describe('applyDevLinks / removeDevLinks', async () => {
        await it('replaces an installed registry copy with a link, and is idempotent', async () => {
            const root = scratch();
            const checkout = makeCheckout(join(root, 'checkout'));
            const consumer = join(root, 'consumer');
            // The registry copy, as an install would have left it.
            writeJson(join(consumer, 'node_modules', '@gjsify/utils', 'package.json'), {
                name: '@gjsify/utils',
                version: '0.51.1',
            });
            const links = planDevLinks({
                consumerRoot: consumer,
                workspaces: workspacesOf(checkout),
                patterns: [],
                knownNames: new Set(['@gjsify/utils']),
            });
            expect(applyDevLinks(links).length).toBe(1);
            const linkPath = join(consumer, 'node_modules', '@gjsify/utils');
            expect(lstatSync(linkPath).isSymbolicLink()).toBe(true);
            expect(realpathSync(linkPath)).toBe(join(checkout, 'packages', 'utils'));
            // A second call writes nothing: an unlink/relink would race anything
            // reading through the link.
            expect(applyDevLinks(links).length).toBe(0);
            rmSync(root, { recursive: true, force: true });
        });

        await it('refuses to delete a REAL directory sitting where a link belongs', async () => {
            // The asymmetry install-extraneous.ts reasons from: a wrong deletion
            // loses work a wrong refusal only reports.
            const root = scratch();
            const checkout = makeCheckout(join(root, 'checkout'));
            const consumer = join(root, 'consumer');
            const pkgDir = join(consumer, 'node_modules', '@gjsify/utils');
            writeJson(join(pkgDir, 'package.json'), { name: '@gjsify/utils', version: '0.51.1' });
            const links = planDevLinks({
                consumerRoot: consumer,
                workspaces: workspacesOf(checkout),
                patterns: [],
                knownNames: new Set(['@gjsify/utils']),
            });
            expect(removeDevLinks(links).length).toBe(0);
            expect(existsSync(join(pkgDir, 'package.json'))).toBe(true);
            rmSync(root, { recursive: true, force: true });
        });
    });

    await describe('prepareDevLinks', async () => {
        await it("reads the override and plans from the consumer's declared deps", async () => {
            const root = scratch();
            const checkout = makeCheckout(join(root, 'checkout'));
            const consumer = join(root, 'consumer');
            writeJson(join(consumer, 'package.json'), {
                name: 'consumer',
                version: '1.0.0',
                dependencies: { '@gjsify/utils': '^0.51.1' },
            });
            writeDevLinkOverride(consumer, { version: 1, checkout, packages: [] });
            const active = prepareDevLinks(consumer);
            expect(active?.links.length).toBe(1);
            expect(active?.names.has('@gjsify/utils')).toBe(true);
            // gtk-host is in the checkout and NOT a dependency here.
            expect(active?.names.has('@gjsify/gtk-host')).toBe(false);
            expect(consumerKnownNames(consumer).has('@gjsify/utils')).toBe(true);
            rmSync(root, { recursive: true, force: true });
        });

        await it('is null when no override exists', async () => {
            const root = scratch();
            expect(prepareDevLinks(root)).toBe(null);
            rmSync(root, { recursive: true, force: true });
        });
    });

    await describe('assertNoDevLinkUnderImmutable', async () => {
        await it('refuses an active override and names the file and the checkout', async () => {
            const root = scratch();
            writeJson(join(root, 'package.json'), { name: 'consumer', version: '1.0.0' });
            writeDevLinkOverride(root, { version: 1, checkout: join(root, 'checkout'), packages: [] });
            let message = '';
            try {
                assertNoDevLinkUnderImmutable(root);
            } catch (err) {
                message = String(err);
            }
            expect(message).toContain(join(root, DEV_LINK_FILE));
            expect(message).toContain(join(root, 'checkout'));
            rmSync(root, { recursive: true, force: true });
        });

        await it('still refuses when the override is unparseable', async () => {
            // "Is a development tree in play" cannot be answered `no` by a file
            // that cannot be read.
            const root = scratch();
            writeFileSync(join(root, DEV_LINK_FILE), '{ broken');
            expect(() => assertNoDevLinkUnderImmutable(root)).toThrow();
            rmSync(root, { recursive: true, force: true });
        });

        await it('passes when there is no override', async () => {
            const root = scratch();
            assertNoDevLinkUnderImmutable(root);
            rmSync(root, { recursive: true, force: true });
        });
    });

    await describe('packages the consumer only reaches transitively', async () => {
        const realPackage = (dir: string, name: string): void =>
            writeJson(join(dir, 'package.json'), { name, version: '0.0.1' });

        await it('links an undeclared package that only the lockfile names', async () => {
            const root = scratch();
            const checkout = makeCheckout(join(root, 'checkout'));
            const consumer = makeConsumer(join(root, 'consumer'), []);
            writeJson(join(consumer, 'gjsify-lock.json'), {
                lockfileVersion: 4,
                packages: {
                    'node_modules/dep': { version: '1.0.0' },
                    'node_modules/dep/node_modules/@gjsify/utils': { version: '0.0.1' },
                },
            });
            runLink(consumer, { checkout, packages: ['@gjsify/*'] });
            expect(lstatSync(join(consumer, 'node_modules', '@gjsify/utils')).isSymbolicLink()).toBe(true);
            expect(existsSync(join(consumer, 'node_modules', '@gjsify/gtk-host'))).toBe(false);
            rmSync(root, { recursive: true, force: true });
        });

        await it('replaces nested copies too, and unlink removes them again', async () => {
            const root = scratch();
            const checkout = makeCheckout(join(root, 'checkout'));
            const consumer = makeConsumer(join(root, 'consumer'), ['dep']);
            const nested = join(consumer, 'node_modules', 'dep', 'node_modules', '@gjsify', 'utils');
            realPackage(join(consumer, 'node_modules', 'dep'), 'dep');
            realPackage(nested, '@gjsify/utils');
            realPackage(join(consumer, 'node_modules', '@gjsify', 'utils'), '@gjsify/utils');

            runLink(consumer, { checkout, packages: ['@gjsify/*'] });
            expect(lstatSync(join(consumer, 'node_modules', '@gjsify/utils')).isSymbolicLink()).toBe(true);
            expect(lstatSync(nested).isSymbolicLink()).toBe(true);
            expect(
                scanDevLinks(consumer, [checkout])
                    .map((l) => l.linkPath)
                    .includes(nested),
            ).toBe(true);
            // Idempotent: a second link neither fails nor duplicates.
            runLink(consumer, { checkout, packages: ['@gjsify/*'] });
            expect(lstatSync(nested).isSymbolicLink()).toBe(true);

            const saved = { log: console.log, warn: console.warn, error: console.error };
            const previousCwd = process.cwd();
            try {
                process.chdir(consumer);
                console.log = console.warn = console.error = (): void => {};
                await unlinkCommand.handler({ install: false, 'dry-run': false } as never);
            } finally {
                Object.assign(console, saved);
                process.chdir(previousCwd);
            }
            expect(scanDevLinks(consumer, [checkout]).length).toBe(0);
            expect(existsSync(nested)).toBe(false);
            rmSync(root, { recursive: true, force: true });
        });

        await it('does not link a nested copy that sits under a package being linked itself', async () => {
            const root = scratch();
            const checkout = makeCheckout(join(root, 'checkout'));
            const consumer = makeConsumer(join(root, 'consumer'), ['@gjsify/utils']);
            realPackage(join(consumer, 'node_modules', '@gjsify', 'utils'), '@gjsify/utils');
            realPackage(
                join(consumer, 'node_modules', '@gjsify', 'utils', 'node_modules', '@gjsify', 'gtk-host'),
                '@gjsify/gtk-host',
            );
            runLink(consumer, { checkout, packages: ['@gjsify/*'] });
            const links = scanDevLinks(consumer, [checkout]).map((l) => l.linkPath);
            expect(links.join(',')).toBe(
                [
                    join(consumer, 'node_modules', '@gjsify', 'gtk-host'),
                    join(consumer, 'node_modules', '@gjsify', 'utils'),
                ].join(','),
            );
            expect(existsSync(join(checkout, 'packages', 'utils', 'node_modules'))).toBe(false);
            rmSync(root, { recursive: true, force: true });
        });
    });

    await describe('re-linking with a narrower --packages', async () => {
        await it('retires the link the new selection drops', async () => {
            // REGRESSION, blocker 2 of the #1730 review. MEASURED before the fix:
            // link everything, relink with `--packages 'is-odd'`, and
            // `node_modules/is-number` stayed a symlink into the checkout while
            // nothing named it any more. From there `assertNodeModulesDest` aborted
            // EVERY later `gjsify install` with exit 1, blaming "a workspace source
            // tree"; `gjsify unlink` removed the override first and then hit the
            // same abort, so the escape route was gone too. Only a hand-written
            // `rm` recovered the project.
            const root = scratch();
            const checkout = makeCheckout(join(root, 'checkout'));
            const consumer = makeConsumer(join(root, 'consumer'), ['@gjsify/utils', '@gjsify/gtk-host']);

            runLink(consumer, { checkout });
            expect(lstatSync(join(consumer, 'node_modules', '@gjsify/utils')).isSymbolicLink()).toBe(true);
            expect(lstatSync(join(consumer, 'node_modules', '@gjsify/gtk-host')).isSymbolicLink()).toBe(true);

            runLink(consumer, { checkout, packages: ['@gjsify/gtk-*'] });
            // The kept one is still linked...
            expect(lstatSync(join(consumer, 'node_modules', '@gjsify/gtk-host')).isSymbolicLink()).toBe(true);
            // ...and the dropped one is GONE, not an orphan pointing out of the
            // tree. A hole is fine: the reinstall fills it from the registry.
            expect(existsSync(join(consumer, 'node_modules', '@gjsify/utils'))).toBe(false);
            // The census that the plan alone could not give: nothing the new
            // override does not name still points into the checkout.
            expect(
                scanDevLinks(consumer, [checkout])
                    .map((l) => l.name)
                    .join(','),
            ).toBe('@gjsify/gtk-host');
            rmSync(root, { recursive: true, force: true });
        });
    });

    await describe('gjsify link inside a consumer workspace', async () => {
        await it('REGRESSION: run in a member, it covers the root and every member', async () => {
            // MEASURED in a consumer monorepo: `link` run in one package linked only
            // that package, and the root's hoisted registry copy stayed in charge.
            const root = scratch();
            const checkout = makeCheckout(join(root, 'checkout'));
            const consumer = join(root, 'consumer');
            writeJson(join(consumer, 'package.json'), { name: 'consumer', workspaces: ['apps/*'] });
            const app = join(consumer, 'apps', 'app');
            const other = join(consumer, 'apps', 'other');
            writeJson(join(app, 'package.json'), { name: 'app', dependencies: { '@gjsify/utils': '^1.0.0' } });
            writeJson(join(other, 'package.json'), { name: 'other', dependencies: { '@gjsify/gtk-host': '^1.0.0' } });
            // The stale hoisted copy, and a copy a package manager could not hoist.
            const hoisted = join(consumer, 'node_modules', '@gjsify', 'gtk-host');
            const unhoisted = join(other, 'node_modules', '@gjsify', 'utils');
            writeJson(join(hoisted, 'package.json'), { name: '@gjsify/gtk-host', version: '0.1.0' });
            writeJson(join(unhoisted, 'package.json'), { name: '@gjsify/utils', version: '0.1.0' });
            // What the old, member-local `link` left behind.
            writeDevLinkOverride(app, { version: 1, checkout, packages: [] });

            runLink(app, { checkout: join('..', '..', '..', 'checkout') });

            expect(existsSync(join(consumer, DEV_LINK_FILE))).toBe(true);
            expect(existsSync(join(app, DEV_LINK_FILE))).toBe(false);
            expect(realpathSync(hoisted)).toBe(join(checkout, 'packages', 'gtk-host'));
            expect(realpathSync(unhoisted)).toBe(join(checkout, 'packages', 'utils'));
            expect(realpathSync(join(consumer, 'node_modules', '@gjsify', 'utils'))).toBe(
                join(checkout, 'packages', 'utils'),
            );
            expect(existsSync(join(app, 'node_modules'))).toBe(false);

            await runUnlink(other);
            expect(scanDevLinks(consumer, [checkout]).length).toBe(0);
            expect(existsSync(join(consumer, DEV_LINK_FILE))).toBe(false);
            rmSync(root, { recursive: true, force: true });
        });
    });

    await describe('retireDevLinks with a deleted checkout', async () => {
        await it('removes live and dangling links (foreign-arch packages) and leaves unrelated symlinks', async () => {
            // REGRESSION: `unlink` after the checkout was deleted left dangling
            // `@gjsify/*-native-<other-platform>` links the reinstall never puts back.
            const root = scratch();
            const checkout = join(root, 'checkout');
            const live = join(checkout, 'packages', 'live');
            mkdirSync(live, { recursive: true });
            const outside = join(root, 'outside');
            mkdirSync(outside);
            const nm = join(root, 'consumer', 'node_modules', '@gjsify');
            mkdirSync(nm, { recursive: true });
            symlinkSync(live, join(nm, 'live'), 'dir');
            symlinkSync(
                join(checkout, 'packages', 'rolldown-native-darwin-arm64'),
                join(nm, 'rolldown-native-darwin-arm64'),
                'dir',
            );
            symlinkSync(outside, join(nm, 'unrelated'), 'dir');
            symlinkSync(join(root, 'elsewhere-gone'), join(nm, 'unrelated-dangling'), 'dir');

            // Live target and one dangling-into-a-live-checkout.
            let removed = retireDevLinks(join(root, 'consumer'), [checkout], new Set());
            expect(
                removed
                    .map((l) => l.name)
                    .sort()
                    .join(','),
            ).toBe('@gjsify/live,@gjsify/rolldown-native-darwin-arm64');

            // Now the whole checkout is gone.
            symlinkSync(live, join(nm, 'live'), 'dir');
            symlinkSync(
                join(checkout, 'packages', 'tls-native-linux-ppc64'),
                join(nm, 'tls-native-linux-ppc64'),
                'dir',
            );
            rmSync(checkout, { recursive: true, force: true });
            removed = retireDevLinks(join(root, 'consumer'), [checkout], new Set());
            expect(
                removed
                    .map((l) => l.name)
                    .sort()
                    .join(','),
            ).toBe('@gjsify/live,@gjsify/tls-native-linux-ppc64');
            expect(existsSync(join(nm, 'live'))).toBe(false);
            expect(() => lstatSync(join(nm, 'tls-native-linux-ppc64'))).toThrow();
            expect(lstatSync(join(nm, 'unrelated')).isSymbolicLink()).toBe(true);
            expect(lstatSync(join(nm, 'unrelated-dangling')).isSymbolicLink()).toBe(true);
            rmSync(root, { recursive: true, force: true });
        });
    });

    await describe('a link to an UNBUILT checkout', async () => {
        await it('refuses instead of linking, and keeps refusing on the idempotent re-run', async () => {
            // REGRESSION, blocker 3 of the #1730 review. `dist/`/`lib/` are
            // git-ignored in a gjsify checkout, so an unbuilt package is what an
            // ordinary branch switch leaves behind. MEASURED before the fix: delete
            // the entry file, run `gjsify install`, and it re-linked while printing
            // only "development link ACTIVE" — the consumer then died on
            // MODULE_NOT_FOUND naming the consumer, not the checkout.
            //
            // Asserted on `applyDevLinks` because that is the ONE function through
            // which a dev link is ever written: `commands/install.ts` reaches it
            // from all three of its call sites, `commands/link.ts` from the fourth.
            //
            // The second half is the half that was measured. `applyDevLinks` skips
            // a link that already points at the right target, so a check that only
            // ran on the links it WRITES would have stayed silent in precisely the
            // state that produced the defect.
            const root = scratch();
            const checkout = join(root, 'checkout');
            writeJson(join(checkout, 'package.json'), {
                name: 'gjsify-fixture',
                version: '0.0.0',
                workspaces: ['packages/*'],
            });
            writeJson(join(checkout, 'packages', 'utils', 'package.json'), {
                name: '@gjsify/utils',
                version: '0.51.1',
                main: 'dist/index.js',
            });
            const consumer = makeConsumer(join(root, 'consumer'), ['@gjsify/utils']);
            writeDevLinkOverride(consumer, { version: 1, checkout, packages: [] });
            const links = prepareDevLinks(consumer)?.links ?? [];
            expect(links.length).toBe(1);

            let message = '';
            try {
                applyDevLinks(links);
                message = '<no error: linked an unbuilt package>';
            } catch (err) {
                message = err instanceof Error ? err.message : String(err);
            }
            // Path and remedy, because "not built" is only actionable with the
            // where and the what-to-run in it.
            expect(message).toContain(join(checkout, 'packages', 'utils'));
            expect(message).toContain('dist/index.js');
            expect(message).toContain('gjsify run build');
            expect(existsSync(join(consumer, 'node_modules', '@gjsify/utils'))).toBe(false);

            // Now BUILD it, link it for real, then unbuild it: the link is already
            // correct, so nothing is rewritten — and the refusal must still fire.
            mkdirSync(join(checkout, 'packages', 'utils', 'dist'), { recursive: true });
            writeFileSync(join(checkout, 'packages', 'utils', 'dist', 'index.js'), 'export default 1;\n');
            expect(applyDevLinks(links).length).toBe(1);
            expect(applyDevLinks(links).length).toBe(0); // idempotent, as documented
            rmSync(join(checkout, 'packages', 'utils', 'dist'), { recursive: true, force: true });
            expect(() => applyDevLinks(links)).toThrow();
            rmSync(root, { recursive: true, force: true });
        });
    });

    await describe('ensureLocallyIgnored', async () => {
        await it('writes .git/info/exclude rather than the tracked .gitignore', async () => {
            const root = scratch();
            mkdirSync(join(root, '.git'), { recursive: true });
            expect(ensureLocallyIgnored(root)).toBe('added');
            expect(readFileSync(join(root, '.git', 'info', 'exclude'), 'utf-8')).toContain(DEV_LINK_FILE);
            // The consumer's committed ignore file is untouched — the whole point.
            expect(existsSync(join(root, '.gitignore'))).toBe(false);
            expect(ensureLocallyIgnored(root)).toBe('already-ignored');
            rmSync(root, { recursive: true, force: true });
        });

        await it('accepts an existing .gitignore entry and adds nothing', async () => {
            const root = scratch();
            mkdirSync(join(root, '.git'), { recursive: true });
            writeFileSync(join(root, '.gitignore'), `node_modules/\n${DEV_LINK_FILE}\n`);
            expect(ensureLocallyIgnored(root)).toBe('already-ignored');
            expect(existsSync(join(root, '.git', 'info', 'exclude'))).toBe(false);
            rmSync(root, { recursive: true, force: true });
        });

        await it('follows a `gitdir:` pointer file, as a worktree or submodule has', async () => {
            // Writing `info/exclude` beside the POINTER would ignore nothing at all.
            const root = scratch();
            const realGitDir = join(root, 'real-gitdir');
            mkdirSync(realGitDir, { recursive: true });
            const consumer = join(root, 'consumer');
            mkdirSync(consumer, { recursive: true });
            writeFileSync(join(consumer, '.git'), `gitdir: ${realGitDir}\n`);
            expect(ensureLocallyIgnored(consumer)).toBe('added');
            expect(readFileSync(join(realGitDir, 'info', 'exclude'), 'utf-8')).toContain(DEV_LINK_FILE);
            rmSync(root, { recursive: true, force: true });
        });

        await it('follows `commondir` to the dir whose `info/exclude` a worktree SHARES', async () => {
            // MEASURED, not reasoned. `git worktree add` leaves the checkout's
            // `.git` a POINTER at `<common>/worktrees/<name>` and records the
            // shared dir in a `commondir` file there (`../..`). `info/exclude` is
            // shared across a repository's worktrees (git-worktree(1)), so an
            // entry written beside the pointer hides NOTHING: measured on a real
            // worktree, `git status --porcelain` still printed `?? .gjsify-link.json`
            // with the entry in `<common>/.git/worktrees/<name>/info/exclude`, and
            // the next `git add -A` committed the override rule 1 exists to keep
            // out of every commit.
            const root = scratch();
            const commonGitDir = join(root, 'repo', '.git');
            const worktreeGitDir = join(commonGitDir, 'worktrees', 'daemon');
            const consumer = join(root, 'repo', 'daemon');
            mkdirSync(worktreeGitDir, { recursive: true });
            mkdirSync(consumer, { recursive: true });
            writeFileSync(join(consumer, '.git'), `gitdir: ${worktreeGitDir}\n`);
            writeFileSync(join(worktreeGitDir, 'commondir'), '../..\n');
            const before = '# git ls-files --others\n*.tmp\n';
            mkdirSync(join(commonGitDir, 'info'), { recursive: true });
            writeFileSync(join(commonGitDir, 'info', 'exclude'), before);

            expect(ensureLocallyIgnored(consumer)).toBe('added');
            expect(readFileSync(join(commonGitDir, 'info', 'exclude'), 'utf-8')).toContain(DEV_LINK_FILE);
            // Nowhere beside the POINTER: that file is not one git reads.
            expect(existsSync(join(worktreeGitDir, 'info'))).toBe(false);
            // `unlink` resolves the same way, so the block leaves where it was
            // written — and the shared file comes back byte for byte.
            expect(removeLocalIgnore(consumer)).toBe('removed');
            expect(readFileSync(join(commonGitDir, 'info', 'exclude'), 'utf-8')).toBe(before);
            rmSync(root, { recursive: true, force: true });
        });

        await it('honours an ABSOLUTE `commondir` — git writes the relative one', async () => {
            // `../..` is what `git worktree add` records, but the format does not
            // forbid an absolute path (a moved or hand-repaired repository), and
            // resolving such a path against the gitdir would name a directory that
            // is not there.
            const root = scratch();
            const commonGitDir = join(root, 'repo', '.git');
            const worktreeGitDir = join(commonGitDir, 'worktrees', 'daemon');
            const consumer = join(root, 'wt', 'daemon');
            mkdirSync(worktreeGitDir, { recursive: true });
            mkdirSync(consumer, { recursive: true });
            writeFileSync(join(consumer, '.git'), `gitdir: ${worktreeGitDir}\n`);
            writeFileSync(join(worktreeGitDir, 'commondir'), `${commonGitDir}\n`);

            expect(ensureLocallyIgnored(consumer)).toBe('added');
            expect(readFileSync(join(commonGitDir, 'info', 'exclude'), 'utf-8')).toContain(DEV_LINK_FILE);
            expect(existsSync(join(worktreeGitDir, 'info'))).toBe(false);
            rmSync(root, { recursive: true, force: true });
        });

        await it('refuses to guess where a `commondir` names nothing', async () => {
            // THREE shapes, one answer, and every one of them MEASURED against
            // real git: blank → "error reading …/commondir", a directory → the
            // same, a path that is not there → "not a git repository". All three
            // exit 128, so this is not a state in which the shared exclude can be
            // located at all — and `no-git` here would announce "nothing here can
            // commit the file" about a repository that just refused to be one.
            const root = scratch();
            const commonGitDir = join(root, 'repo', '.git');
            const worktreeGitDir = join(commonGitDir, 'worktrees', 'daemon');
            const consumer = join(root, 'repo', 'daemon');
            mkdirSync(worktreeGitDir, { recursive: true });
            mkdirSync(consumer, { recursive: true });
            writeFileSync(join(consumer, '.git'), `gitdir: ${worktreeGitDir}\n`);
            const commondir = join(worktreeGitDir, 'commondir');

            writeFileSync(commondir, '   \n');
            expect(ensureLocallyIgnored(consumer)).toBe('unreadable-git');
            // Both halves answer alike: a cleanup that cannot find the block it
            // wrote must not report one it did not remove.
            expect(removeLocalIgnore(consumer)).toBe('unreadable-git');

            rmSync(commondir, { recursive: true, force: true });
            mkdirSync(commondir, { recursive: true });
            expect(ensureLocallyIgnored(consumer)).toBe('unreadable-git');

            rmSync(commondir, { recursive: true, force: true });
            writeFileSync(commondir, '../nowhere\n');
            expect(ensureLocallyIgnored(consumer)).toBe('unreadable-git');

            // And nothing was written anywhere on the way to saying so.
            expect(existsSync(join(worktreeGitDir, 'info'))).toBe(false);
            expect(existsSync(join(commonGitDir, 'info'))).toBe(false);
            rmSync(root, { recursive: true, force: true });
        });

        await it('hides the override in a REAL `git worktree add` checkout', async () => {
            // The layout above is transcribed from git; this row is the layout
            // MEASURED, and it is asserted through git itself, because the whole
            // claim is about what git READS: `git status --porcelain` lists the
            // override until the entry sits in the common dir, and lists nothing
            // after.
            const root = scratch();
            const repo = join(root, 'repo');
            const worktree = join(root, 'wt');
            mkdirSync(repo, { recursive: true });
            const git = (cwd: string, ...args: string[]): string =>
                execFileSync('git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', ...args], {
                    cwd,
                    encoding: 'utf-8',
                });
            git(repo, 'init', '-q');
            writeFileSync(join(repo, 'a.txt'), 'a\n');
            git(repo, 'add', '-A');
            git(repo, 'commit', '-q', '-m', 'base');
            git(repo, 'worktree', 'add', '-q', worktree, '-b', 'linked');

            writeFileSync(join(worktree, DEV_LINK_FILE), JSON.stringify({ version: 1, checkout: repo, packages: [] }));
            // The measured state before: untracked, and one `git add -A` away.
            expect(git(worktree, 'status', '--porcelain')).toContain(DEV_LINK_FILE);
            expect(ensureLocallyIgnored(worktree)).toBe('added');
            expect(git(worktree, 'status', '--porcelain')).not.toContain(DEV_LINK_FILE);
            // Named, so the row states WHICH ignore file git read.
            expect(git(worktree, 'check-ignore', '-v', DEV_LINK_FILE)).toContain(join('info', 'exclude'));
            rmSync(root, { recursive: true, force: true });
        });

        await it('reports a non-git consumer instead of pretending to ignore', async () => {
            const root = scratch();
            expect(ensureLocallyIgnored(root)).toBe('no-git');
            rmSync(root, { recursive: true, force: true });
        });

        await it('says so when a .git POINTER exists but does not parse', async () => {
            // Two causes, two answers. `no-git` here would announce "nothing can
            // commit the file" about a repository that very much can.
            const root = scratch();
            writeFileSync(join(root, '.git'), 'this is not a gitdir pointer\n');
            expect(ensureLocallyIgnored(root)).toBe('unreadable-git');
            rmSync(root, { recursive: true, force: true });
        });

        await it('is undone exactly, leaving the file as it was', async () => {
            // Blocker 4 of the #1730 review: the block outlived `unlink`. An undo
            // that leaves a rule behind about a file that no longer exists is not
            // an undo.
            const root = scratch();
            mkdirSync(join(root, '.git', 'info'), { recursive: true });
            const excludePath = join(root, '.git', 'info', 'exclude');
            const before = '# git ls-files --others\n*.tmp\n';
            writeFileSync(excludePath, before);
            expect(ensureLocallyIgnored(root)).toBe('added');
            expect(removeLocalIgnore(root)).toBe('removed');
            expect(readFileSync(excludePath, 'utf-8')).toBe(before);
            // Idempotent, and it never claims to have removed what it did not.
            expect(removeLocalIgnore(root)).toBe('absent');
            rmSync(root, { recursive: true, force: true });
        });

        await it('never removes a line this module did not write', async () => {
            const root = scratch();
            mkdirSync(join(root, '.git', 'info'), { recursive: true });
            const excludePath = join(root, '.git', 'info', 'exclude');
            // A hand-written entry, with no marker comment above it: someone else's
            // decision, and the same overreach `removeDevLinks` refuses.
            writeFileSync(excludePath, `${DEV_LINK_FILE}\n`);
            expect(removeLocalIgnore(root)).toBe('absent');
            expect(readFileSync(excludePath, 'utf-8')).toContain(DEV_LINK_FILE);
            rmSync(root, { recursive: true, force: true });
        });
    });

    await describe('tscArgsUnderLink (gjsify#2249)', async () => {
        await it('leaves an unlinked project untouched', async () => {
            expect(tscArgsUnderLink(['--noEmit'], false)).toStrictEqual(['--noEmit']);
        });
        await it('keeps peer resolution in the consumer tree under a link', async () => {
            expect(tscArgsUnderLink(['--noEmit', '-p', 'tsconfig.json'], true)).toStrictEqual([
                '--noEmit',
                '-p',
                'tsconfig.json',
                '--preserveSymlinks',
            ]);
        });
        await it('lets an explicit --preserveSymlinks win', async () => {
            expect(tscArgsUnderLink(['--preserveSymlinks', 'false'], true)).toStrictEqual([
                '--preserveSymlinks',
                'false',
            ]);
            expect(tscArgsUnderLink(['--preservesymlinks=false'], true)).toStrictEqual(['--preservesymlinks=false']);
        });
    });

    // REGRESSION: the NativeScript CLI starts Vite with `node --preserve-symlinks`, under which a
    // linked package's dependencies are looked up from the CONSUMER's tree — a@1 here — and a's
    // own dependency b from `.../a/..`, not from the checkout.
    await describe('closure under --preserve-symlinks', async () => {
        const w = (path: string, text: string): void => {
            mkdirSync(join(path, '..'), { recursive: true });
            writeFileSync(path, text);
        };
        const resolveUnderPreserve = (consumer: string): unknown => {
            const entry = join(consumer, 'node_modules', '@gjsify', 'utils');
            const out = execFileSync(
                nodeBinary(),
                [
                    '--preserve-symlinks',
                    '-e',
                    `process.stdout.write(JSON.stringify(require(${JSON.stringify(entry)})))`,
                ],
                { encoding: 'utf8' },
            );
            return JSON.parse(out);
        };
        const unlinkIn = async (consumer: string): Promise<void> => {
            const saved = { log: console.log, warn: console.warn, error: console.error };
            const previousCwd = process.cwd();
            try {
                process.chdir(consumer);
                console.log = console.warn = console.error = (): void => {};
                await unlinkCommand.handler({ install: false, 'dry-run': false } as never);
            } finally {
                Object.assign(console, saved);
                process.chdir(previousCwd);
            }
        };
        const fixture = (nested: boolean) => {
            const root = scratch();
            const checkout = makeCheckout(join(root, 'checkout'));
            const pkg = join(checkout, 'packages', 'utils');
            w(join(pkg, 'index.js'), "module.exports = require('a');\n");
            writeJson(join(checkout, 'node_modules', 'a', 'package.json'), { name: 'a', version: '2.0.0' });
            w(join(checkout, 'node_modules', 'a', 'index.js'), "exports.v = 2; exports.b = require('b').name;\n");
            writeJson(join(checkout, 'node_modules', 'b', 'package.json'), { name: 'b', version: '1.0.0' });
            w(join(checkout, 'node_modules', 'b', 'index.js'), "exports.name = 'b2';\n");
            if (nested) w(join(pkg, 'node_modules', 'own', 'index.js'), 'module.exports = 1;\n');
            const consumer = makeConsumer(join(root, 'consumer'), ['@gjsify/utils']);
            writeJson(join(consumer, 'node_modules', 'a', 'package.json'), { name: 'a', version: '1.0.0' });
            w(join(consumer, 'node_modules', 'a', 'index.js'), 'exports.v = 1;\n');
            writeJson(join(consumer, 'node_modules', '@gjsify', 'utils', 'package.json'), {
                name: '@gjsify/utils',
                version: '0.0.1',
            });
            return { root, checkout, pkg, consumer };
        };

        await it('resolves A@2 and its dependency B from the checkout (no node_modules in the package)', async () => {
            const { root, checkout, pkg, consumer } = fixture(false);
            runLink(consumer, { checkout, packages: ['@gjsify/utils'] });
            expect(resolveUnderPreserve(consumer)).toStrictEqual({ v: 2, b: 'b2' });
            expect(lstatSync(join(pkg, 'node_modules')).isSymbolicLink()).toBe(true);
            expect(readDevLinkOverride(consumer)?.closure).toStrictEqual([join(pkg, 'node_modules')]);
            await unlinkIn(consumer);
            expect(existsSync(join(pkg, 'node_modules'))).toBe(false);
            expect(existsSync(join(checkout, 'node_modules', 'a'))).toBe(true);
            rmSync(root, { recursive: true, force: true });
        });

        await it('adds only the missing entries next to a real node_modules, and unlink removes exactly those', async () => {
            const { root, checkout, pkg, consumer } = fixture(true);
            runLink(consumer, { checkout, packages: ['@gjsify/utils'] });
            expect(resolveUnderPreserve(consumer)).toStrictEqual({ v: 2, b: 'b2' });
            expect(lstatSync(join(pkg, 'node_modules')).isSymbolicLink()).toBe(false);
            expect(lstatSync(join(pkg, 'node_modules', 'a')).isSymbolicLink()).toBe(true);
            // Idempotent.
            runLink(consumer, { checkout, packages: ['@gjsify/utils'] });
            expect(resolveUnderPreserve(consumer)).toStrictEqual({ v: 2, b: 'b2' });
            await unlinkIn(consumer);
            expect(existsSync(join(pkg, 'node_modules', 'a'))).toBe(false);
            expect(existsSync(join(pkg, 'node_modules', 'b'))).toBe(false);
            expect(lstatSync(join(pkg, 'node_modules', 'own')).isDirectory()).toBe(true);
            rmSync(root, { recursive: true, force: true });
        });
    });
};
