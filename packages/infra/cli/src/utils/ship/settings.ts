// Turning a project into a fully-defaulted {@link ShipSettings}.
//
// Kept free of the filesystem: the caller discovers the payload (bundle files,
// icons, schemas, licence) and hands the paths in, so every defaulting and
// every refusal is unit-testable without building an app first. The precedent
// is `utils/copy-targets.ts`, and the reason is the same — the cases worth
// testing are the ones that must FAIL.
//
// Precedence is uniform: CLI flag > `gjsify.ship` > `gjsify.flatpak` (metadata
// only) > derived from package.json. Never a yargs `default:`, which is
// indistinguishable from a value the user typed and would clobber the config.

import { validateMimeTypes } from './mime.js';
import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs';
import { basename, isAbsolute, posix, relative, resolve, sep } from 'node:path';

import type {
    AppMetadata,
    ConfigDataFlatpak,
    ConfigDataShip,
    DescriptionBlock,
    ShipAppOptions,
    ShipBundleOptions,
} from '../../types/config-data.js';
import { classifyBinary } from './payload.js';
import { DEFAULT_GJS_FLOOR, DEFAULT_NODE_FLOOR } from './depends.js';
import { resolveShipFlatpakSettings } from './flatpak-config.js';
import { assertRelease, normaliseVersion } from './version.js';
import { deriveIdentity, type Profile } from '../profile.js';
import type { HostOs, ShipExecutable, ShipHelperExecutable, ShipNestedBundle, ShipSettings } from './types.js';

/** The subset of `package.json` the resolver reads. */
export interface ShipPackageManifest {
    name?: string;
    version?: string;
    description?: string;
    license?: string;
    homepage?: string;
    author?: string | { name?: string; email?: string; url?: string };
    main?: string;
    gjsify?: { main?: string };
}

/** Paths the caller has already found on disk. */
export interface DiscoveredPayload {
    /**
     * `gjsify.ship.extraFiles` resolved for THIS layout: `<dest>` → absolute source file, with every
     * directory source expanded to its files and every per-target table reduced to its matching keys.
     */
    extraFiles: Record<string, string>;
    /** The `extraFiles` destinations whose source carries an executable bit; staged 0755. */
    extraExecutables: string[];
    /** Absolute path to the built bundle. */
    bundlePath: string;
    /** Absolute path to the directory staged into `lib/<binaryName>/`. */
    bundleDir: string;
    /** Bundle-dir-relative paths, POSIX-separated. */
    bundleFiles: string[];
    iconFiles: string[];
    schemaFiles: string[];
    /** Absolute paths of the typelibs + shared libraries the project ships itself. */
    typelibFiles: string[];
    /** Per-format typelibs + files (`gjsify.ship.formats`), keyed by format id. */
    formatFiles: ShipSettings['formatFiles'];
    /** Compiled gettext catalogues, each with its `<lang>/LC_MESSAGES/<domain>.mo` path. */
    localeFiles: { rel: string; abs: string }[];
    /** Absolute paths of the font faces the application ships itself. */
    fontFiles: string[];
    licenseFile?: string;
    changelogFile?: string;
}

export interface SettingsInput {
    projectDir: string;
    pkg: ShipPackageManifest;
    ship: ConfigDataShip;
    /** Metadata fallback — `gjsify.flatpak` already carries these fields for many projects. */
    flatpak: ConfigDataFlatpak;
    /**
     * What the command line decided before any config was read.
     *
     * `layoutOs` is REQUIRED, unlike its two neighbours, and the asymmetry is the
     * point: `outDir` and `arch` have derived defaults that are correct when
     * nobody says anything, while the layout is chosen by `gjsify ship <os>` (or
     * by the host) before this function is reached. Making it optional would put
     * a fourth default for it in here, and a second place that decides the layout
     * is how the manifest's `target.os` and the staged paths come apart.
     */
    cli: { outDir?: string; arch?: string; layoutOs: HostOs };
    discovered: DiscoveredPayload;
    /**
     * THIS TARGET's runtime, as {@link resolveShipApp} resolved it — never the
     * raw `gjsify.app`.
     *
     * The TYPE is the enforcement: a caller handing the project field straight
     * through no longer compiles. That is exactly the regression this field used
     * to carry in silence, since every generator downstream reads `settings.app`.
     */
    app: 'gjs' | 'node';
    /** Build profile (`--profile`); `development` derives the `.Devel` identity. Default `default`. */
    profile?: Profile;
    /** `git describe` output, the development version's source. */
    describe?: string;
}

/** The runtime one ship target runs, and which key decided it. */
export interface ResolvedShipApp {
    /** What the launcher execs, what the package depends on, and which formats can wrap it. */
    app: 'gjs' | 'node';
    /** The config key the answer came from — named in the refusal and in the notice. */
    key: string;
    /** Whether a per-target key overrode the project default. */
    overridden: boolean;
}

/**
 * The OS keys `gjsify.ship.app` may carry — {@link HostOs}, the
 * `process.platform` spelling.
 *
 * `satisfies Record<HostOs, true>` rather than a bare list: a fourth layout
 * cannot arrive without this object failing to compile, so the accepted set
 * stays total without a second place to remember to update.
 */
const SHIP_APP_OSES = { linux: true, darwin: true, win32: true } as const satisfies Record<HostOs, true>;

/**
 * The ONE place a ship target's runtime is decided: `gjsify.app` as the DEFAULT,
 * `gjsify.ship.app.<os>` as this target's override.
 *
 * WHY IT IS PER TARGET, measured on a GTK4 application rather than derived from
 * the schema: with one field, `gjsify ship darwin` refused its formats until
 * `gjsify.app` was `"node"` — and setting it turned the LINUX `.deb`'s
 * `Depends: gjs (>= 1.86)` into `Depends: nodejs (>= 24)`, which apt refuses on
 * trixie, Ubuntu 24.04 and Ubuntu 26.04. A macOS decision made the Linux package
 * uninstallable, because every generator read the PROJECT field instead of the
 * resolved runtime of its OWN target (#1486, ADR 0024 § A22). Nothing downstream
 * reads either key; they all read `settings.app`, which is this result.
 *
 * NOT PER LAYOUT BY DEFAULT, and the first cut of the layout axis got this
 * exactly backwards. Reading ADR § 4's runtime table as a per-layout
 * REQUIREMENT refused `gjsify.app: "gjs"` for the macOS layout — the entire
 * audience of that command — while a project with no `gjsify.app` key sailed
 * through and staged a launcher naming `node` in front of a GJS bundle. § 4
 * derives the runtime a shipped artifact CARRIES, which is
 * `Layout.shippedRuntime`; what an artifact runs is what its author says, which
 * is this. So an absent override means the project field and never the layout's
 * derived answer.
 *
 * MUST NOT be fed `Config.forBuild`'s resolution, whose fallback is the HOST
 * runtime. That fallback is right for a build (`gjsify build` under Node should
 * produce a Node bundle by default) and catastrophic for a package: running this
 * command under Node would silently turn every undeclared GJS project into one
 * whose launcher execs `node`. An undeclared target is the common case for a GJS
 * app, and it means GJS.
 *
 * TWO REFUSALS, and each is here because the alternative to refusing is SILENT.
 * A `browser` or `nativescript` value has no artifact to be — no process to
 * start, an APK/IPA through another pipeline (§ 4) — and would otherwise leave
 * here as a `.deb` a stranger installs and cannot run, with no gate between here
 * and their machine; `Layout.runtimeGap` only WARNS because what it describes is
 * a staged tree rather than an artifact, and the per-FORMAT half of the question
 * is `assertFormatCanRunInterpreter`, which asks what a container can EXECUTE.
 * A key outside {@link SHIP_APP_OSES} — `windows`, the `gjsify ship <os>`
 * POSITIONAL's spelling — would resolve to nothing and leave that target on the
 * project-wide answer with every gate green, which is why the author who typed
 * it reads the result as gjsify not supporting the split at all. Both refusals
 * name the KEY that carried the value: with two keys, "this project declares" no
 * longer locates it.
 *
 * `gjsify ship --from-stage` reads neither key and needs neither: the stage
 * manifest records the RESOLVED value, so the packing host reads an answer
 * rather than a default, and `assertLauncherMatchesInterpreter` still compares
 * the staged `bin/<name>`'s own `exec` line against the dependency about to be
 * written.
 */
export function resolveShipApp(input: {
    /** `gjsify.app` as DECLARED — `undefined` when the project declares nothing. */
    project?: string;
    /** `gjsify.ship.app`, the per-layout override table. */
    perTarget?: ShipAppOptions;
    /** The layout this run assembles. */
    layoutOs: HostOs;
}): ResolvedShipApp {
    const perTarget = input.perTarget ?? {};
    // The WHOLE table, not only this run's key: a mis-keyed override is silent by
    // construction, so `gjsify ship linux` is the run that has to say `windows` is
    // not a key. Checking only the resolving key would leave the typo to be found
    // by the `gjsify ship windows` that already reads as unsupported.
    for (const os of Object.keys(perTarget)) {
        if (Object.hasOwn(SHIP_APP_OSES, os)) continue;
        throw new Error(
            `gjsify ship: \`gjsify.ship.app.${os}\` is not an OS this command assembles for. Known: ` +
                `${Object.keys(SHIP_APP_OSES).join(', ')} — the \`process.platform\` spelling, not the ` +
                "`gjsify ship <os>` positional's. A runtime under a key nothing reads leaves that target on " +
                '`gjsify.app` with nothing to say so.',
        );
    }
    const override = perTarget[input.layoutOs];
    const overridden = override !== undefined;
    const key = overridden ? `gjsify.ship.app.${input.layoutOs}` : 'gjsify.app';
    const declared = overridden ? override : input.project;
    if (declared !== undefined && declared !== 'gjs' && declared !== 'node') {
        throw new Error(
            `gjsify ship: \`${key}\` is "${declared}", and only \`gjs\` and \`node\` can be ` +
                'packaged. A browser bundle has no process to launch, and a NativeScript app ships as an APK/IPA ' +
                'through a different pipeline. ADR 0024 § 4 has the runtime-per-OS table.',
        );
    }
    return { app: declared === 'node' ? 'node' : 'gjs', key, overridden };
}

export interface ResolvedSettings {
    settings: ShipSettings;
    /** The merged metadata the renderers read. */
    metadata: AppMetadata;
    warnings: string[];
}

/** Freedesktop main category → deb `Section:` / rpm `Group:`. First match wins. */
const CATEGORY_SECTIONS: Array<[string, { section: string; group: string }]> = [
    ['Development', { section: 'devel', group: 'Development/Tools' }],
    ['Education', { section: 'education', group: 'Applications/Education' }],
    ['Game', { section: 'games', group: 'Amusements/Games' }],
    ['Graphics', { section: 'graphics', group: 'Applications/Multimedia' }],
    ['AudioVideo', { section: 'sound', group: 'Applications/Multimedia' }],
    ['Network', { section: 'net', group: 'Applications/Internet' }],
    ['Office', { section: 'text', group: 'Applications/Productivity' }],
    ['Science', { section: 'science', group: 'Applications/Engineering' }],
    ['System', { section: 'admin', group: 'Applications/System' }],
    ['Utility', { section: 'utils', group: 'Applications/System' }],
];

/**
 * `gjsify.ship.kind`, falling back to `gjsify.flatpak`'s and then to `'app'`.
 *
 * LIFTED OUT because a second caller appeared BEFORE this file runs: `ship`
 * refuses a `kind: 'cli'` project asking for a format whose container needs a
 * desktop entry, and it does that ahead of the project's build, where
 * `resolveShipSettings` has not run and its `discovered` input does not exist
 * yet. The fallback chain is `{ ...flatpak, ...definedOnly(ship) }`'s for exactly
 * this key, and a second spelling of it is the kind that stays right until
 * somebody changes the first one — here with the artifact-shaped consequence that
 * a project would be refused before the build for a `kind` the stage then
 * resolves differently.
 */
export function resolveShipKind(ship: ConfigDataShip, flatpak: ConfigDataFlatpak): 'app' | 'cli' {
    return ship.kind ?? flatpak.kind ?? 'app';
}

export function resolveShipSettings(input: SettingsInput): ResolvedSettings {
    const warnings: string[] = [];
    const { pkg, ship, flatpak, discovered } = input;

    // Both blocks extend AppMetadata, so `gjsify.ship` overriding
    // `gjsify.flatpak` key-by-key is exactly the fallback ADR 0024 § 8 asks
    // for. The non-metadata keys each block carries ride along unread.
    const metadata: AppMetadata = { ...flatpak, ...definedOnly(ship) };

    // A type this package DEFINES is also a type it handles. Folding it into `provides.mimetypes`
    // here means the desktop entry and the metainfo need no knowledge of `mimeTypes` at all: they
    // already render `MimeType=` (with the `%f` field code) and `<mediatype>` from that one field.
    // Doing it the other way — leaving the two lists independent — makes "defined but not handled"
    // a state you can reach by omission, and that state installs cleanly and does nothing.
    const mimeTypes = ship.mimeTypes ?? [];
    if (mimeTypes.length > 0) {
        validateMimeTypes(mimeTypes);
        const handled = new Set([...(metadata.provides?.mimetypes ?? []), ...mimeTypes.map((m) => m.type)]);
        metadata.provides = { ...metadata.provides, mimetypes: [...handled] };
    }

    const binaryName = ship.binaryName ?? deriveBinaryName(pkg.name);
    const baseAppId = ship.appId ?? flatpak.appId ?? reverseDnsOrThrow(pkg.name, binaryName);
    const baseName = metadata.name ?? titleCase(binaryName);
    // Through the shared resolver, so the PRE-BUILD gate and this function cannot
    // answer "is this a GUI application" differently — see {@link resolveShipKind}.
    const kind = resolveShipKind(ship, flatpak);
    // NOT resolved here: `resolveShipApp` already did, before the format list was
    // decided from it. A second defaulting rule in this function would be the
    // second path those two answers could come apart on.
    const app = input.app;

    const rawVersion = ship.version ?? pkg.version;
    if (!rawVersion) {
        throw new Error('gjsify ship: no version — set `version` in package.json or `gjsify.ship.version`.');
    }
    // The development profile is a second app: `<id>.Devel`, `<name> (Dev)`, git describe in the
    // version. Derived HERE so every renderer and packer below reads one identity.
    const profile = input.profile ?? 'default';
    const {
        appId,
        name,
        version: identityVersion,
    } = deriveIdentity({ appId: baseAppId, name: baseName, version: rawVersion }, profile, input.describe);
    if (profile === 'development') metadata.name = name;
    const normalised = normaliseVersion(identityVersion);
    warnings.push(...normalised.warnings);

    const license = metadata.license?.project ?? pkg.license;
    if (!license) {
        throw new Error(
            'gjsify ship: no licence — set `license` in package.json (an SPDX id, e.g. "MIT") ' +
                'or `gjsify.ship.license.project`. Both deb and rpm carry it as a required field.',
        );
    }
    // Written BACK, not read twice: the packers read `settings.license` and the AppStream
    // renderers read `metadata.license.project`, so resolving the `package.json#license`
    // fallback into the first alone left `<project_license>` empty in the staged metainfo
    // and warned about a field the project had answered. The returned metadata is what every
    // renderer reads, so this is where the one answer has to land.
    metadata.license = { ...metadata.license, project: license };

    const maintainer = ship.maintainer ?? formatAuthor(pkg.author) ?? formatDeveloper(metadata);
    if (!maintainer) {
        throw new Error(
            'gjsify ship: no maintainer — set `author` in package.json ("Name <you@example.com>"), ' +
                '`gjsify.ship.maintainer`, or `gjsify.ship.developer`. dpkg refuses a package without one.',
        );
    }

    const summary = metadata.summary ?? pkg.description ?? name;
    const description = descriptionParagraphs(metadata.description) ?? [summary];
    const sections = sectionsFor(metadata.categories);

    if (kind === 'app' && discovered.iconFiles.length === 0) {
        warnings.push(
            `gjsify ship: no icon found — the installed app will show a placeholder in menus on Linux, the ` +
                'Flatpak will carry no catalogue icon for an app store to show, and the darwin and windows ' +
                'layouts refuse to stage without one. Point `gjsify.ship.icon` at an SVG (or a directory of ' +
                'sized PNGs).',
        );
    }

    // Resolved here rather than in the packer, because the packer may run on a
    // host with no `package.json` at all (ADR 0024 § A2) — and because the
    // finish-args default depends on `kind`, which is a project fact.
    const flatpakSettings = resolveShipFlatpakSettings({ ship, flatpak, kind, appId });
    warnings.push(...flatpakSettings.warnings);

    // `gjsify.ship.nestedBundles`/`helperExecutables` describe what the DARWIN
    // `.app` carries — on any other layout they are IGNORED, with one combined
    // notice (ADR 0024 amendment, 2026-11-06, beifahrer#203), never refused: a
    // project with a Mac extension must still be able to ship for Linux and
    // Windows. Shape is still validated on every layout inside each resolver.
    const nestedBundlesResolved = resolveShipNestedBundles({
        declared: ship.nestedBundles,
        projectDir: input.projectDir,
        layoutOs: input.cli.layoutOs,
    });
    const helperExecutablesResolved = resolveShipHelperExecutables({
        declared: ship.helperExecutables,
        projectDir: input.projectDir,
        layoutOs: input.cli.layoutOs,
    });
    const mainExecutableResolved = resolveShipMainExecutable({
        declared: ship.mainExecutable,
        projectDir: input.projectDir,
        layoutOs: input.cli.layoutOs,
    });
    if (input.cli.layoutOs !== 'darwin') {
        const ignored = [
            ...(Array.isArray(ship.nestedBundles) && ship.nestedBundles.length > 0 ? ['nestedBundles'] : []),
            ...(Array.isArray(ship.helperExecutables) && ship.helperExecutables.length > 0
                ? ['helperExecutables']
                : []),
            ...(ship.mainExecutable !== undefined ? ['mainExecutable'] : []),
        ];
        if (ignored.length > 0) {
            warnings.push(
                `gjsify ship: ${ignored.join('/')} apply to darwin only — not staged for ${input.cli.layoutOs}`,
            );
        }
    }

    const settings: ShipSettings = {
        projectDir: input.projectDir,
        appId,
        name,
        binaryName,
        version: normalised.version,
        release: assertRelease(ship.release ?? '1'),
        maintainer,
        summary,
        description,
        license,
        licenseFile: discovered.licenseFile,
        changelogFile: discovered.changelogFile,
        homepage: metadata.homepageUrl ?? pkg.homepage,
        section: ship.section ?? sections.section,
        group: ship.group ?? sections.group,
        kind,
        mimeTypes,
        extraDepends: { deb: ship.depends?.deb ?? [], rpm: ship.depends?.rpm ?? [], apk: ship.depends?.apk ?? [] },
        typelibPackages: Object.fromEntries(
            Object.entries(ship.typelibPackages ?? {}).map(([ns, row]) => [ns, { ...row, apk: row.apk ?? '' }]),
        ),
        bundlePath: discovered.bundlePath,
        bundleDir: discovered.bundleDir,
        iconFiles: discovered.iconFiles,
        schemaFiles: discovered.schemaFiles,
        typelibFiles: discovered.typelibFiles,
        ...(ship.giCompanions === undefined ? {} : { giCompanions: ship.giCompanions }),
        formatFiles: discovered.formatFiles,
        localeFiles: discovered.localeFiles,
        fontFiles: discovered.fontFiles,
        extraFiles: discovered.extraFiles,
        extraExecutables: discovered.extraExecutables,
        execArgs: ship.execArgs ?? [],
        desktopExecArgs: ship.desktopExecArgs ?? [],
        executables: resolveShipExecutables({
            declared: ship.executables,
            binaryName,
            projectDir: input.projectDir,
            bundleDir: discovered.bundleDir,
        }),
        nestedBundles: nestedBundlesResolved,
        helperExecutables: helperExecutablesResolved,
        ...(mainExecutableResolved === undefined
            ? {}
            : { mainExecutableSource: mainExecutableResolved, hasMainExecutable: true }),
        outDir: input.cli.outDir ?? ship.outDir ?? 'ship',
        arch: input.cli.arch ?? process.arch,
        app,
        layoutOs: input.cli.layoutOs,
        minGjsVersion: ship.minGjsVersion ?? DEFAULT_GJS_FLOOR,
        minNodeVersion: ship.minNodeVersion ?? DEFAULT_NODE_FLOOR,
        flatpak: flatpakSettings.settings,
        ...(ship.snap?.plugs === undefined || ship.snap.plugs.length === 0 ? {} : { snapPlugs: ship.snap.plugs }),
    };

    return { settings, metadata, warnings };
}

/** A command name is a file name on every layout and a command a person types. */
const EXECUTABLE_NAME = /^[a-z0-9][a-z0-9._+-]*$/;

/**
 * `gjsify.ship.executables` → the further launchers of one package.
 *
 * REFUSED rather than normalised, for each rule: a name collision between two entries
 * is one launcher silently replacing the other (`placeStage` would catch the Linux
 * case and miss a Windows `Foo.cmd`/`foo.cmd` pair on a case-insensitive disk), an
 * entry outside the bundle directory is a file the stage does not carry, and a name
 * with a path separator or a space escapes `bin/`. All three install cleanly and
 * start nothing, which is the class this command is built against.
 */
export function resolveShipExecutables(input: {
    declared: unknown;
    binaryName: string;
    projectDir: string;
    bundleDir: string;
}): ShipExecutable[] {
    const { declared } = input;
    if (declared === undefined) return [];
    if (!Array.isArray(declared)) {
        throw new Error(
            'gjsify ship: `gjsify.ship.executables` must be a list of `{ "name", "entry", "gui"? }` objects.',
        );
    }
    const seen = new Set<string>([input.binaryName]);
    return declared.map((row: unknown, index): ShipExecutable => {
        const at = `gjsify.ship.executables[${index}]`;
        if (typeof row !== 'object' || row === null || Array.isArray(row)) {
            throw new Error(`gjsify ship: \`${at}\` must be an object with \`name\` and \`entry\`.`);
        }
        const { name, entry, gui, ...unknown } = row as Record<string, unknown>;
        const stray = Object.keys(unknown);
        if (stray.length > 0) {
            throw new Error(`gjsify ship: \`${at}\` has unknown key(s) ${stray.join(', ')}; known: name, entry, gui.`);
        }
        if (typeof name !== 'string' || !EXECUTABLE_NAME.test(name)) {
            throw new Error(
                `gjsify ship: \`${at}.name\` must match ${EXECUTABLE_NAME} — it becomes \`bin/<name>\`, ` +
                    `\`Contents/MacOS/<name>\` and \`<name>.cmd\`, so it is lower-case with no path separator or space.`,
            );
        }
        if (seen.has(name)) {
            throw new Error(
                `gjsify ship: \`${at}.name\` "${name}" is already taken — by the package's own \`binaryName\` ` +
                    'or by an earlier entry. Two launchers cannot share one file name.',
            );
        }
        seen.add(name);
        if (typeof entry !== 'string' || entry === '') {
            throw new Error(`gjsify ship: \`${at}.entry\` must be the project-relative path of a built bundle.`);
        }
        if (gui !== undefined && typeof gui !== 'boolean') {
            throw new Error(`gjsify ship: \`${at}.gui\` must be a boolean.`);
        }
        const abs = isAbsolute(entry) ? entry : resolve(input.projectDir, entry);
        const rel = relative(input.bundleDir, abs);
        if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
            throw new Error(
                `gjsify ship: \`${at}.entry\` ${entry} is outside ${input.bundleDir}, the directory \`gjsify.main\` ` +
                    'lives in — only that directory is staged, so the launcher would point at a file the package ' +
                    'does not carry. Build the entries into one directory.',
            );
        }
        return { name, entry: rel.split(sep).join(posix.sep), gui: gui === true };
    });
}

/** A `Contents/PlugIns` or `Contents/Helpers` leaf: no path separator, no NUL, not empty. */
function assertUsableBundleLeaf(name: string, at: string, under: string): string {
    if (
        name === '' ||
        name === '.' ||
        name === '..' ||
        name.includes('/') ||
        name.includes('\\') ||
        name.includes('\u0000')
    ) {
        throw new Error(
            `gjsify ship: \`${at}.name\` "${name}" is not usable as a leaf under \`${under}\` — empty and ` +
                '".", "..", and anything containing "/", "\\" or a NUL byte are refused.',
        );
    }
    return name;
}

/**
 * `gjsify.ship.nestedBundles` → the further bundles the darwin container embeds
 * under `Contents/PlugIns/` — e.g. a Safari Web Extension `.appex`.
 *
 * Darwin-only in EFFECT, not in form (ADR 0024 amendment, 2026-11-06,
 * beifahrer#203): the declaration describes what the darwin `.app` carries and
 * is not an error on another layout, so a non-empty list on `linux`/`windows`
 * resolves to `[]` rather than throwing — a project with a Mac extension must
 * still ship for Linux and Windows. The SHAPE check (schema, leaf names, `..`,
 * duplicates, unknown keys) still runs on every layout, so a typo is caught on
 * a Linux build too; only the SOURCE's existence is darwin-only, because a
 * Linux runner never built the `.appex` to check. The caller
 * ({@link resolveShipSettings}) prints the one-line notice this silence needs.
 */
export function resolveShipNestedBundles(input: {
    declared: unknown;
    projectDir: string;
    layoutOs: HostOs;
}): ShipNestedBundle[] {
    const { declared } = input;
    if (declared === undefined) return [];
    if (!Array.isArray(declared)) {
        throw new Error(
            'gjsify ship: `gjsify.ship.nestedBundles` must be a list of `{ "source", "name", "entitlements"? }` ' +
                'objects.',
        );
    }
    const seen = new Set<string>();
    const resolved = declared.map((row: unknown, index): ShipNestedBundle => {
        const at = `gjsify.ship.nestedBundles[${index}]`;
        if (typeof row !== 'object' || row === null || Array.isArray(row)) {
            throw new Error(`gjsify ship: \`${at}\` must be an object with \`source\` and \`name\`.`);
        }
        const { source, name, entitlements, ...unknown } = row as Record<string, unknown>;
        const stray = Object.keys(unknown);
        if (stray.length > 0) {
            throw new Error(
                `gjsify ship: \`${at}\` has unknown key(s) ${stray.join(', ')}; known: source, name, entitlements.`,
            );
        }
        if (typeof source !== 'string' || source === '') {
            throw new Error(`gjsify ship: \`${at}.source\` must be the project-relative directory of a built bundle.`);
        }
        if (typeof name !== 'string') {
            throw new Error(`gjsify ship: \`${at}.name\` must be a string — the leaf under \`Contents/PlugIns/\`.`);
        }
        assertUsableBundleLeaf(name, at, 'Contents/PlugIns');
        if (seen.has(name)) {
            throw new Error(`gjsify ship: \`${at}.name\` "${name}" is already taken by an earlier nested bundle.`);
        }
        seen.add(name);
        const abs = isAbsolute(source) ? source : resolve(input.projectDir, source);
        // Existence is checked for darwin alone: on linux/windows this bundle is
        // ignored outright (see below), and a CI runner assembling those layouts
        // never built the `.appex` in the first place.
        if (input.layoutOs === 'darwin' && !existsSync(abs)) {
            throw new Error(`gjsify ship: \`${at}.source\` ${source} does not exist.`);
        }
        if (entitlements !== undefined && !Array.isArray(entitlements)) {
            throw new Error(`gjsify ship: \`${at}.entitlements\` must be a list of strings.`);
        }
        return {
            source: abs,
            name,
            entitlements: (entitlements ?? []).map((key: unknown, keyIndex: number) => {
                if (typeof key !== 'string') {
                    throw new Error(`gjsify ship: \`${at}.entitlements[${keyIndex}]\` must be a string.`);
                }
                return key;
            }),
        };
    });
    return input.layoutOs === 'darwin' ? resolved : [];
}

/**
 * `gjsify.ship.helperExecutables` → prebuilt executables staged into
 * `Contents/Helpers/` beside the carried interpreter — e.g. a small Swift
 * helper with no GI binding. Darwin-only in EFFECT, not in form — same reason
 * and same split (shape always, source existence darwin-only) as
 * {@link resolveShipNestedBundles}.
 */
export function resolveShipHelperExecutables(input: {
    declared: unknown;
    projectDir: string;
    layoutOs: HostOs;
}): ShipHelperExecutable[] {
    const { declared } = input;
    if (declared === undefined) return [];
    if (!Array.isArray(declared)) {
        throw new Error(
            'gjsify ship: `gjsify.ship.helperExecutables` must be a list of `{ "source", "name", ' +
                '"entitlements"? }` objects.',
        );
    }
    const seen = new Set<string>();
    const resolved = declared.map((row: unknown, index): ShipHelperExecutable => {
        const at = `gjsify.ship.helperExecutables[${index}]`;
        if (typeof row !== 'object' || row === null || Array.isArray(row)) {
            throw new Error(`gjsify ship: \`${at}\` must be an object with \`source\` and \`name\`.`);
        }
        const { source, name, entitlements, ...unknown } = row as Record<string, unknown>;
        const stray = Object.keys(unknown);
        if (stray.length > 0) {
            throw new Error(
                `gjsify ship: \`${at}\` has unknown key(s) ${stray.join(', ')}; known: source, name, entitlements.`,
            );
        }
        if (typeof source !== 'string' || source === '') {
            throw new Error(
                `gjsify ship: \`${at}.source\` must be the project-relative path of a prebuilt executable.`,
            );
        }
        if (typeof name !== 'string') {
            throw new Error(`gjsify ship: \`${at}.name\` must be a string — the leaf under \`Contents/Helpers/\`.`);
        }
        assertUsableBundleLeaf(name, at, 'Contents/Helpers');
        if (seen.has(name)) {
            throw new Error(`gjsify ship: \`${at}.name\` "${name}" is already taken by an earlier helper executable.`);
        }
        seen.add(name);
        const abs = isAbsolute(source) ? source : resolve(input.projectDir, source);
        // Existence is checked for darwin alone — on linux/windows this helper is
        // ignored outright (see below), and a CI runner assembling those layouts
        // never built it in the first place.
        if (input.layoutOs === 'darwin' && !existsSync(abs)) {
            throw new Error(`gjsify ship: \`${at}.source\` ${source} does not exist.`);
        }
        if (entitlements !== undefined && !Array.isArray(entitlements)) {
            throw new Error(`gjsify ship: \`${at}.entitlements\` must be a list of strings.`);
        }
        return {
            source: abs,
            name,
            entitlements: (entitlements ?? []).map((key: unknown, keyIndex: number) => {
                if (typeof key !== 'string') {
                    throw new Error(`gjsify ship: \`${at}.entitlements[${keyIndex}]\` must be a string.`);
                }
                return key;
            }),
        };
    });
    return input.layoutOs === 'darwin' ? resolved : [];
}

/**
 * `gjsify.ship.mainExecutable` → the app's own prebuilt Mach-O, staged as the
 * `.app`'s `CFBundleExecutable`. Needed because macOS 27's
 * `SFSafariExtensionManager` resolves the host app record only for the process
 * whose executable IS `CFBundleExecutable` (ADR 0024 amendment). Same split as
 * {@link resolveShipHelperExecutables}: shape on every host, existence and the
 * Mach-O check on darwin only; ignored (`undefined`) elsewhere.
 */
export function resolveShipMainExecutable(input: {
    declared: unknown;
    projectDir: string;
    layoutOs: HostOs;
}): string | undefined {
    const { declared } = input;
    if (declared === undefined) return undefined;
    if (typeof declared !== 'object' || declared === null || Array.isArray(declared)) {
        throw new Error('gjsify ship: `gjsify.ship.mainExecutable` must be an object `{ "source" }`.');
    }
    const { source, ...unknown } = declared as Record<string, unknown>;
    const stray = Object.keys(unknown);
    if (stray.length > 0) {
        throw new Error(
            `gjsify ship: \`gjsify.ship.mainExecutable\` has unknown key(s) ${stray.join(', ')}; known: source.`,
        );
    }
    if (typeof source !== 'string' || source === '') {
        throw new Error(
            'gjsify ship: `gjsify.ship.mainExecutable.source` must be the project-relative path of a prebuilt Mach-O executable.',
        );
    }
    if (input.layoutOs !== 'darwin') return undefined;
    const abs = isAbsolute(source) ? source : resolve(input.projectDir, source);
    if (!existsSync(abs) || !statSync(abs).isFile()) {
        throw new Error(
            `gjsify ship: \`gjsify.ship.mainExecutable.source\` ${source} does not exist or is not a file.`,
        );
    }
    const head = Buffer.alloc(4);
    const fd = openSync(abs, 'r');
    try {
        readSync(fd, head, 0, 4, 0);
    } finally {
        closeSync(fd);
    }
    if (classifyBinary(head) !== 'macho') {
        throw new Error(
            `gjsify ship: \`gjsify.ship.mainExecutable.source\` ${source} is not a Mach-O binary (thin or universal). ` +
                'macOS resolves the host app record only for a native main executable, and the Mac App Store refuses a script; ' +
                'the generated launcher is staged as `Contents/Resources/<binaryName>-launcher`.',
        );
    }
    return abs;
}

/** The entry one ship target installs, which key named it, and what it must NOT carry. */
export interface ResolvedShipBundle {
    /** The declared path as written — project-relative or absolute. */
    declared?: string;
    /** The config key the answer came from — named in the refusal and in the notice. */
    key: string;
    /** Whether a per-target key overrode the project default. */
    overridden: boolean;
    /**
     * The entries OTHER targets declared, as written.
     *
     * Not decoration: `discoverPayload` stages the whole directory the entry
     * lives in, so a project that keeps `dist/app.gjs.mjs` beside
     * `dist/app.node.mjs` ships both to both targets. One of them is a bundle
     * that target's interpreter cannot load, in an artifact advertising that it
     * can — and on macOS it is inside the signed bundle.
     */
    foreign: string[];
}

/**
 * The ONE place a ship target's ENTRY is decided — {@link resolveShipApp}'s twin.
 *
 * The two are twins because they answer one question between them, and #1545 is
 * what answering only half of it costs: `gjsify.ship.app.darwin: "node"` moved
 * the launcher to `node` while the payload stayed `gjsify.main`, which for a
 * project whose primary target is Linux is its `--app gjs` bundle. Both keys
 * were honoured, they contradicted each other, and the `.app` died on its first
 * import with the only line of output on the subject reading as confirmation.
 *
 * A DECLARATION rather than a derivation, and both alternatives were considered
 * where the issue raised them. Deriving the entry from the runtime by filename
 * convention (`app.node.mjs` beside `app.gjs.mjs`) is a heuristic on an output
 * name the project owns — the same guess `tests/e2e/ship`'s fixture exists to
 * refuse. Having ship invoke `gjsify build --app <runtime>` itself cannot work
 * for the phase that needs it most: `--from-stage` packs on a host with no
 * project, no bundler and no sources (ADR 0024 § A2).
 *
 * Fall-through, not requirement: a target with no key keeps `gjsify.main`, so
 * every single-host project is unaffected and nothing new is mandatory.
 */
export function resolveShipBundle(input: {
    pkg: ShipPackageManifest;
    ship: ConfigDataShip;
    layoutOs: HostOs;
}): ResolvedShipBundle {
    const declaredTable = input.ship.bundle;
    const perTarget: ShipBundleOptions =
        typeof declaredTable === 'object' && declaredTable !== null ? declaredTable : {};
    // The WHOLE table, for the reason `resolveShipApp` gives: a mis-keyed
    // override is silent by construction, so the run that must report `windows`
    // is the one assembling some OTHER layout.
    for (const os of Object.keys(perTarget)) {
        if (Object.hasOwn(SHIP_APP_OSES, os)) continue;
        throw new Error(
            `gjsify ship: \`gjsify.ship.bundle.${os}\` is not an OS this command assembles for. Known: ` +
                `${Object.keys(SHIP_APP_OSES).join(', ')} — the \`process.platform\` spelling, not the ` +
                "`gjsify ship <os>` positional's. An entry under a key nothing reads leaves that target on " +
                '`gjsify.main` with nothing to say so.',
        );
    }
    const projectWide = typeof declaredTable === 'string' ? declaredTable : undefined;
    const fallback = input.pkg.gjsify?.main ?? input.pkg.main;
    const entryFor = (os: HostOs): string | undefined => perTarget[os] ?? projectWide ?? fallback;
    const override = perTarget[input.layoutOs];
    const declared = entryFor(input.layoutOs);
    const key =
        override !== undefined
            ? `gjsify.ship.bundle.${input.layoutOs}`
            : projectWide !== undefined
              ? 'gjsify.ship.bundle'
              : input.pkg.gjsify?.main !== undefined
                ? 'gjsify.main'
                : 'main';
    // RESOLVED per OS, not read off the table — because the entry another target
    // ships is as often the FALL-THROUGH as it is a declared one, and that is
    // #1545's own project shape: `main` is the GJS bundle, only darwin declares
    // its own, and reading the table alone leaves the GJS bundle sitting inside
    // the signed `.app` with nothing to name it. When nothing is keyed per OS
    // every target resolves the same entry and this set is empty by construction.
    const foreign = [
        ...new Set(
            (Object.keys(SHIP_APP_OSES) as HostOs[])
                .filter((os) => os !== input.layoutOs)
                .map(entryFor)
                .filter((entry): entry is string => entry !== undefined && entry !== declared),
        ),
    ];
    return { declared, key, overridden: override !== undefined, foreign };
}

/** npm package name → a package/binary name both dpkg and rpm accept. */
export function deriveBinaryName(pkgName: string | undefined): string {
    if (!pkgName) {
        throw new Error('gjsify ship: no package name — set `name` in package.json or `gjsify.ship.binaryName`.');
    }
    const unscoped = pkgName.includes('/') ? (pkgName.split('/').pop() as string) : pkgName;
    const candidate = unscoped
        .toLowerCase()
        .replace(/[^a-z\d+.-]+/g, '-')
        .replace(/^-+|-+$/g, '');
    // dpkg: at least two characters, starts alphanumeric, then [a-z0-9+.-].
    // rpm is looser, so satisfying dpkg satisfies both.
    if (!/^[a-z\d][a-z\d+.-]+$/.test(candidate)) {
        throw new Error(
            `gjsify ship: cannot derive a package name from "${pkgName}" (got "${candidate}"). ` +
                'Set `gjsify.ship.binaryName` to something matching `[a-z0-9][a-z0-9+.-]+`.',
        );
    }
    return candidate;
}

function reverseDnsOrThrow(pkgName: string | undefined, binaryName: string): string {
    if (pkgName && /^[A-Za-z][\w-]*(\.[A-Za-z][\w-]*){2,}$/.test(pkgName)) return pkgName;
    throw new Error(
        `gjsify ship: no application id. Set \`gjsify.ship.appId\` (or \`gjsify.flatpak.appId\`) to a ` +
            `reverse-DNS id such as "io.github.you.${titleCase(binaryName).replace(/\s+/g, '')}". ` +
            'It names the desktop entry, the AppStream component and the installed icon, so it cannot be guessed.',
    );
}

function definedOnly<T extends object>(value: T): Partial<T> {
    return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}

function titleCase(value: string): string {
    return value
        .split(/[-_.]+/)
        .filter((part) => part.length > 0)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');
}

function sectionsFor(categories: readonly string[] | undefined): { section: string; group: string } {
    for (const [category, mapped] of CATEGORY_SECTIONS) {
        if (categories?.includes(category)) return mapped;
    }
    return { section: 'misc', group: 'Applications/System' };
}

function formatAuthor(author: ShipPackageManifest['author']): string | undefined {
    if (typeof author === 'string') {
        // npm's shorthand is `Name <email> (url)`; the url has no place in
        // either package format's maintainer field.
        return author.replace(/\s*\([^)]*\)\s*$/, '').trim() || undefined;
    }
    if (author?.name) return author.email ? `${author.name} <${author.email}>` : author.name;
    return undefined;
}

function formatDeveloper(metadata: AppMetadata): string | undefined {
    const developer = metadata.developer;
    if (!developer?.name) return undefined;
    return developer.email ? `${developer.name} <${developer.email}>` : developer.name;
}

/** AppStream description (string or blocks) → plain paragraphs for deb/rpm. */
export function descriptionParagraphs(
    description: string | Array<DescriptionBlock | string> | undefined,
): string[] | undefined {
    if (description === undefined) return undefined;
    if (typeof description === 'string') {
        const paragraphs = description
            .trim()
            .split(/\n\n+/)
            .map((p) => p.trim().replace(/\s+/g, ' '))
            .filter((p) => p.length > 0);
        return paragraphs.length > 0 ? paragraphs : undefined;
    }
    const out: string[] = [];
    for (const block of description) {
        // A plain string in the array is what a person writes when they mean one paragraph, and it
        // used to reach `'p' in block` and throw a bare TypeError — "cannot use 'in' operator to
        // search for \"p\" in \"Bauplaner rechnet…\"", which names neither the field nor the fix.
        // Accepting it is unambiguous: the AppStream blocks are objects, so a string can only mean
        // a paragraph.
        if (typeof block === 'string') {
            const text = block.trim().replace(/\s+/g, ' ');
            if (text) out.push(text);
        } else if ('p' in block) {
            out.push(block.p.trim().replace(/\s+/g, ' '));
        } else {
            for (const item of block.ul) {
                out.push(`* ${(typeof item === 'string' ? item : item.item).trim().replace(/\s+/g, ' ')}`);
            }
        }
    }
    return out.length > 0 ? out : undefined;
}

/** `LICENSE`, `LICENSE.md`, … — the names a licence file actually has. */
export const LICENSE_FILE_NAMES = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'COPYING', 'COPYING.md'] as const;

/** `CHANGELOG.md`, … — the names a project's own changelog actually has. */
export const CHANGELOG_FILE_NAMES = ['CHANGELOG.md', 'CHANGELOG', 'CHANGELOG.txt', 'NEWS.md', 'NEWS'] as const;

/** The bundle's own basename, used as the launcher's exec target. */
export function bundleEntryName(bundlePath: string): string {
    return basename(bundlePath);
}
