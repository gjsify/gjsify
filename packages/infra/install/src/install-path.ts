// What a registry document or a lockfile may name as a place on disk. Both are input from
// outside, and the installer joins them onto the prefix to write and to delete recursively.

import * as fs from 'node:fs';
import * as path from 'node:path';

// npm allows more characters than this rules out; these are the ones that change WHERE a
// path points. A leading dot covers `.`, `..` and `node_modules/.bin`.
const SEGMENT = String.raw`(?!node_modules(?:/|$))[^./\\:\0@][^/\\:\0]*`;
const NAME = `(?:@${SEGMENT}/)?${SEGMENT}`;
const PACKAGE_NAME = new RegExp(`^${NAME}$`);
const INSTALL_PATH = new RegExp(`^node_modules/${NAME}(?:/node_modules/${NAME})*$`);

/** Is `name` a package name that stays one directory (two when scoped) under `node_modules/`? */
export function isPackageName(name: string): boolean {
    return PACKAGE_NAME.test(name);
}

/** Is `installPath` a chain of `node_modules/<name>` and nothing else? */
export function isInstallPath(installPath: string): boolean {
    return INSTALL_PATH.test(installPath);
}

/**
 * Is `target` `dir` itself, or under it?
 *
 * Asked through `path.relative` rather than a string prefix, so it holds
 * whatever separator either side happens to be spelled with — the string form
 * was `\`-vs-`/` blind on Windows. It also stops `/opt/foo-backup` from reading
 * as inside `/opt/foo`, which a bare `startsWith(dir)` would have allowed.
 */
export function isInside(dir: string, target: string): boolean {
    const rel = path.relative(dir, target);
    if (rel === '') return true;
    return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/** The real path of `target`, following the links of whatever part of it exists. */
export function realPathOf(target: string): string {
    const missing: string[] = [];
    for (let at = path.resolve(target); ; at = path.dirname(at)) {
        try {
            return path.join(fs.realpathSync(at), ...missing);
        } catch {
            if (at === path.dirname(at)) return path.resolve(target);
            missing.unshift(path.basename(at));
        }
    }
}
