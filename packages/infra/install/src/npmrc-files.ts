// Which registry an install talks to: `.npmrc` files, the environment, the caller.

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { type NpmrcConfig, parseNpmrc, redactUrls } from '@gjsify/npm-registry';

/**
 * Several `.npmrc` files as one, a later file winning key by key. They are parsed as ONE
 * text, because a parsed config no longer says which keys its file set: merged by object,
 * a `<prefix>/.npmrc` that only names a scope replaced the user's registry with the default
 * and dropped the user's tokens. A malformed file is left out.
 */
export function readNpmrcFiles(
    files: readonly string[],
    onMalformed?: (file: string, err: Error) => void,
): NpmrcConfig {
    const texts: string[] = [];
    for (const file of files) {
        if (!fs.existsSync(file)) continue;
        try {
            const text = fs.readFileSync(file, 'utf-8');
            parseNpmrc(text);
            texts.push(text);
        } catch (err) {
            onMalformed?.(file, err as Error);
        }
    }
    return parseNpmrc(texts.join('\n'));
}

/**
 * The configuration for an install into `prefix`: `~/.npmrc`, then `<prefix>/.npmrc`, then
 * `npm_config_registry`, then `registry`. npm also merges `XDG_CONFIG_HOME/npm/npmrc` and a
 * workspace-root file; the prefix is the case users hit. A `@scope:registry` entry still
 * wins over the last two for its scope, as it does in npm.
 */
export function loadNpmrc(prefix: string, registry?: string): NpmrcConfig {
    const parsed = readNpmrcFiles([path.join(os.homedir(), '.npmrc'), path.join(prefix, '.npmrc')], (file, err) =>
        console.warn(`gjsify install: ignoring malformed ${file}: ${redactUrls(err.message)}`),
    );
    const override = registry || process.env.npm_config_registry;
    return override ? { ...parsed, registry: override } : parsed;
}
