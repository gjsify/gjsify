// `--app nativescript` Rolldown configuration factory.
//
// NativeScript builds target the V8 engine bundled into the NS Android (JNI)
// and iOS (Objective-C bridge) runtimes. Both runtimes have aligned V8
// versions since NS 8.5 (V8 10.3.22+) and ship full ES2024 surface, so the
// transform target is `esnext`.
//
// Native bridges (`java.*`, `android.*`, `androidx.*`, `kotlin.*`, `NS*`,
// `UI*`, `CG*`, `NSObject`, etc.) are exposed as GLOBAL identifiers by the
// NativeScript runtime at load time — like GJS's `imports.gi.*`, but ambient
// rather than module-namespaced. They are NOT aliased and NOT externalized;
// any value reference resolves at runtime against the host globals.
//
// `@girs/*` and `gi://*` imports are silenced via `gjsImportsEmptyPlugin` —
// they appear transitively through `@gjsify/unit` and similar packages with
// GJS-specific code paths that never execute on NS. `--gi-renderer` (ADR 0034
// stage 9) opts out of that for `gi://Adw` / `gi://Gtk`, answering them from
// `@gjsify/adwaita-nativescript` and carving `@girs/*` out of the empty redirect.
//
// Bare Node specifiers + their `node:*` prefix variants are routed to
// `@gjsify/<X>` via the curated `ALIASES_NODE_FOR_NATIVESCRIPT` table. Unlike
// the browser table, this one is NOT passed through `withDerivedSlotRouting`:
// slot routing would only change 4 of its 122 entries and all four are
// regressions — `fs`/`fs/promises` (+ their `node:` forms) deliberately point
// at `@gjsify/native-fs-bridge`, which declares `nativescript: "native"` in the
// "this package IS the native implementation" sense and therefore promises a
// `globals.mjs` it does not ship. The slot vocabulary's `native` means "the
// RUNTIME provides this, use its value", so the bridge packages are
// mis-declared; that is tracked in status/open-todos/README.md and must be settled
// before this table is composed.
//
// Derived `@gjsify/<X>` entries are merged into the map below, so an import by
// PACKAGE NAME still routes per its declared slot in a single hop.
//
// No `cssAsStringPlugin` (NativeScript ships its own CSS pipeline as part
// of `@nativescript/core`). `blueprintPlugin` IS here: a bare `.blp` import
// still compiles to GtkBuilder XML that nothing on this target reads, but
// `./x.blp?shared-tree` projects the same file into the node shape
// `@gjsify/adwaita-nativescript`'s `build` consumes.

import { aliasPlugin } from '../plugins/alias.js';
import blueprintPlugin from '@gjsify/vite-plugin-blueprint';
import type { RolldownOptions, RolldownPluginOption } from 'rolldown';

import { deepkitPlugin } from '@gjsify/rolldown-plugin-deepkit';
import { ALIASES_NODE_FOR_NATIVESCRIPT, GI_RENDERERS, getDerivedAliasesSync } from '@gjsify/resolve-npm';

import type { PluginOptions } from '../types/plugin-options.js';
import { wrapInputWithSideEffects } from '../utils/entry-wrapper.js';
import { resolveShim } from '../utils/resolve-shim.js';
import { globToEntryPoints } from '../utils/entry-points.js';
import { gjsImportsEmptyPlugin } from '../plugins/gjs-imports-empty.js';
import { giRendererPlugin } from '../plugins/gi-renderer.js';
import { giOptionalAbsentPlugin } from '../plugins/gi-optional.js';
import { giRealPlugin } from '../plugins/gi-real.js';
import { nativescriptLocalePlugin } from '../plugins/nativescript-locale.js';
import { blueprintTemplateExit } from '../utils/blueprint-template-exit.js';
import {
    platformResolvePlugin,
    nativescriptSuffixChain,
    detectNativescriptPlatform,
    nativescriptPlatformDefines,
} from '../plugins/platform-resolve.js';
import { unresolvedWorkspaceImportPlugin } from '../plugins/unresolved-workspace-import.js';
import { GSCHEMA_REGISTER, gschemaPlugin } from '../plugins/gschema.js';
import { gresourcePlugin } from '../plugins/gresource.js';
import { implicitGlobalAssignPlugin } from '../plugins/implicit-global-assign.js';
import { asyncContextAwaitPlugin } from '../plugins/async-context-await.js';

export interface NativescriptBuildConfig {
    /** Transforms that must see the ORIGINAL source; composed before the caller's plugins. */
    prePlugins: RolldownPluginOption[];
    options: RolldownOptions;
    plugins: RolldownPluginOption[];
}

export interface NativescriptFactoryInput {
    input?: RolldownOptions['input'];
    output: { file?: string; dir?: string };
    userExternal?: string[];
    userAliases?: Record<string, string>;
    pluginOptions: PluginOptions;
}

// Never bundled: an app works only with the ONE core instance the runtime boots, and what
// this target emits is an ENTRY the NS bundler resolves it for. An optional peer absent from
// the workspace install, it was not resolvable either — every UI-widget bridge failed to build.
const NATIVESCRIPT_CORE = /^@nativescript\/core(?:\/|$)/;

export const NATIVESCRIPT_CORE_EXTERNAL_PLUGIN = 'gjsify-nativescript-core-external';

/**
 * Externalize `@nativescript/core` and its subpaths as a resolveId hook rather than as a RegExp
 * in `external`. The native rolldown engine — which is what the GJS-hosted `gjsify` CLI uses, so
 * every `gjsify build --app nativescript` outside a Node host — accepts only exact strings there
 * and FAILS THE BUILD on a RegExp: "`external` entries must be exact string names under the
 * native rolldown engine". A subpath set cannot be enumerated, and dropping the subpath arm would
 * bundle a second core instance, so the hook is the only shape that holds on both engines.
 */
const nativescriptCoreExternalPlugin = (): RolldownPluginOption => ({
    name: NATIVESCRIPT_CORE_EXTERNAL_PLUGIN,
    resolveId: (id: string) => (NATIVESCRIPT_CORE.test(id) ? { id, external: true } : null),
});

/**
 * The module that installs the globals NativeScript's runtime lacks (the list is in
 * the shim). Both `--app nativescript` paths evaluate it first:
 * a free-identifier scan of the app would miss a global only a dependency in
 * `node_modules` uses, and there is no runtime to fall back on once it is missing.
 */
export function resolveNativescriptGlobalsShim(): string {
    return resolveShim('nativescript-globals');
}

export const setupForNativescript = async (input: NativescriptFactoryInput): Promise<NativescriptBuildConfig> => {
    const userExternal = input.userExternal ?? [];
    // Only the caller's EXACT names go to the engine; the core subpath set is a hook (see
    // `nativescriptCoreExternalPlugin`). `isExternal` still has to know about both, or the
    // unresolved-workspace guard would report a `@nativescript/core/x` the build externalizes.
    const isExternal = (id: string): boolean =>
        userExternal.some((entry) => entry === id) || NATIVESCRIPT_CORE.test(id);

    const exclude = input.pluginOptions.exclude ?? [];
    const entryPoints = await globToEntryPoints(input.input, exclude);
    // The arm is composed only when asked for. `config.ts` already refuses the flag
    // on a target with no row, so an undefined row here means the flag was not passed.
    const giRenderer = input.pluginOptions.giRenderer ? GI_RENDERERS['nativescript'] : undefined;

    // Target platform — discovered from the env NS' CLI sets when it spawns a
    // bundler (else `undefined` → `.native`-only resolution + neutral defines).
    // `gjsify build` is a production bundler, so `__DEV__` is `false` here.
    const platform = detectNativescriptPlatform();

    // Bare Node-builtin + `node:*` prefix aliases — both forms route to the
    // same `@gjsify/<X>` target. Generated deterministically from
    // `ALIASES_NODE_FOR_NATIVESCRIPT` so a single source-of-truth in
    // `@gjsify/resolve-npm` drives every NS-app build (no per-target
    // hand-curation drift).
    const nodePrefixAliases: Record<string, string> = {};
    for (const [bare, target] of Object.entries(ALIASES_NODE_FOR_NATIVESCRIPT)) {
        nodePrefixAliases[bare] = target;
        nodePrefixAliases[`node:${bare}`] = target;
    }

    // Legacy / per-target overrides — kept as a separate Record so future
    // mobile-specific shims (e.g. an NS-equivalent of `@gjsify/process`)
    // have an explicit landing pad. New entries SHOULD go into
    // `ALIASES_NODE_FOR_NATIVESCRIPT` so the same wiring is reachable from
    // the Vite-plugin track (`gjsifyNativescript()` preset) too — this
    // record exists only for an entry whose ANSWER depends on the platform
    // the curated table cannot see (`ALIASES_NODE_FOR_NATIVESCRIPT` is one
    // flat map for the whole `nativescript` target).
    //
    // `gettext` is exactly that: the curated table points it at
    // `@gjsify/node-gi/gettext`, correct on Android (ADR 0110 § 1's real
    // engine) but not on iOS/visionOS — there is no node-gi payload there
    // (`engine-target.ios.ts`), and `@gjsify/node-gi/index.js` loads
    // `libnode_gi.so` at MODULE EVAL, not behind any call, so merely
    // bundling the real answer crashes the app before anything of its own
    // runs. An undetected platform gets the same safe default.
    const nativescriptOverrideAliases: Record<string, string> =
        platform === 'android'
            ? {}
            : {
                  gettext: '@gjsify/native-platform/gettext-fallback',
                  'node:gettext': '@gjsify/native-platform/gettext-fallback',
              };

    // Derived `@gjsify/<X>` aliases driven by per-package `gjsify.runtimes`
    // triplet declarations. Merge order: derived (lowest priority) → curated
    // bare/`node:*` Node-builtin map → per-target overrides → user.
    // Higher tiers WIN on conflict — the user always retains final say.
    const aliasMap: Record<string, string> = {
        ...getDerivedAliasesSync('nativescript'),
        ...nodePrefixAliases,
        ...nativescriptOverrideAliases,
        ...input.pluginOptions.aliases,
        ...input.userAliases,
    };

    const virtualEntries = wrapInputWithSideEffects(entryPoints, [resolveNativescriptGlobalsShim()], {
        preserveDefaultExport: input.pluginOptions.preserveDefaultExport === true,
    });

    const options: RolldownOptions = {
        input: virtualEntries.input,
        // NS's V8 is a "browser-shaped" runtime from Rolldown's perspective:
        // no Node-builtin auto-externals, no globalThis-shaped node-only
        // semantics. `browser` platform is the closest match — the actual
        // host environment is provided by the NS runtime at load time, not
        // by V8 itself.
        platform: 'browser',
        external: userExternal,
        resolve: {
            mainFields: ['nativescript', 'module', 'main'],
            conditionNames: ['import', 'nativescript'],
        },
        transform: {
            target: 'esnext',
            define: {
                global: 'globalThis',
                // NO `window` define — NativeScript apps don't have a DOM
                // and rely on the canonical absence of `window` to gate
                // their cross-platform branches.
                //
                // Standard NS compile-time platform flags (`__ANDROID__` /
                // `__IOS__` / `__APPLE__` / `__VISIONOS__` / `__DEV__`) so app
                // code branching on them is statically resolved + dead-code
                // eliminated per target — matching the globals
                // `@nativescript/vite` seeds in its main entry.
                ...nativescriptPlatformDefines(platform, { dev: false }),
            },
        },
        output: {
            ...input.output,
            format: 'esm',
            sourcemap: false,
            // Single-bundle output. The NS bundler (@nativescript/webpack or
            // @nativescript/vite) consumes the resulting `.mjs` as an entry
            // file and produces the final app bundle from there.
            codeSplitting: false,
        },
        treeshake: true,
    };

    // The substitution table exactly as `aliasPlugin` receives it — shared with
    // the unresolved-workspace-import guard below so the guard reports the same
    // promise the alias layer made.
    const aliasEntries = flattenAliases(aliasMap);

    // Reflection reads the ORIGINAL TypeScript, so it runs before any user
    // transform can strip the annotations out from under it (see `GjsifyConfig`).
    const prePlugins: RolldownPluginOption[] = [deepkitPlugin({ reflection: input.pluginOptions.reflection })];

    const plugins: RolldownPluginOption[] = [
        // FIRST: `@nativescript/core` must leave as an import before any other resolver can
        // claim it — `aliasPlugin` and the platform-suffix chain both match on specifier
        // shape and would otherwise pull a second core instance into the bundle.
        nativescriptCoreExternalPlugin(),
        ...(virtualEntries.plugin ? [virtualEntries.plugin] : []),
        // ADR 0034 stage 9 — the `gi://` arm, ahead of the empty redirect so it
        // claims the specifier first, exactly as `gjsGiNodePlugin` does on the node
        // target. `emptyGirs` follows it: with the arm on, `@girs/<ns>-<ver>` must
        // reach its real body so its inner `gi://` lands here instead of being
        // stranded as `{}`.
        ...(giRenderer && input.pluginOptions.giReal?.length
            ? [giRealPlugin({ namespaces: input.pluginOptions.giReal })]
            : []),
        // ADR 0087: after `--gi-real`, whose namespaces are real here; before the arm that
        // would refuse an `&optional` one it cannot answer.
        giOptionalAbsentPlugin({ app: 'nativescript', answered: giRenderer?.namespaces }),
        ...(giRenderer ? [giRendererPlugin({ app: 'nativescript', ...giRenderer })] : []),
        gjsImportsEmptyPlugin({ emptyGirs: !giRenderer }),
        // Platform-specific source variants (`*.android` / `*.ios` /
        // `*.native`) win over the base file — resolved BEFORE the Node-builtin
        // alias routing so a platform fork of a portable module is honored.
        platformResolvePlugin({ suffixes: nativescriptSuffixChain(platform) }),
        aliasPlugin({ entries: aliasEntries }),
        // Blueprint: `./x.blp?shared-tree` is how ONE authored template reaches this
        // target. The comment this replaced read "NO blueprintPlugin — Blueprint is a
        // GTK-specific UI DSL", and that was true of the only exit the plugin had: a
        // GtkBuilder-XML string, which no NativeScript runtime can load. It is the
        // NOTATION that was never GTK-specific — ADR 0053 clause 1 made `.blp` a second
        // READER of the shared node shape, and the projection is what this target
        // consumes. A `.blp` whose projection loses anything is refused at build time
        // rather than rendered partially; see `SHARED_TREE_QUERY` in the plugin.
        // `./x.blp?template` (ADR 0096 § 4): the tree checked against the renderer this target's
        // `--gi-renderer` arm names, or a refusal naming the flag. Never the XML string here.
        blueprintPlugin({ template: blueprintTemplateExit('nativescript', giRenderer) }) as RolldownPluginOption,
        // ADR 0079's addendum, and the `define` comment above is why it is needed here:
        // a NativeScript app gates on the absence of `window`, but a WRITE to it is a
        // `ReferenceError` in a strict module body, not a gate. `globalThis.window = …`
        // holds the author's intent; the guard and the absence are untouched.
        gschemaPlugin({ mode: 'emit', register: GSCHEMA_REGISTER.nativescript }),
        gresourcePlugin({ compressed: 'strip' }),
        ...(input.pluginOptions.nativescriptLocale
            ? [nativescriptLocalePlugin(input.pluginOptions.nativescriptLocale)]
            : []),
        implicitGlobalAssignPlugin(),
        // `AsyncLocalStorage` across `await <not a promise>`.
        asyncContextAwaitPlugin(),
        // NO cssAsStringPlugin — NS ships its own CSS pipeline via
        // @nativescript/core; .css imports are handled by the consuming
        // @nativescript/webpack or @nativescript/vite build
        // `order: 'post'` — see app/gjs.ts. Native-bridge identifiers
        // (`java.*`, `NS*`, …) are ambient GLOBALS on this target, never
        // imports, so they never reach this hook; only a `@gjsify/*` edge does,
        // and on NS as everywhere else an unresolvable one is a broken bundle
        // rather than something the runtime will provide.
        unresolvedWorkspaceImportPlugin({
            target: 'nativescript',
            aliases: aliasEntries,
            isExternal,
        }),
    ];

    return { options, prePlugins, plugins };
};

function flattenAliases(map: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [from, to] of Object.entries(map)) {
        if (to) out[from] = to;
    }
    return out;
}
