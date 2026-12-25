// `gjsify link <checkout>` / `gjsify unlink` — develop a consumer against a local
// gjsify checkout without waiting for an npm release, and without changing a byte
// of what the consumer commits.
//
// The model, the trap it closes and why `--immutable` refuses it are the header of
// `utils/dev-link.ts` and ADR 0065. This file is the surface: two commands, the
// output that makes an active link visible, and the undo.
//
// `unlink` REINSTALLS by default. Removing a link leaves a hole where the registry
// copy used to be, and a command that promises to undo itself must not hand back a
// tree that no longer resolves; `--no-install` is there for the case where the next
// step is an install anyway.

import { existsSync, realpathSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import type { Argv } from 'yargs';

import type { LeafCommand } from '../types/index.js';
import {
    applyDevLinks,
    consumerPackageDirs,
    consumerKnownNames,
    consumerNestedPlacements,
    devLinkConsumerRoot,
    DEV_LINK_FILE,
    devLinkPath,
    type DevLink,
    type DevLinkOverride,
    ensureLocallyIgnored,
    formatUnbuiltDevLinks,
    planDevLinks,
    prepareDevLinks,
    readDevLinkOverride,
    removeDevLinkClosure,
    removeDevLinkOverride,
    removeDevLinks,
    removeLocalIgnore,
    resolveCheckoutWorkspaces,
    retireDevLinks,
    scanDevLinks,
    syncDevLinkClosure,
    unbuiltDevLinks,
    writeDevLinkOverride,
} from '../utils/dev-link.js';

interface LinkOptions {
    checkout: string;
    packages?: string[];
    'dry-run'?: boolean;
}

interface UnlinkOptions {
    'dry-run'?: boolean;
    install?: boolean;
}

export const linkCommand: LeafCommand<unknown, LinkOptions> = {
    command: 'link <checkout>',
    description:
        'Link this project (the whole workspace, when run inside one) against a local gjsify checkout for development: its workspace packages replace the installed registry copies, recorded in a git-ignored .gjsify-link.json that every later `gjsify install` re-applies. Undo with `gjsify unlink`.',
    builder: (yargs) =>
        yargs
            .positional('checkout', {
                description:
                    'Path to the gjsify checkout to link from (a repo whose package.json declares "workspaces").',
                type: 'string',
                demandOption: true,
            })
            .option('packages', {
                description:
                    "Name glob selecting which of the checkout's workspace packages take part (repeatable; default: all of them). Matched against the package NAME with the same single-segment dialect as `gjsify foreach --include`, so a whole scope is `@gjsify/*` — a bare `*` matches no scoped name. Only packages this project actually uses are linked: declared dependencies plus everything in its lockfile or installed node_modules, transitive and nested copies included.",
                type: 'string',
                array: true,
            })
            .option('dry-run', {
                description: 'Print the links that would be made and write nothing.',
                type: 'boolean',
                default: false,
            }) as Argv<LinkOptions>,
    handler: (args: LinkOptions) => {
        const consumerRoot = devLinkConsumerRoot(process.cwd());
        const dryRun = args['dry-run'] ?? false;
        const checkout = resolve(process.cwd(), args.checkout);
        const overridePath = devLinkPath(consumerRoot);

        // Validated BEFORE anything is written: a `.gjsify-link.json` naming a
        // directory that is not a gjsify checkout would fail on every later install
        // instead of on the command that created it.
        const workspaces = resolveCheckoutWorkspaces(checkout, overridePath);
        // No `--packages` means every workspace package, spelled as the EMPTY list:
        // `['*']` would select nothing, because the glob dialect's `*` does not
        // cross a `/` and every name here is scoped (utils/dev-link.ts).
        const patterns = args.packages ?? [];
        const links = planDevLinks({
            consumerRoot,
            workspaces,
            patterns,
            knownNames: consumerKnownNames(consumerRoot),
            nested: consumerNestedPlacements(consumerRoot),
        });

        if (links.length === 0) {
            console.error(
                `gjsify link: nothing to link — ${checkout} has ${workspaces.length} workspace package(s), ` +
                    `none of which ${consumerRoot} uses (declared, locked or installed)${patterns.length === 0 ? '' : ` and matches ${patterns.join(', ')}`}.\n` +
                    `A link that links nothing is a silent no-op, so this is an error. Check the --packages ` +
                    `pattern, or run \`gjsify install\` first so the dependency tree exists.`,
            );
            return process.exit(1);
        }

        const label = `gjsify link${dryRun ? ' (dry-run)' : ''}`;
        console.log(`${label}  → ${checkout}`);
        console.log(`${' '.repeat(label.length)}    in ${consumerRoot}`);
        for (const link of links) {
            console.log(`  ${link.name}  →  ${relative(checkout, link.target) || '.'}`);
        }

        // REFUSES rather than warns, and it refuses before anything is written.
        // A link to an unbuilt package is not a smaller link, it is a tree whose
        // first import fails — and the earlier draft's warning was printed once,
        // at link time, while `gjsify install` re-applied the same link on every
        // later run in silence (`utils/dev-link.ts`, `assertDevLinksBuilt`).
        const unbuilt = unbuiltDevLinks(links);
        if (unbuilt.length > 0) {
            console.error(`\n${formatUnbuiltDevLinks(unbuilt)}`);
            return process.exit(1);
        }

        // A dry run that hides the REMOVALS is the half-report this feature keeps
        // being caught by: retiring a link is the destructive half of a re-link,
        // and it is the half worth seeing before it happens.
        // A member's own override (what `link` wrote when run there before it
        // covered the workspace) is folded into the root's.
        const memberOverrides = overrideDirs(consumerRoot).filter((dir) => dir !== consumerRoot);
        const sweep = sweepCheckouts(consumerRoot, checkout);
        // Kept by PATH: what the plan writes, plus the nested links of an earlier run
        // (the plan skips links) that already point where this one would.
        const targets = new Map(links.map((l) => [l.name, realpathSync(l.target)]));
        const linked = scanDevLinks(consumerRoot, sweep);
        const keep = new Set([
            ...links.map((l) => l.linkPath),
            ...linked.filter((l) => targets.get(l.name) === l.target).map((l) => l.linkPath),
        ]);
        const stale = linked.filter((link) => !keep.has(link.linkPath));
        for (const link of stale) console.log(`  retire  ${link.name}  (${relative(consumerRoot, link.linkPath)})`);
        for (const dir of memberOverrides) console.log(`  retire  ${devLinkPath(dir)}`);

        if (dryRun) {
            console.log(`\n${label}: nothing written. Drop --dry-run to apply.`);
            return;
        }

        // RE-linking is a re-SELECTION, not an addition: whatever the previous
        // override linked and this one does not is removed here. Without it a
        // narrower `--packages` left an orphan symlink out of `node_modules` that
        // no later command would ever name, and every `gjsify install` after it
        // aborted (utils/dev-link.ts, `scanDevLinks`). Both checkouts are swept,
        // because the new override may point somewhere else entirely.
        const retired = retireDevLinks(consumerRoot, sweep, keep);

        for (const dir of memberOverrides) {
            removeDevLinkClosure(readOverride(dir)?.closure ?? []);
            removeDevLinkOverride(dir);
        }

        const written = applyDevLinks(links);
        const previousClosure = readOverride(consumerRoot)?.closure ?? [];
        const closure = syncDevLinkClosure(links, checkout, previousClosure);
        writeDevLinkOverride(consumerRoot, { version: 1, checkout, packages: patterns, closure });
        const ignored = ensureLocallyIgnored(consumerRoot);
        console.log(`\n  ${written.length} link(s) written, ${links.length - written.length} already current.`);
        // Counted against what was PLANNED, not just reported: `removeDevLinks`
        // refuses a real directory sitting where a link belongs, and a retire that
        // silently did less than it announced is the same half-report again.
        if (stale.length > 0) {
            console.log(`  ${retired.length} of ${stale.length} retired link(s) removed.`);
        }
        console.log(`  override: ${overridePath}`);
        if (ignored === 'added')
            console.log(`  git: ${DEV_LINK_FILE} added to .git/info/exclude (local, never committed)`);
        if (ignored === 'no-git') console.log(`  git: ${consumerRoot} is not a git repository — nothing to ignore`);
        if (ignored === 'unreadable-git') {
            console.warn(
                `  ! git: ${consumerRoot} has a .git POINTER that does not parse, so ${DEV_LINK_FILE} is NOT ignored. ` +
                    `Add it to .gitignore by hand, or the next \`git add -A\` commits your local override.`,
            );
        }
        console.log(
            `\nEvery \`gjsify install\` here now re-applies these links and says so.\n` +
                `\`gjsify install --immutable\` refuses while the override exists. Undo: \`gjsify unlink\`.`,
        );
    },
};

export const unlinkCommand: LeafCommand<unknown, UnlinkOptions> = {
    command: 'unlink',
    description:
        'Undo `gjsify link`: remove the development links and the .gjsify-link.json override, then reinstall the registry copies.',
    builder: (yargs) =>
        yargs
            .option('dry-run', {
                description: 'Print what would be removed and change nothing.',
                type: 'boolean',
                default: false,
            })
            .option('install', {
                description:
                    'Reinstall after unlinking, to put the registry copies back where the links were. On by default; --no-install leaves the holes for a later `gjsify install`.',
                type: 'boolean',
                default: true,
            }) as Argv<UnlinkOptions>,
    handler: async (args: UnlinkOptions) => {
        const consumerRoot = devLinkConsumerRoot(process.cwd());
        const dryRun = args['dry-run'] ?? false;
        const overridePath = devLinkPath(consumerRoot);

        const linkedDirs = overrideDirs(consumerRoot);
        if (linkedDirs.length === 0) {
            console.log(`gjsify unlink: no development link in ${consumerRoot} (no ${DEV_LINK_FILE}).`);
            return;
        }

        // TWO readers, because the plan alone is not a census of what is linked
        // (utils/dev-link.ts, `scanDevLinks`). A checkout that has since been
        // deleted must still be unlinkable, so the dead-target refusal is caught
        // here rather than propagated.
        //
        // The checkout is read separately from the PLAN, because the plan is the
        // part that can fail (a checkout that has since been deleted, an unbuilt
        // one) and the checkout path is what the tree sweep below needs.
        const checkouts: string[] = [];
        const closure: string[] = [];
        const links: DevLink[] = [];
        for (const dir of linkedDirs) {
            const override = readOverride(dir);
            if (override?.checkout) checkouts.push(override.checkout);
            closure.push(...(override?.closure ?? []));
            try {
                links.push(...(prepareDevLinks(dir)?.links ?? []));
            } catch (err) {
                console.warn(
                    `gjsify unlink: ${err instanceof Error ? err.message : String(err)}\n` +
                        `  Removing the override anyway; any dangling links are cleaned by the reinstall.`,
                );
            }
        }

        const label = `gjsify unlink${dryRun ? ' (dry-run)' : ''}`;
        console.log(`${label}  in ${consumerRoot}`);
        if (dryRun) {
            const names = new Set(links.map((l) => l.name));
            for (const link of scanDevLinks(consumerRoot, checkouts)) names.add(link.name);
            for (const name of [...names].sort()) console.log(`  would remove link  ${name}`);
            for (const path of closure) console.log(`  would remove link  ${path}`);
            for (const dir of linkedDirs) console.log(`  would remove       ${devLinkPath(dir)}`);
            console.log(`  would remove       ${DEV_LINK_FILE} entry from .git/info/exclude (if this module wrote it)`);
            console.log(`\n${label}: nothing changed. Drop --dry-run to apply.`);
            return;
        }

        // ORDER IS THE FIX. The links go first, the override LAST: the override is
        // the only record of which checkout to sweep, so removing it while a link
        // is still standing destroys the escape route — measured, that left
        // `gjsify unlink` reporting success, the reinstall aborting on the orphan,
        // and no command able to name it again.
        //
        // And the sweep is by TREE, not by plan: `removeDevLinks(links)` only ever
        // visits what the CURRENT override selects, which is exactly how the orphan
        // survived in the first place.
        const removed = removeDevLinks(links);
        removed.push(...retireDevLinks(consumerRoot, checkouts, new Set()));
        for (const link of removed) console.log(`  unlinked  ${link.name}`);
        for (const path of removeDevLinkClosure(closure)) console.log(`  unlinked  ${path}`);

        // Nothing may point out of `node_modules` any more, or the reinstall below
        // dies on it. If something does, the override STAYS: it is what a later
        // `gjsify unlink` needs, and a half-undone tree with no record of the
        // checkout is the wedge this whole block exists to prevent.
        const stragglers = scanDevLinks(consumerRoot, checkouts);
        if (stragglers.length > 0) {
            console.error(
                `gjsify unlink: ${stragglers.length} link(s) still point into a checkout and could not be removed:\n` +
                    stragglers.map((l) => `  ${l.name}  ${l.linkPath} → ${l.target}`).join('\n') +
                    `\n  ${overridePath} is kept so this stays undoable. Remove the paths above and re-run.`,
            );
            return process.exit(1);
        }

        for (const dir of linkedDirs) console.log(`  removed   ${removeDevLinkOverride(dir)}`);
        // The `.git/info/exclude` block is part of what `link` wrote, so it is part
        // of what `unlink` owes back. Leaving it behind made the undo incomplete in
        // a way nobody notices until they read the file and wonder what wrote it.
        if (removeLocalIgnore(consumerRoot) === 'removed') {
            console.log(`  removed   ${DEV_LINK_FILE} entry from .git/info/exclude`);
        }

        if (args.install === false) {
            console.log(
                `\n  ${removed.length} link(s) removed. Run \`gjsify install\` to restore the registry copies.`,
            );
            return;
        }
        console.log(`\n  ${removed.length} link(s) removed — reinstalling to restore the registry copies.\n`);
        const { runCli } = await import('../cli-app.js');
        await runCli(['install']);
    },
};

/** The override at `dir`, or `null` when there is none or it cannot be read. */
function readOverride(dir: string): DevLinkOverride | null {
    try {
        return readDevLinkOverride(dir);
    } catch {
        // A broken override must not stop the command that replaces or removes it.
        return null;
    }
}

/** The workspace directories that carry an override file. */
function overrideDirs(consumerRoot: string): string[] {
    return consumerPackageDirs(consumerRoot).filter((dir) => existsSync(devLinkPath(dir)));
}

/**
 * Which checkouts a re-link has to sweep: the one it is about to record, plus the
 * one the CURRENT override names when that is a different directory.
 *
 */
function sweepCheckouts(consumerRoot: string, checkout: string): string[] {
    const previous = overrideDirs(consumerRoot).flatMap((dir) => readOverride(dir)?.checkout ?? []);
    return [...new Set([...previous, checkout])];
}
