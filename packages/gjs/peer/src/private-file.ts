import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Replace `path` atomically with a `0600` file in a `0700` directory (created if missing). */
export function writePrivate(path: string, content: string): void {
    const dir = dirname(path);
    const created = mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (created) chmodSync(dir, 0o700);
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, content, { mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, path);
}

/** The file's text, or undefined when there is none. */
export function readPrivate(path: string): string | undefined {
    return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
}
