// `--app browser` Rolldown configuration factory.
//
// Platform-file forks resolve through `plugins/platform-resolve.ts` on the
// BROWSER chain (ADR 0032 § 9): `./foo.web.<ext>` ahead of `./foo.<ext>`, one
// rung, with `.gtk` / `.desktop` / `.native` refused and warned about.
//
// Browser builds redirect `@girs/*` and `gi://*` to an empty virtual module
// (they appear transitively via `@gjsify/unit` and similar packages with
// GJS-specific code paths) — unless `--gi-renderer` composes the ADR 0034
// stage 9 arm, which answers `gi://Adw` / `gi://Gtk` out of `@gjsify/adwaita-web`
// and carves `@girs/*` out of the empty redirect so they reach it.
//
// Bare Node specifiers + their `node:*` prefix
// variants are routed to `@gjsify/<X>` via the curated
// `ALIASES_NODE_FOR_BROWSER` table, whose VALUES already carry the
// per-runtimes-triplet slot routing (`@gjsify/<X>` → `@gjsify/<X>/browser` /
// `/globals` / `@gjsify/empty`): that table is exported through
// `withDerivedSlotRouting` in `@gjsify/resolve-npm`. Composition happens THERE,
// not as a resolver second pass here — `aliasPlugin` resolves an alias target
// in exactly one hop, because the map it receives is merged flat across tiers
// and a chain would re-route user `--alias` targets too (full argument in
// `withDerivedSlotRouting`'s doc comment and `plugins/alias.ts`).

import { aliasPlugin } from '../plugins/alias.js';
import type { RolldownOptions, RolldownPluginOption } from 'rolldown';

import { deepkitPlugin } from '@gjsify/rolldown-plugin-deepkit';
import blueprintPlugin from '@gjsify/vite-plugin-blueprint';
import { ALIASES_NODE_FOR_BROWSER, GI_RENDERERS, getDerivedAliasesSync } from '@gjsify/resolve-npm';

import type { PluginOptions } from '../types/plugin-options.js';
import { globToEntryPoints } from '../utils/entry-points.js';
import { gjsImportsEmptyPlugin } from '../plugins/gjs-imports-empty.js';
import { platformResolvePlugin, browserSuffixChain, BROWSER_REFUSED_SUFFIXES } from '../plugins/platform-resolve.js';
import { giRendererPlugin } from '../plugins/gi-renderer.js';
import { giOptionalAbsentPlugin } from '../plugins/gi-optional.js';
import { blueprintTemplateExit } from '../utils/blueprint-template-exit.js';
import { cssAsStringPlugin } from '../plugins/css-as-string.js';
import { unresolvedWorkspaceImportPlugin } from '../plugins/unresolved-workspace-import.js';
import { GSCHEMA_REGISTER, gschemaPlugin } from '../plugins/gschema.js';
import { gresourcePlugin } from '../plugins/gresource.js';
import { implicitGlobalAssignPlugin } from '../plugins/implicit-global-assign.js';
import { asyncContextAwaitPlugin } from '../plugins/async-context-await.js';
import { workerUrlPlugin } from '../plugins/worker-url.js';

export interface BrowserBuildConfig {
    /** Transforms that must see the ORIGINAL source; composed before the caller's plugins. */
    prePlugins: RolldownPluginOption[];
    options: RolldownOptions;
    plugins: RolldownPluginOption[];
}

export interface BrowserFactoryInput {
    input?: RolldownOptions['input'];
    output: { file?: string; dir?: string };
    userExternal?: string[];
    userAliases?: Record<string, string>;
    pluginOptions: PluginOptions;
}

export const setupForBrowser = async (input: BrowserFactoryInput): Promise<BrowserBuildConfig> => {
    const userExternal = input.userExternal ?? [];
    const external = [...userExternal];

    const exclude = input.pluginOptions.exclude ?? [];
    const entryPoints = await globToEntryPoints(input.input, exclude);
    // The arm is composed only when asked for. `config.ts` already refuses the flag
    // on a target with no row, so an undefined row here means the flag was not passed.
    const giRenderer = input.pluginOptions.giRenderer ? GI_RENDERERS['browser'] : undefined;

    // Bare Node-builtin + `node:*` prefix aliases — both forms route to the
    // same `@gjsify/<X>` target. Generated deterministically from
    // `ALIASES_NODE_FOR_BROWSER` so a single source-of-truth in
    // `@gjsify/resolve-npm` drives every browser-app build (no per-target
    // hand-curation drift). The `process` entry here flips today's
    // accidental `@gjsify/empty` to the polyfill (`@gjsify/process`) —
    // `@gjsify/unit`'s `await import('process')` is unreachable in browser
    // (typeof document check comes first), but Rolldown still resolves it
    // statically; the polyfill is the more honest target.
    const nodePrefixAliases: Record<string, string> = {};
    for (const [bare, target] of Object.entries(ALIASES_NODE_FOR_BROWSER)) {
        nodePrefixAliases[bare] = target;
        nodePrefixAliases[`node:${bare}`] = target;
    }

    // Browser entries the slot table cannot route (the root slot is `none`, the entry
    // `partial`). An alias of THIS target and never an `exports` condition: `--app gjs`
    // resolves with `browser` too, so a condition hands a GNOME app the page's shell.
    const browserPolyfillAliases: Record<string, string> = {
        '@gjsify/adwaita-app': '@gjsify/adwaita-app/browser',
    };

    // The GJS built-in `gettext` is answered by the renderer, over a `.mo` the page fetched. Only
    // with the arm on: a project without it need not have the renderer's package installed.
    const gettext = giRenderer && `${giRenderer.renderer}/gettext`;
    const rendererAliases: Record<string, string> = gettext ? { gettext, 'node:gettext': gettext } : {};

    // Derived `@gjsify/<X>` aliases driven by per-package `gjsify.runtimes`
    // triplet declarations. Merge order: derived (lowest priority) → curated
    // bare/`node:*` Node-builtin map → legacy per-target overrides → user.
    // Higher tiers WIN on conflict — the user always retains final say.
    const aliasMap: Record<string, string> = {
        ...getDerivedAliasesSync('browser'),
        ...nodePrefixAliases,
        ...browserPolyfillAliases,
        ...rendererAliases,
        ...input.pluginOptions.aliases,
        ...input.userAliases,
    };

    const options: RolldownOptions = {
        input: entryPoints,
        platform: 'browser',
        external,
        resolve: {
            mainFields: ['browser', 'module', 'main'],
            conditionNames: ['import', 'browser'],
        },
        transform: {
            target: 'esnext',
            define: {
                global: 'globalThis',
                window: 'globalThis',
                'process.env.NODE_ENV': '"production"',
            },
        },
        output: {
            ...input.output,
            format: 'esm',
            sourcemap: false,
            // Single-bundle output. `codeSplitting: false` replaces the
            // deprecated `inlineDynamicImports: true`.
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
        // Platform-file forks for the browser, ADR 0032 § 9: `.web` → base. One
        // rung, and `browserSuffixChain`'s doc comment carries why each candidate
        // second rung is absent. FIRST in the array for the reason `app/gjs.ts`
        // states: the plugin claims RELATIVE imports only, and a platform fork of
        // a module that also has a Node-builtin substitution must win over the
        // substitution, because the fork is the more specific statement. `.gtk`,
        // `.desktop` and `.native` are deliberately not rungs here and are warned
        // about when present; `BROWSER_REFUSED_SUFFIXES` carries the reason.
        // `siblingIndex: true` as on the desktop chain — same population (first-
        // party relative imports), same directory-listing filter, and without it
        // a one-rung chain plus three refusals is four failed resolves per import.
        platformResolvePlugin({
            suffixes: browserSuffixChain(),
            refusedSuffixes: BROWSER_REFUSED_SUFFIXES,
            siblingIndex: true,
        }),
        // ADR 0034 stage 9 — the `gi://` arm, ahead of the empty redirect so it
        // claims the specifier first, exactly as `gjsGiNodePlugin` does on the node
        // target. `emptyGirs` follows it: with the arm on, `@girs/<ns>-<ver>` must
        // reach its real body so its inner `gi://` lands here instead of being
        // stranded as `{}`.
        // ADR 0087: an `&optional` namespace nothing here answers is `undefined`, so it
        // claims the specifier before the arm refuses it (or the redirect empties it).
        giOptionalAbsentPlugin({ app: 'browser', answered: giRenderer?.namespaces }),
        ...(giRenderer ? [giRendererPlugin({ app: 'browser', ...giRenderer })] : []),
        gjsImportsEmptyPlugin({ emptyGirs: !giRenderer }),
        aliasPlugin({ entries: aliasEntries }),
        // Blueprint has been registered here since it was registered anywhere, and until the
        // `?shared-tree` exit existed the XML string it emitted had no reader on this target:
        // a browser has no `Gtk.Builder`, so `import Template from './x.blp'` compiled, shipped
        // its bytes and was never parsed by anything. It stays — a `--app browser` build of a
        // GJS app's sources must not start failing on an import that used to resolve — and the
        // exit a browser can actually use is now beside it.
        // `./x.blp?template` (ADR 0096 § 4): the tree checked against the renderer this target's
        // `--gi-renderer` arm names, or a refusal naming the flag. Never the XML string here.
        blueprintPlugin({ template: blueprintTemplateExit('browser', giRenderer) }) as RolldownPluginOption,
        // ADR 0079's addendum. The `window` define above replaces an assignment TARGET as
        // readily as a read, so `window = {…}` would emit `globalThis = {…}` — code that
        // replaces the whole global object. This transform runs first and leaves the define
        // nothing to rewrite; the guarded branch stays unreachable on a page either way.
        gschemaPlugin({ mode: 'emit', register: GSCHEMA_REGISTER.browser }),
        gresourcePlugin({ compressed: 'strip' }),
        implicitGlobalAssignPlugin(),
        // `AsyncLocalStorage` across `await <not a promise>`.
        asyncContextAwaitPlugin(),
        // `new Worker(new URL('./x', import.meta.url))` → the file the CLI builds beside the bundle.
        ...(input.pluginOptions.workers ? [workerUrlPlugin(input.pluginOptions.workers)] : []),
        cssAsStringPlugin(),
        // `order: 'post'` — see app/gjs.ts. The browser target's whole job is to
        // replace Node builtins with their `@gjsify/*` browser entries; when one
        // of those cannot be resolved, Rolldown externalises the ORIGINAL bare
        // specifier and a browser cannot resolve it at all. There is no
        // `node:`-shaped emit-time symptom here, so this guard is the only signal.
        unresolvedWorkspaceImportPlugin({
            target: 'browser',
            aliases: aliasEntries,
            isExternal: (id) => external.includes(id),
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
