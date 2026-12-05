// What the development profile changes in a ship payload beyond the identity `resolveShipSettings`
// derives: the icon gets the Devel stripe, the GSettings schemas move to the Devel id. The
// rewritten files go to a work directory, never over the project's own.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';

import { baseIdOf, developSchema, developSchemaFileName } from '../profile.js';
import { develIconSvg } from './devel-icon.js';
import { isSymbolicIcon } from './icons.js';
import type { ShipSettings } from './types.js';

/** `settings` with its icons and schemas rewritten for the development profile. Returns warnings. */
export function applyDevelopmentProfile(settings: ShipSettings): string[] {
    const warnings: string[] = [];
    const develId = settings.appId;
    const baseId = baseIdOf(develId);
    const work = mkdtempSync(join(tmpdir(), 'gjsify-devel-'));
    process.once('exit', () => rmSync(work, { recursive: true, force: true }));

    settings.iconFiles = settings.iconFiles.map((icon, index) => {
        if (isSymbolicIcon(icon)) return icon;
        if (extname(icon) !== '.svg') {
            warnings.push(
                `the icon ${basename(icon)} is not an SVG, so it keeps no Devel stripe — point \`gjsify.ship.icon\` at the SVG.`,
            );
            return icon;
        }
        const dir = join(work, 'icons', String(index));
        mkdirSync(dir, { recursive: true });
        const out = join(dir, basename(icon));
        writeFileSync(out, develIconSvg(readFileSync(icon, 'utf-8')));
        return out;
    });

    settings.schemaFiles = settings.schemaFiles.map((schema) => {
        const dir = join(work, 'schemas');
        mkdirSync(dir, { recursive: true });
        const out = join(dir, developSchemaFileName(basename(schema), baseId, develId));
        writeFileSync(out, developSchema(readFileSync(schema, 'utf-8'), baseId, develId));
        return out;
    });
    return warnings;
}
