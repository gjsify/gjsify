// The build profile, as the CLI needs it: `default` or `development`, the way GNOME's Meson
// `-Dprofile=development` makes `org.gnome.Epiphany.Devel`. The development build is a SECOND app
// (own id, name, icon, version, data) so it runs beside the installed one. Mirrors
// `@gjsify/distribution` on purpose and does not import it, like `channel.ts`.

export const PROFILES = ['default', 'development'] as const;
export type Profile = (typeof PROFILES)[number];

/** Env var `gjsify ship` hands to the project's own build, which has no `--profile` to pass. */
export const PROFILE_ENV = 'GJSIFY_PROFILE';

export const DEVEL_ID_SUFFIX = '.Devel';
export const DEVEL_NAME_SUFFIX = ' (Dev)';

/** The profile `value` names, or a refusal that lists the alternatives. `undefined` stays unset. */
export function parseProfile(value: unknown, source: string): Profile | undefined {
    if (value === undefined || value === '') return undefined;
    if ((PROFILES as readonly unknown[]).includes(value)) return value as Profile;
    throw new Error(`${source}: "${String(value)}" is not a build profile. Known: ${PROFILES.join(', ')}.`);
}

export interface AppIdentity {
    appId: string;
    name: string;
    version: string;
}

/**
 * The identity a profile builds under. `describe` is `git describe --tags --always --dirty`
 * output; the default profile ignores it.
 */
export function deriveIdentity(base: AppIdentity, profile: Profile, describe?: string): AppIdentity {
    if (profile === 'default') return base;
    return {
        appId: base.appId.endsWith(DEVEL_ID_SUFFIX) ? base.appId : `${base.appId}${DEVEL_ID_SUFFIX}`,
        name: base.name.endsWith(DEVEL_NAME_SUFFIX) ? base.name : `${base.name}${DEVEL_NAME_SUFFIX}`,
        version: developmentVersion(base.version, describe),
    };
}

/**
 * `0.7.0-3-gabc1234` from a describe of tag `v0.7.0`. A tag that is not a version, or no tag at
 * all (`describe` is a bare hash), keeps the package version and appends `-g<hash>`; a bare
 * `-dirty` is kept. Without any describe output the version is unchanged.
 */
export function developmentVersion(packageVersion: string, describe: string | undefined): string {
    const text = describe?.trim();
    if (!text) return packageVersion;
    const dirty = text.endsWith('-dirty') ? '-dirty' : '';
    const bare = dirty ? text.slice(0, -'-dirty'.length) : text;
    const isVersion = (tag: string) => /^v?\d+\.\d+\.\d+\S*$/.test(tag);
    const ahead = /^(.+)-(\d+)-g([0-9a-f]+)$/.exec(bare);
    if (ahead?.[1] !== undefined && isVersion(ahead[1]))
        return `${ahead[1].replace(/^v/, '')}-${ahead[2]}-g${ahead[3]}${dirty}`;
    if (isVersion(bare)) return `${bare.replace(/^v/, '')}${dirty}`;
    const hash = ahead?.[3] ?? (/^[0-9a-f]{4,40}$/.test(bare) ? bare : undefined);
    return hash === undefined ? packageVersion : `${packageVersion}-g${hash}${dirty}`;
}

/** The base `<id>` → development `<id>`, in a GSettings schema or its `path`. */
export function developSchema(xml: string, baseId: string, develId: string): string {
    const slash = (id: string) => `/${id.replace(/\./g, '/')}/`;
    const baseSlash = slash(baseId);
    return xml.replace(/(\s(?:id|path)\s*=\s*")([^"]*)(")/g, (match, open: string, value: string, close: string) => {
        if (value === baseId || value.startsWith(`${baseId}.`))
            return `${open}${develId}${value.slice(baseId.length)}${close}`;
        if (value.startsWith(baseSlash)) return `${open}${slash(develId)}${value.slice(baseSlash.length)}${close}`;
        return match;
    });
}

/** A schema file name for the development id: `<base>[.sub].gschema.xml` → `<devel>[.sub].gschema.xml`. */
export function developSchemaFileName(file: string, baseId: string, develId: string): string {
    return file.startsWith(baseId) ? `${develId}${file.slice(baseId.length)}` : file;
}

/**
 * A hand-written metainfo as the development component: `<id>`, `<launchable>` and the
 * component's own `<name>` (every language) change; the `<developer>`'s name does not.
 */
export function developMetainfo(xml: string, baseId: string, develId: string): string {
    let inDeveloper = false;
    return xml
        .split('\n')
        .map((line) => {
            if (/<developer[\s>]/.test(line) && !/<\/developer>/.test(line)) inDeveloper = true;
            const out = inDeveloper
                ? line
                : line
                      .replaceAll(`>${baseId}<`, `>${develId}<`)
                      .replaceAll(`>${baseId}.desktop<`, `>${develId}.desktop<`)
                      .replace(/(<name(?:\s[^>]*)?>)([^<]*)(<\/name>)/, (_m, open, text, close) =>
                          text.endsWith(DEVEL_NAME_SUFFIX) ? _m : `${open}${text}${DEVEL_NAME_SUFFIX}${close}`,
                      );
            if (/<\/developer>/.test(line)) inDeveloper = false;
            return out;
        })
        .join('\n');
}

/** The id a development id was derived from; an id without the suffix is its own base. */
export function baseIdOf(appId: string): string {
    return appId.endsWith(DEVEL_ID_SUFFIX) ? appId.slice(0, -DEVEL_ID_SUFFIX.length) : appId;
}
