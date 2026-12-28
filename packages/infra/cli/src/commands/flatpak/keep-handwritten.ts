// What `gjsify flatpak init --force` carries over from the desktop entry and MetaInfo it
// overwrites: every key, group and element the generator never writes itself, so no config
// field could bring it back (#2852 — a vendor key and the `<replaces>` of a renamed app were
// lost on a regeneration). What the generator CAN write is always taken from the config, also
// when the config no longer sets it; otherwise a removed value would return as "hand-written".

export interface Merged {
    text: string;
    /** What was carried over, by name, for the command to report. */
    kept: string[];
}

// ─── Desktop entry ───────────────────────────────────────────────────────

/** Every key `renderDesktopEntry` can write. A localized `Name[de]` is a different key. */
const GENERATED_DESKTOP_KEYS = new Set([
    'Name',
    'Comment',
    'Exec',
    'Icon',
    'Terminal',
    'Type',
    'Categories',
    'Keywords',
    'MimeType',
    'StartupNotify',
    'StartupWMClass',
]);

/** `generated` plus the keys, groups and leading comment of `existing` it does not write. */
export function mergeDesktopEntry(generated: string, existing: string): Merged {
    const kept: string[] = [];
    const head: string[] = [];
    const entry: string[] = [];
    const groups: string[] = [];
    let group: string | undefined;
    let comments: string[] = [];
    for (const line of existing.split(/\r?\n/)) {
        const header = /^\[(.+)\]\s*$/.exec(line)?.[1];
        if (header !== undefined) {
            if (group === undefined) head.push(...comments);
            else if (group !== 'Desktop Entry') groups.push(...comments);
            comments = [];
            group = header;
            if (header !== 'Desktop Entry') {
                groups.push('', line);
                kept.push(`[${header}]`);
            }
            continue;
        }
        if (line.startsWith('#')) {
            comments.push(line);
            continue;
        }
        if (line.trim() === '') continue;
        const key = line.split('=', 1)[0].trim();
        if (group !== undefined && group !== 'Desktop Entry') {
            groups.push(...comments, line);
        } else if (!GENERATED_DESKTOP_KEYS.has(key)) {
            entry.push(...comments, line);
            kept.push(key);
        }
        comments = [];
    }
    const lines = [...head, generated.trimEnd(), ...entry, ...groups];
    return { text: lines.join('\n') + '\n', kept };
}

// ─── MetaInfo ────────────────────────────────────────────────────────────

interface Element {
    name: string;
    attrs: Record<string, string>;
    /** Source text, with the comments directly in front of it. */
    raw: string;
    /** Source text between the tags; `''` when self-closing. */
    inner: string;
}

const XML_TOKEN =
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(\/?)([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;

/** The elements directly inside `xml`, as source text. Throws on tags that do not pair up. */
function childElements(xml: string): Element[] {
    const out: Element[] = [];
    const open: string[] = [];
    let start: number | undefined;
    let innerStart = 0;
    let attrs = '';
    const close = (name: string, innerEnd: number, end: number): void => {
        out.push({
            name,
            attrs: Object.fromEntries(
                [...attrs.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => [m[1], m[2] ?? m[3]]),
            ),
            raw: xml.slice(start, end),
            inner: xml.slice(innerStart, innerEnd),
        });
        start = undefined;
    };
    for (const token of xml.matchAll(XML_TOKEN)) {
        const [text, slash, name, attributes, selfClosing] = token;
        const end = token.index + text.length;
        if (name === undefined) {
            // A comment in front of an element belongs to it (`<!-- TRANSLATORS: … -->`).
            if (open.length === 0 && text.startsWith('<!--')) start ??= token.index;
            continue;
        }
        if (slash) {
            if (open.pop() !== name) throw new Error(`unexpected </${name}>`);
            if (open.length === 0) close(name, token.index, end);
            continue;
        }
        if (open.length === 0) {
            start ??= token.index;
            innerStart = end;
            attrs = attributes;
        }
        if (!selfClosing) open.push(name);
        else if (open.length === 0) close(name, end, end);
    }
    if (open.length > 0) throw new Error(`<${open.at(-1)}> is never closed`);
    return out;
}

const always = (): boolean => true;
const minimumLength = (el: Element): boolean => (el.attrs.compare ?? 'ge') === 'ge';

/**
 * The elements the generator can write, per container; `''` is `<component>` itself. An element
 * whose predicate says no is one it never writes, e.g. `<url type="contact">`.
 */
const GENERATED_ELEMENTS: Record<string, Record<string, (el: Element) => boolean>> = {
    '': {
        id: always,
        metadata_license: always,
        project_license: always,
        name: always,
        summary: always,
        icon: (el) => el.attrs.type === 'remote',
        description: always,
        developer: always,
        launchable: (el) => el.attrs.type === 'desktop-id',
        screenshots: always,
        url: (el) => ['homepage', 'bugtracker', 'vcs-browser', 'donation', 'translate'].includes(el.attrs.type),
        content_rating: always,
        releases: always,
        categories: always,
        keywords: always,
        branding: always,
        kudos: always,
    },
    provides: { binary: always, mediatype: always, dbus: always },
    supports: { control: always, internet: always },
    requires: { display_length: minimumLength, control: always, internet: always },
    recommends: { display_length: minimumLength, control: always },
    custom: { value: (el) => el.attrs.key?.startsWith('gjsify::') ?? false },
};

function isGenerated(container: string, el: Element): boolean {
    return el.attrs['xml:lang'] === undefined && (GENERATED_ELEMENTS[container][el.name]?.(el) ?? false);
}

function label(el: Element): string {
    const attrs = Object.entries(el.attrs).map(([key, value]) => ` ${key}="${value}"`);
    return `<${el.name}${attrs.join('')}>`;
}

/** `generated` plus the elements of `existing` it does not write. Throws when `existing` is not MetaInfo. */
export function mergeMetainfo(generated: string, existing: string): Merged {
    const component = childElements(existing).find((el) => el.name === 'component');
    if (!component) throw new Error('there is no <component> element');
    const kept: string[] = [];
    let text = generated;
    // The generator writes its own copyright line; any other comment up there (SPDX) is the author's.
    for (const [comment] of component.raw.split(/<component[\s>]/, 1)[0].matchAll(/<!--[\s\S]*?-->/g)) {
        if (!/^<!-- Copyright \d{4} /.test(comment)) text = insertBefore(text, '<component ', `${comment}\n`);
    }
    for (const el of childElements(component.inner)) {
        if (el.name !== '' && el.name in GENERATED_ELEMENTS) {
            const extra = childElements(el.inner).filter((c) => !isGenerated(el.name, c));
            if (extra.length === 0) continue;
            const lines = extra.map((c) => `    ${c.raw}\n`).join('');
            const end = `  </${el.name}>\n`;
            text = text.includes(end)
                ? insertBefore(text, end, lines)
                : insertBefore(text, '</component>', `  <${el.name}>\n${lines}${end}`);
            kept.push(...extra.map((c) => `<${el.name}>${label(c)}`));
        } else if (!isGenerated('', el)) {
            text = insertBefore(text, '</component>', `  ${el.raw}\n`);
            kept.push(label(el));
        }
    }
    return { text, kept };
}

function insertBefore(text: string, marker: string, insert: string): string {
    const at = text.lastIndexOf(marker);
    return text.slice(0, at) + insert + text.slice(at);
}
