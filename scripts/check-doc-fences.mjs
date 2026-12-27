#!/usr/bin/env node
// Every code sample in the Adwaita docs has to be a sample that RUNS.
//
// THE INCIDENT
//
// `check-website-adwaita-gallery.mjs` holds that every storybook widget has a
// gallery block and every block has a widget behind it — coverage, in both
// directions. Its own header says what it does not do: "it therefore says
// NOTHING about whether a page RENDERS". Nothing else read a fence at all, and
// an audit on 2026-08-23 found eight defects sitting in that blind spot across
// four shapes, every one of them copy-and-paste-fatal:
//
//   1. `view-switching.mdx:314` uses `mailUnreadSymbolic`, `starredSymbolic` and
//      `folderSymbolic`; the fence's single import line brings in four
//      NativeScript classes and no glyph. `presentation.mdx:352` is the same
//      shape with `folderSymbolic`.
//   2. `boxed-lists.mdx:576` imports `AdwSwitchRow` and never uses it — the
//      inverse tell, and it marked a tab that builds one fewer row than the
//      three beside it.
//   3. `buttons.mdx:441` and `:465` name `view-columns-symbolic`, which exists
//      in NO icon theme, so the GJS and Blueprint panes draw GTK's broken-image
//      paintable under prose promising an icon. `build-scss.mjs:62` names this
//      very page as the victim and ships a hand-drawn substitute for the WEB
//      pane only.
//   4. `layout.mdx:232` and `:343` write `class="adw-action-bar"`, which is in
//      no stylesheet, no partial and no generated file — a phantom. In the
//      preview the inline styles carry the look; in the web tab the inline
//      `border-top` was dropped too, so a reader who copies it gets neither.
//
// None of the four needs a browser, a build or an install to see. Three need
// nothing but the repo's own tracked files; the fourth is read twice, once by a
// parser this repository ships and once by the binary that is its oracle.
//
// WHAT EACH ARM CHECKS, AND WHAT IT DELIBERATELY DOES NOT
//
//   BLUEPRINT   TWO STAGES. Stage PARSE hands every ```blueprint fence to
//               `@gjsify/blueprint`, the in-repo parser the build itself takes
//               since ADR 0053 clause 5, and needs no binary and no typelib, so
//               it runs everywhere. Stage ORACLE re-compiles the same fences with
//               `blueprint-compiler` wherever it is present with GTK's typelibs,
//               for the ParamSpec validation clause 4 keeps it for. A diagnostic
//               on stderr fails too, not just a non-zero exit: the whole class
//               here is "compiles, means something else", and `Unused import: Adw`
//               is how a GTK-only block advertises that it copied a header it does
//               not need. The report names which stages ran.
//
//   IMPORTS     inside a ```ts fence: every identifier of the icon-export shape
//               (`somethingSymbolic`) must be imported IN THAT FENCE, and every
//               imported binding must appear somewhere in it. Scoped to that one
//               shape on purpose — a general unbound-identifier analysis over a
//               fence with no surrounding module is where false alarms come
//               from, and a check with false alarms is worse than none (the
//               workflow validator that produced 17 of them was reverted).
//
//   ICONS       every imported glyph must exist in `@gjsify/adwaita-icons` AND
//               in the subpath it is imported from; every icon NAME written as a
//               string — `icon=`, `icon-name=`, `iconName:` — must exist either
//               there or in the web pillar's own `ICONS` map. Both spellings
//               resolve: `go-next` and `go-next-symbolic` are the same glyph.
//
//   TOKENS      a `tsx` fence that writes `className` must be preceded — in the
//               same fence, or earlier on the same page — by `configureStyle({
//               tokens })`. The class VALUES are the reader's project's:
//               `@gjsify/gtk-host/style` ships `0` and `px` and nothing between
//               them, deliberately, so that an undeclared token is a named error
//               rather than a wrong margin. That error THROWS OUT OF THE RENDER:
//               React unmounts the tree, the window is empty, the process exits 0
//               and GTK reports nothing, because there is no tree to report about.
//
//               MEASURED 2026-08-27, which is why this arm exists: FOUR of four
//               className-bearing tsx fences in the docs were blank windows —
//               `gap-s`, `gap-m`, `p-m`, `p-xl`, `text-title`, `text-caption`, none
//               of them in any default scale. Every tree assertion behind them was
//               true; `slot="title"` really did reach `set_title_widget`. Nothing
//               in this repository could see it, because the only witness is the
//               window.
//
//               WHAT IT DELIBERATELY DOES NOT CHECK: whether the scales shown
//               COVER the tokens used. That needs `resolveUtility` out of a BUILT
//               `@gjsify/gtk-host`, and this gate reads tracked files with no build
//               — the property every other arm here has. Sufficiency is answered by
//               a photograph instead: `shotEvidence`/`blankReason` in that package's
//               `probe.ts`, which exist because a non-empty PNG is not proof.
//
//   NATIVESCRIPT
//               inside a `nativescript` fence, every property a constructed widget
//               is given — through `x.p = v` OR through the construct-props bag
//               `new Adw.Avatar({ p: v })` (ADR 0034 § Amendment 13) — is one that
//               widget declares or the ambient core slice does, and is not a getter
//               with no setter. Both doors, one predicate: they are the same claim
//               about the widget, and they fail differently for a reader — an
//               unknown assignment sticks as a dead own-property at exit 0, an
//               unknown bag key THROWS. The bag reader carries its own vectors,
//               because a key reader that quietly finds nothing passes every bag.
//
//   CLASSES     every `adw-`-prefixed class in a `class=`/`className` value must
//               appear somewhere in the tracked SCSS. The SCSS side is read as a
//               loose token scan rather than a selector parse, because the
//               partials nest with `&` and interpolate with `#{}`: an
//               over-approximation can only ever MISS a phantom, never invent
//               one, and that is the right direction for the first gate to hold
//               this edge.
//
// It reads only tracked files, so `dist/adwaita-web.css` and
// `src/styles.generated.ts` — both gitignored — are not the source for anything
// here; the 60 `scss/` partials and `scripts/build-scss.mjs` are.
//
// Usage: node scripts/check-doc-fences.mjs [--root <dir>]

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// The surface ADR 0053 clause 5 made authoritative for the build, reached the way a consumer
// reaches it. Importing it is what lets the blueprint arm run where no GNOME is installed, and a
// STATIC import deliberately: an uninstalled tree stops this script at module load rather than
// letting one arm skip itself, which is the whole failure class this file is written against.
import * as blueprint from '@gjsify/blueprint';

import {
    chainOf,
    matchingParen,
    membersOf,
    NS_CORE_TYPES,
    readCoreMethods,
    readCoreProperties,
    readNamespaceSpellings,
    readWidgets,
    widgetClassOf,
    WIDGET_REFERENCE,
} from './nativescript-xml-doors.mjs';

const rootFlag = process.argv.indexOf('--root');
const ROOT = rootFlag === -1 ? join(dirname(fileURLToPath(import.meta.url)), '..') : process.argv[rootFlag + 1];

/**
 * The gallery's section directories, one per widget library.
 *
 * Two since ADR 0034 § 1 put `Gtk` beside `Adwaita`. A fence under `gtk/` compiles
 * and resolves exactly like one under `adwaita/`, so a single-directory scan would
 * simply stop reading four blocks on the day they moved. It would stay green over a
 * set smaller than the one it names.
 */
const DOCS_SECTIONS = ['adwaita', 'gtk'];
const docsDir = (section) => join(ROOT, 'website/src/content/docs', section);

/**
 * Scanned by the TOKENS arm ONLY, and the narrowness is deliberate: three of the
 * four blank snippets were here rather than in the gallery, and widening the whole
 * gate to these pages in the same commit would mix a fix with a coverage change
 * whose failures would be about icons.
 */
const FRAMEWORKS_DIR = join(ROOT, 'website/src/content/docs/frameworks');
const ICONS_PKG = join(ROOT, 'packages/web/adwaita-icons');
const WEB_SCSS = join(ROOT, 'packages/web/adwaita-web/scss');
const WEB_ICON_MAP = join(ROOT, 'packages/web/adwaita-web/scripts/build-scss.mjs');
const LEDGER = join(ROOT, 'status/doc-fence-exemptions.json');

/** The website styles some of its own page furniture; those classes are legitimate. */
const WEBSITE_STYLE_SOURCES = ['website/src/styles/custom.css'];
const WEBSITE_COMPONENT_DIRS = ['website/src/components'];

/**
 * READMEs are in scope for the same reason the pages are: they are the one file
 * a consumer copies from, and `adwaita-icons/README.md` shipped two import lines
 * that resolve to nothing (`folder_symbolic`; the generator emits camelCase, and
 * there are ZERO snake_case names among the 644 exports).
 */
const EXTRA_SOURCES = ['packages/web/adwaita-icons/README.md', 'packages/web/adwaita-web/README.md'];

const failures = [];
const notes = [];
const fail = (where, message) => failures.push(`${where}: ${message}`);

// ---------------------------------------------------------------------------
// Ground truth, all from tracked files
// ---------------------------------------------------------------------------

/** camelCase glyph name -> the subpath that exports it. `folderSymbolic` -> `places`. */
function readIconExports() {
    const bySubpath = new Map();
    const all = new Map();
    for (const file of readdirSync(ICONS_PKG)) {
        if (!file.endsWith('.ts') || file === 'index.ts' || file === 'utils.ts') continue;
        const subpath = file.slice(0, -3);
        const names = new Set();
        for (const m of readFileSync(join(ICONS_PKG, file), 'utf8').matchAll(/^export const ([A-Za-z0-9_]+)/gm)) {
            names.add(m[1]);
            all.set(m[1], subpath);
        }
        bySubpath.set(subpath, names);
    }
    return { bySubpath, all };
}

/**
 * `folderDownloadSymbolic` -> `folder-download`. The spelling a doc writes in markup.
 *
 * The exact inverse of the generator's `toCamelCase`
 * (`adwaita-icons/scripts/generate.ts:19`), which uppercases the letter after every
 * hyphen — so the way back inserts one before every capital. The obvious
 * `([a-z0-9])([A-Z])` form is NOT the inverse and fails on consecutive capitals:
 * it turns `applicationXExecutableSymbolic` into `application-xexecutable`, which
 * would have reported a real glyph as missing the first time a page named it.
 * `assertKebabRoundTrips` below holds this against all 644 exports rather than
 * trusting the reasoning.
 */
const toKebabIcon = (camel) => camel.replace(/([A-Z])/g, '-$1').toLowerCase();

/**
 * Both spellings a doc may legitimately write for one glyph.
 *
 * `folder-symbolic` is the file name; markup on the web side writes `folder`, and a
 * GJS sample writes `folder-symbolic`. The strip is a SUFFIX rule and nothing more —
 * 58 of the 644 end in `-symbolic-rtl`, where `-symbolic` is not the tail and
 * chopping it produced a name no theme has.
 */
function iconSpellings(camel) {
    const full = toKebabIcon(camel);
    return full.endsWith('-symbolic') ? [full, full.slice(0, -'-symbolic'.length)] : [full];
}

/** The generator's forward rule, verbatim, so the inverse can be checked and not argued. */
const toCamelIcon = (kebab) => kebab.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());

/**
 * Every glyph export must survive camel -> kebab -> camel unchanged.
 *
 * Without this the icon arm rests on a regex nobody re-derives, and its failure
 * mode is a FALSE ALARM on a glyph that exists — the one failure this repository
 * treats as worse than no check at all.
 */
function assertKebabRoundTrips(icons) {
    const broken = [];
    for (const camel of icons.all.keys()) {
        if (toCamelIcon(toKebabIcon(camel)) !== camel) broken.push(camel);
    }
    if (broken.length > 0) {
        console.error(
            `check-doc-fences: ${broken.length} glyph name(s) do not survive the kebab round-trip ` +
                `(e.g. ${broken.slice(0, 3).join(', ')}). The icon arm would report them as missing.`,
        );
        process.exit(1);
    }
    return icons.all.size;
}

/** Icon names the web pillar can actually draw — the keys of `build-scss.mjs`'s ICONS map. */
function readWebIconNames() {
    const source = readFileSync(WEB_ICON_MAP, 'utf8');
    const block = source.match(/const ICONS = \{([\s\S]*?)\n\};/);
    if (!block) throw new Error(`check-doc-fences: could not find the ICONS map in ${WEB_ICON_MAP}`);
    return new Set([...block[1].matchAll(/^\s*'?([a-z0-9-]+)'?\s*:/gm)].map((m) => m[1]));
}

/**
 * Every `adw-`-prefixed token in a stylesheet a doc page's markup can actually
 * reach. Over-approximates on purpose (see the header).
 *
 * TWO sources, and the second is not an afterthought: a gallery page styles some
 * of its own furniture in the Astro component that renders it — `adw-gallery-grid`
 * is declared at `AdwGalleryCard.astro:163` and nowhere in the pillar. Reading
 * only the pillar reported it as a phantom, which is a false alarm, and a check
 * with false alarms is worse than no check.
 */
function readStyledClasses() {
    const styled = new Set();
    const harvest = (text) => {
        for (const m of text.matchAll(/\badw-[a-z0-9-]+/g)) styled.add(m[0]);
    };
    for (const file of readdirSync(WEB_SCSS)) {
        if (!file.endsWith('.scss')) continue;
        // The generated icon partial is gitignored, so it is not ground truth
        // here — its classes are derived from the ICONS map instead, below.
        if (file === '_icons.generated.scss') continue;
        harvest(readFileSync(join(WEB_SCSS, file), 'utf8'));
    }
    for (const rel of WEBSITE_STYLE_SOURCES) {
        const abs = join(ROOT, rel);
        if (existsSync(abs)) harvest(readFileSync(abs, 'utf8'));
    }
    for (const dir of WEBSITE_COMPONENT_DIRS) {
        const abs = join(ROOT, dir);
        if (!existsSync(abs)) continue;
        for (const file of readdirSync(abs)) {
            if (file.endsWith('.astro')) harvest(readFileSync(join(abs, file), 'utf8'));
        }
    }
    return styled;
}

// ---------------------------------------------------------------------------
// Fence extraction
// ---------------------------------------------------------------------------

/**
 * Every fenced block in an `.mdx`/`.md` file, with the line its opener sits on.
 *
 * The fences on these pages are INDENTED, inside `<Fragment slot="…">`, so an
 * anchored `^```` finds 10 of the 340 that are there.
 *
 * THE META IS READ, and it is read because not reading it did not skip one fence, it
 * shifted the whole page. A `txt title="hello-gjsify"` opener matched nothing, so it was
 * dropped and its CLOSING fence became the next opener: from there every fence on the
 * page was off by one, and the one swallowed as the phantom's body was a fence no arm
 * then read. Measured on `getting-started.mdx`, the one page in the tree with a fence
 * attribute: 54 markers, 27 fences, and this reader came back with 26 plus a phantom of
 * no language. At exit 0, because no arm reads a language it cannot name, which is this
 * whole file's own failure mode one layer down.
 *
 * {@link fenceParseProblem} is the floor under that: markers and fences are held
 * against each other per source, so the next shape this reader cannot parse is reported
 * rather than absorbed.
 */
function fences(text) {
    const lines = text.split('\n');
    const out = [];
    let open = null;
    for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/^(\s*)```([\w-]*)(.*)$/);
        if (!m) {
            if (open) open.body.push(lines[i]);
            continue;
        }
        // A CLOSER is a bare fence: no language and nothing after it. An opener carrying
        // meta and no language would read as one, and the count guard is where that
        // would surface instead of shifting the page.
        const bare = m[2] === '' && m[3].trim() === '';
        if (open && m[1].length === open.indent && bare) {
            out.push({ lang: open.lang, line: open.line, body: open.body.join('\n') });
            open = null;
        } else if (!open) {
            open = { indent: m[1].length, lang: m[2], line: i + 1, body: [] };
        } else if (open) {
            open.body.push(lines[i]);
        }
    }
    return out;
}

/**
 * A source whose fence MARKERS and fence BLOCKS disagree.
 *
 * Every fence is two markers and no page in this tree nests one, so `markers / 2` is
 * what a correct read returns. An off-by-one here is the shape described above: some
 * opener was not recognised, and from there the page is read shifted, silently.
 */
function fenceParseProblem(text, blocks) {
    const markers = text.split('\n').filter((line) => /^\s*```/.test(line)).length;
    if (markers === 2 * blocks.length) return null;
    return (
        `${markers} fence marker(s) on this page and ${blocks.length} fence(s) read, so ${markers / 2} were ` +
        'there. An opener this reader cannot classify is not skipped: its closing fence becomes the next ' +
        'opener, every fence after it is off by one, and a real one is swallowed as the body of a phantom ' +
        'whose language no arm reads. Teach `fences()` the shape, or unnest the fence.'
    );
}

// ---------------------------------------------------------------------------
// Arm: blueprint — TWO STAGES, and the report names which of them ran
// ---------------------------------------------------------------------------
//
// ADR 0053 clause 7 says this skip "does not vanish but becomes TWO-STAGE: the parse arm runs
// everywhere, the typelib arm wherever clause 4's compiler is present". It is two stages because
// the two answer different questions and neither contains the other.
//
//   PARSE    `@gjsify/blueprint`, the surface the build itself takes since the clause 5 flip.
//            Needs no GNOME, no binary and no typelib — the emitter's introspection comes from
//            the `@girs` vocabulary, a pinned npm dependency — so it runs on EVERY host. It
//            catches a syntax error, and it catches a construct outside the parser's subset,
//            which is the one that matters most for a doc sample: a fence the parser refuses is
//            a fence nobody can paste into a build.
//
//   ORACLE   `blueprint-compiler`, wherever it is present with GTK's typelibs. Clause 4 keeps
//            it for what a parser reading into a tree does not do — validating a property name
//            against the installed ParamSpec, so `Gtk.Box { spacinng: 4; }` is refused — and for
//            the warnings the parser has no opinion about at all, of which `Unused import: Adw`
//            is the one this arm was written for.
//
// Deleting the skip instead of splitting it would have retired the second question with the
// first. Keeping it whole would have left every run off the ci-fedora image proving nothing.

/** blueprint-compiler colours unconditionally, and the escapes reach a CI log as mojibake. */
// oxlint-disable-next-line no-control-regex -- the escape sequence IS what this strips
const ANSI_SGR = /\u001b\[[0-9;]*m/g;

/**
 * The five seams `@gjsify/blueprint`'s emitter reaches introspection through, handed over exactly
 * as `@gjsify/vite-plugin-blueprint` hands them.
 *
 * ALL FIVE, and a dropped one does NOT throw: `emitGtkBuilderXml` documents a fallback for each,
 * so the arm would keep passing while emitting `vertical` where GtkBuilder is given `1`. The
 * plugin holds that with `Required<EmitOptions>`, a TYPE — which a `.mjs` script has no access
 * to, so the names are a list here and each is asserted callable before a fence is read. The
 * WHOLE surface is held one gate over, by `check-blueprint-corpus.mjs`; this holds its own five.
 */
const BLUEPRINT_SEAM_NAMES = [
    'accessibilityElement',
    'accessibilityValue',
    'enumOrFlagsTypeOf',
    'gtypeName',
    'resolveIdent',
];
const BLUEPRINT_SEAMS = Object.freeze(Object.fromEntries(BLUEPRINT_SEAM_NAMES.map((n) => [n, blueprint[n]])));
{
    const absent = BLUEPRINT_SEAM_NAMES.filter((n) => typeof blueprint[n] !== 'function');
    if (absent.length > 0) {
        fail('scan', `@gjsify/blueprint exports no ${absent.join(', ')} — stage PARSE would narrow silently`);
    }
}

/**
 * Stage PARSE — hand every blueprint fence to the in-repo parser and emitter.
 *
 * The fence is handed over under a NAME rather than written to a temp file, and the name is not
 * the bare page path. `BlueprintSyntaxError` renders `<name>:<line>:<column>` into its message,
 * where the line is counted inside the fence — so passing `feedback.mdx` produced
 * `feedback.mdx:10:29` next to this arm's own `feedback.mdx:190`, two different numbers under one
 * filename and only one of them a place in the file. Naming the fence disambiguates both.
 */
function parseBlueprintFences(fenceList, where) {
    let parsed = 0;
    for (const fence of fenceList) {
        if (fence.lang !== 'blueprint') continue;
        parsed++;
        const name = `${where} (blueprint fence opened at line ${fence.line}), fence line`;
        try {
            blueprint.emitGtkBuilderXml(blueprint.parseBlueprint(`${fence.body}\n`, name), BLUEPRINT_SEAMS);
        } catch (error) {
            fail(`${where}:${fence.line}`, `@gjsify/blueprint refused this block — ${error.message}`);
        }
    }
    return parsed;
}

/**
 * Can the ORACLE stage actually run here?
 *
 * `--version` answers a DIFFERENT question. Measured on a bare `ubuntu-latest`
 * with the package installed: every one of the 40 fences came back with
 * `Could not find GTK 4 introspection files. Is gobject-introspection
 * installed?` — 40 failures that say nothing about the samples. So the probe
 * compiles the smallest document that needs a typelib, and a host without one
 * gets a SKIPPED line naming the reason instead of a wall of false red.
 */
function blueprintAvailable(dir) {
    if (spawnSync('blueprint-compiler', ['--version'], { stdio: 'ignore' }).status !== 0) {
        return { ok: false, why: 'blueprint-compiler is not on PATH' };
    }
    const probe = join(dir, 'probe.blp');
    writeFileSync(probe, 'using Gtk 4.0;\n\nGtk.Label {\n  label: "probe";\n}\n');
    const proc = spawnSync('blueprint-compiler', ['compile', probe], { encoding: 'utf8' });
    if (proc.status === 0) return { ok: true, why: null };
    const first = (proc.stderr ?? '').replace(ANSI_SGR, '').trim().split('\n')[0];
    return { ok: false, why: first || `blueprint-compiler exited ${proc.status} on a one-label document` };
}

/**
 * Compile every blueprint fence, once each, and report BOTH halves.
 *
 * A clean exit is not a clean compile: blueprint-compiler prints
 * `Unused import: Adw` as a warning on stderr and still exits 0 — and that
 * warning is precisely how a GTK-only block says it copied a `using Adw 1;`
 * header it does not need. So the status and the stderr are read together,
 * which is also why this is `spawnSync` and not `execFileSync`.
 */
function checkBlueprint(fenceList, where, dir) {
    let compiled = 0;
    for (const fence of fenceList) {
        if (fence.lang !== 'blueprint') continue;
        const file = join(dir, `${where.replace(/[^\w]/g, '_')}-${fence.line}.blp`);
        writeFileSync(file, `${fence.body}\n`);
        compiled++;

        const proc = spawnSync('blueprint-compiler', ['compile', file], { encoding: 'utf8' });
        // blueprint-compiler colours its diagnostics unconditionally, and the escape
        // sequences survive into a CI log as mojibake around the one line that matters.
        const stderr = (proc.stderr ?? '').replace(ANSI_SGR, '').trim();
        if (proc.status !== 0) {
            const first = stderr.split('\n').slice(0, 4).join(' / ') || `exit ${proc.status}`;
            fail(`${where}:${fence.line}`, `blueprint-compiler refused this block — ${first}`);
            continue;
        }
        const warning = stderr.match(/warning: ([^\n]+)/);
        if (warning) fail(`${where}:${fence.line}`, `blueprint-compiler warns — ${warning[1].trim()}`);
    }
    return compiled;
}

// ---------------------------------------------------------------------------
// Arm: imports and identifiers inside a ts fence
// ---------------------------------------------------------------------------

const GLYPH_SHAPE = /\b([a-z][A-Za-z0-9]*Symbolic)\b/g;

/** Imported binding names, plus the subpath each glyph came from. */
function readImports(body) {
    const bound = new Set();
    const glyphSubpath = new Map();
    for (const m of body.matchAll(/import\s+(?:type\s+)?(?:\{([^}]*)\}|(\w+))\s+from\s+'([^']+)'/g)) {
        const from = m[3];
        if (m[2]) bound.add(m[2]);
        for (const raw of (m[1] ?? '').split(',')) {
            const name = raw
                .trim()
                .replace(/^type\s+/, '')
                .split(/\s+as\s+/)
                .pop()
                ?.trim();
            if (!name) continue;
            bound.add(name);
            const sub = from.match(/^@gjsify\/adwaita-icons\/(\w+)$/);
            if (sub) glyphSubpath.set(name, sub[1]);
        }
    }
    return { bound, glyphSubpath };
}

function checkTsFence(fence, where, icons) {
    const { bound, glyphSubpath } = readImports(fence.body);
    const usedGlyphs = new Set();
    // Only the body BELOW the import lines counts as use, or an import is its own
    // justification and the dead-import arm can never fire.
    const withoutImports = fence.body.replace(/import\s+[^;]*;/g, '');
    for (const m of withoutImports.matchAll(GLYPH_SHAPE)) usedGlyphs.add(m[1]);

    for (const glyph of usedGlyphs) {
        if (!bound.has(glyph)) {
            const home = icons.all.get(glyph);
            const hint = home
                ? `import it from '@gjsify/adwaita-icons/${home}'`
                : `and it is not among the ${icons.all.size} glyphs @gjsify/adwaita-icons exports`;
            fail(`${where}:${fence.line}`, `\`${glyph}\` is used but never imported in this fence — ${hint}`);
        }
    }

    for (const [glyph, subpath] of glyphSubpath) {
        const home = icons.all.get(glyph);
        if (!home) {
            fail(`${where}:${fence.line}`, `\`${glyph}\` is imported but @gjsify/adwaita-icons exports no such glyph`);
        } else if (home !== subpath) {
            fail(`${where}:${fence.line}`, `\`${glyph}\` is imported from './${subpath}' but lives in './${home}'`);
        }
    }

    for (const name of bound) {
        if (!new RegExp(`\\b${name}\\b`).test(withoutImports)) {
            fail(`${where}:${fence.line}`, `\`${name}\` is imported and never used in this fence`);
        }
    }
}

// ---------------------------------------------------------------------------
// Arm: icon names written as strings, anywhere on the page
// ---------------------------------------------------------------------------

const ICON_STRING =
    /\b(?:icon|icon-name|iconName|startIcon|endIcon|start-icon|end-icon)\s*[:=]\s*['"]([a-z0-9-]+)['"]/g;

/**
 * Which icon names a given surface can actually draw.
 *
 * THE SLOT DECIDES, and that is the whole point of this arm. `@gjsify/adwaita-web`
 * ships a small hand-drawn substitute set, so a name in `build-scss.mjs`'s ICONS
 * map renders in a browser whether or not any icon theme has it. GTK has no such
 * fallback: it draws the broken-image paintable. So `view-columns-symbolic` — in
 * the web map, in NO icon theme — renders on the `web` tab and fails on the `gjs`
 * and `blueprint` tabs of the same block, under prose promising an icon. Judging
 * every slot against the union is exactly how that shipped.
 */
const THEME_ONLY_SLOTS = new Set(['gjs', 'blueprint', 'nativescript']);

/** `<Fragment slot="gjs">` … the slot each line of the page sits in, or null. */
function slotAtLine(lines) {
    const owner = Array.from({ length: lines.length }, () => null);
    let current = null;
    let depth = 0;
    for (let i = 0; i < lines.length; i++) {
        const open = lines[i].match(/<Fragment\s+slot="(\w+)"/);
        if (open) {
            current = open[1];
            depth = 1;
        } else if (current && /<\/Fragment>/.test(lines[i])) {
            depth--;
            if (depth <= 0) current = null;
        }
        owner[i] = current;
    }
    return owner;
}

function checkIconStrings(text, where, icons, webIcons, exempt) {
    const themeIcons = new Set([...icons.all.keys()].flatMap(iconSpellings));
    const lines = text.split('\n');
    const slots = slotAtLine(lines);
    for (let i = 0; i < lines.length; i++) {
        for (const m of lines[i].matchAll(ICON_STRING)) {
            const written = m[1];
            const bare = written.replace(/-symbolic$/, '');
            const themeOnly = THEME_ONLY_SLOTS.has(slots[i] ?? '');
            if (themeIcons.has(written) || themeIcons.has(bare)) continue;
            if (!themeOnly && (webIcons.has(written) || webIcons.has(bare))) continue;
            if (exempt.has(`${where}:${bare}`)) continue;
            fail(
                `${where}:${i + 1}`,
                themeOnly && webIcons.has(bare)
                    ? `icon "${m[1]}" is in adwaita-web's own ICONS map but in NO icon theme, so this ` +
                          `${slots[i]} sample draws GTK's broken-image paintable`
                    : `icon "${m[1]}" exists in no icon theme and in no ICONS map`,
            );
        }
    }
}

// ---------------------------------------------------------------------------
// Arm: adw- classes
// ---------------------------------------------------------------------------

const CLASS_ATTR = /(?:class|className)\s*(?:=\s*|=\s*\{?\s*)['"]([^'"]*)['"]/g;

function checkClasses(text, where, styled, webIcons, exempt) {
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
        for (const m of lines[i].matchAll(CLASS_ATTR)) {
            for (const token of m[1].split(/\s+/)) {
                if (!token.startsWith('adw-')) continue;
                if (styled.has(token)) continue;
                // `.adw-icon--<name>` is GENERATED, one per key of the ICONS map,
                // into the gitignored `_icons.generated.scss`. So the map is its
                // ground truth — which makes this arm sharper, not laxer: a mask
                // class for a name the map does not carry draws nothing, and now
                // fails by name instead of hiding behind the generated file.
                const mask = token.match(/^adw-icon--([a-z0-9-]+)$/);
                if (mask) {
                    if (webIcons.has(mask[1])) continue;
                    if (exempt.has(`${where}:${token}`)) continue;
                    fail(
                        `${where}:${i + 1}`,
                        `class "${token}" names no icon in build-scss.mjs's ICONS map, so it draws nothing`,
                    );
                    continue;
                }
                if (exempt.has(`${where}:${token}`)) continue;
                fail(`${where}:${i + 1}`, `class "${token}" appears in no stylesheet this page can reach`);
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Arm: style tokens
// ---------------------------------------------------------------------------

/** Only `className`: `class=` is the web port's, and adwaita-web ships its own sheet. */
const UTILITY_CLASS_ATTR = /\bclassName="([^"]*)"/g;

/** The one call that puts a project's token scales in scope (ADR 0032 § 3). */
const CONFIGURE_STYLE = /\bconfigureStyle\s*\(/;

/**
 * Is this fence inside a `<Fragment slot="…">` — i.e. one tab of a gallery block?
 *
 * THE SCOPE QUESTION, and the first version of this arm got it wrong in the
 * expensive direction. It allowed "anywhere at or above on the page", which is
 * right for a prose page — a Quick-start installs the tokens once and every later
 * snippet inherits it, the way a reader actually works through one — and WRONG for
 * a gallery, where each tab is copied on its own and there is no "earlier".
 * MEASURED: under that rule, deleting the token step from `layout.mdx`'s
 * toolbar-view fragment left this gate GREEN, because the clamp fragment above it
 * still had one. A gate that passes the exact deletion it was written to catch is
 * the shape this whole file exists against, so the two cases are two rules and this
 * is what tells them apart.
 */
function insideGalleryFragment(lines, line) {
    for (let i = line - 2; i >= 0; i--) {
        if (/<\/Fragment>/.test(lines[i])) return false;
        if (/<Fragment\s+slot="/.test(lines[i])) return true;
    }
    return false;
}

/**
 * Fences that style with `className` and have nowhere to have got the values from.
 *
 * Returns how many className-bearing fences it saw, because an arm that scanned
 * nothing must not report success.
 */
function checkStyleTokens(text, where, fenceList) {
    const lines = text.split('\n');
    let seen = 0;
    for (const fence of fenceList) {
        if (fence.lang !== 'tsx') continue;
        const classes = [...fence.body.matchAll(UTILITY_CLASS_ATTR)].flatMap((m) => m[1].split(/\s+/)).filter(Boolean);
        if (classes.length === 0) continue;
        seen++;
        const standalone = insideGalleryFragment(lines, fence.line);
        // A gallery tab has to carry the step itself; a prose page may have set it
        // up above. `fence.line` is the ``` line, so the body starts after it.
        const scope = standalone ? fence.body : lines.slice(0, fence.line + fence.body.split('\n').length).join('\n');
        if (CONFIGURE_STYLE.test(scope)) continue;
        fail(
            `${where}:${fence.line}`,
            `this fence styles with \`${classes.join(' ')}\` and ` +
                (standalone
                    ? 'the fence itself never calls `configureStyle({ tokens })` — a gallery tab is copied on ' +
                      'its own, so a token step in another tab does not cover it. '
                    : 'nothing at or above it on the page calls `configureStyle({ tokens })`. ') +
                "The values behind those names come from the reader's project — the default scales are " +
                'deliberately small, spacing being `0` and `px` alone — so the first undeclared ' +
                'token throws out of the render: React unmounts, the window is ' +
                'EMPTY, and the process exits 0 with no GTK diagnostic.',
        );
    }
    return seen;
}

// ---------------------------------------------------------------------------
// Arm: a NativeScript fence writing a property the widget does not have
// ---------------------------------------------------------------------------

/**
 * `const x = new AdwToggleGroup(); x.selected = 0;` — where `AdwToggleGroup` has no
 * `selected` any more.
 *
 * THE INCIDENT is the one this file already exists for, in the dialect the other arms
 * do not read. ADR 0034 clause 1 renamed `AdwToggleGroup.selected` to `active`, and
 * `buttons.mdx` kept teaching the old name. Nothing could see it: a NativeScript view
 * takes an unknown assignment as a dead own-property, the showcase that would type-check
 * the same code is `private` with `@nativescript/core` as an optional peer, and the arms
 * above read imports and icon glyphs. The sample compiles for a reader and does nothing —
 * the shape in this header's item 4, one dialect over.
 *
 * The widget's members come from the port's own source and the exemption from its ambient
 * `@nativescript/core` slice, so the pair of them is what a real NativeScript program
 * would resolve against.
 */
//
// `WIDGET_REFERENCE` and not `WIDGET_CLASS`: a published fence names a widget the way a
// reader would write it, which since ADR 0034 § Amendment 9 is `new Adw.StatusPage()`.
// The class spelling stays in the pattern because the three widgets with no namespace
// member keep it, and because a fence that has not been migrated has to be SEEN in order
// to be judged — a reader that simply missed it would report every fence as clean.
const NS_CONSTRUCTION = new RegExp(
    `\\b(?:const|let|var)\\s+([A-Za-z0-9_$]+)\\s*=\\s*new\\s+(${WIDGET_REFERENCE})\\s*\\(`,
    'g',
);

/**
 * Every `new Adw.Avatar(` in a fence, bound to a name or not.
 *
 * The SECOND door (ADR 0034 § Amendment 13) needs no variable: the class is in the `new`
 * expression and the keys are in the argument list, so `group.addRow(new Adw.EntryRow({…}))`
 * is judged where the assignment reader — which has to follow a binding — sees nothing.
 */
const NS_ANY_CONSTRUCTION = new RegExp(`\\bnew\\s+(${WIDGET_REFERENCE})\\s*\\(`, 'g');

/**
 * The TOP-LEVEL keys of an object literal, as written.
 *
 * A construct-props bag is authored by hand in a doc fence, so it carries the two shapes a
 * naive `\w+:` scan gets wrong in opposite directions: a NESTED literal
 * (`adjustment: { lower: 8 }`) whose inner keys belong to no widget, and a `// …` comment
 * above a key, which is where these fences explain why a value is an SVG source. Depth is
 * tracked over `{}`, `[]`, `()` and every quote form so that both land right.
 *
 * Shorthand (`{ title, description }`) is a key too — `title` there is `title: title` — and
 * it is what the arrow-function pages in `view-switching.mdx` are written with.
 */
function objectLiteralKeys(text, open, close) {
    const keys = [];
    let depth = 0;
    let atSegmentStart = true;
    for (let i = open + 1; i < close; i += 1) {
        const ch = text[i];
        if (ch === '/' && text[i + 1] === '/') {
            i = text.indexOf('\n', i);
            if (i === -1) break;
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') {
            for (i += 1; i < close && text[i] !== ch; i += 1) if (text[i] === '\\') i += 1;
            atSegmentStart = false;
            continue;
        }
        if (ch === '{' || ch === '[' || ch === '(') depth += 1;
        else if (ch === '}' || ch === ']' || ch === ')') depth -= 1;
        else if (ch === ',' && depth === 0) {
            atSegmentStart = true;
            continue;
        }
        if (depth !== 0 || !atSegmentStart) continue;
        if (/\s/.test(ch)) continue;
        const key = /^([A-Za-z_$][\w$]*)\s*[:,}]/.exec(`${text.slice(i, close)}}`);
        if (key !== null) keys.push(key[1]);
        atSegmentStart = false;
    }
    return keys;
}

/**
 * The construct-props bag in `new Klass(…)`, or null when the call passes none.
 *
 * The LAST top-level object literal in the argument list, because that is where the bag is
 * declared on all 46 classes: 45 take `constructor(props?)` and `AdwAlertDialog` takes
 * `constructor(heading, body, props?)`. Reading the FIRST would hand `AdwAlertDialog`'s
 * heading string to the key check on the day someone writes the third argument.
 */
function constructBagKeys(text, afterParen) {
    const close = matchingParen(text, afterParen);
    if (close === -1) return null;
    let depth = 0;
    let open = null;
    let bag = null;
    for (let i = afterParen + 1; i < close; i += 1) {
        const ch = text[i];
        if (ch === '/' && text[i + 1] === '/') {
            const eol = text.indexOf('\n', i);
            if (eol === -1 || eol > close) break;
            i = eol;
            continue;
        }
        // A quote inside a value carries braces of its own — `title: "a { b"` — and
        // `matchingBrace` counts them, which is why this scan matches its own close
        // rather than borrowing that reader.
        if (ch === "'" || ch === '"' || ch === '`') {
            for (i += 1; i < close && text[i] !== ch; i += 1) if (text[i] === '\\') i += 1;
            continue;
        }
        if (ch === '{' || ch === '(' || ch === '[') {
            if (ch === '{' && depth === 0) open = i;
            depth += 1;
        } else if (ch === '}' || ch === ')' || ch === ']') {
            depth -= 1;
            if (ch === '}' && depth === 0 && open !== null) bag = [open, i];
        }
    }
    return bag === null ? null : objectLiteralKeys(text, bag[0], bag[1]);
}

/**
 * Members of `klass` that a bag or an assignment cannot reach: a getter with no setter
 * anywhere in the in-package chain.
 *
 * `membersOf` folds getters, setters and methods into one set, which is right for "does
 * this widget know that word" and wrong for "can a caller write it". `applyConstructProps`
 * walks the descriptors and refuses a `set: undefined` by name; a bare assignment to one
 * throws in strict mode, which every NativeScript bundle is. So a fence handing
 * `Adw.StatusPage` a `child` key is a crash a reader meets on the first run, and the
 * looser set says the widget has it.
 */
function readOnlyMembers(sources, klass) {
    const getters = new Set();
    const setters = new Set();
    for (const text of chainOf(sources, klass)) {
        for (const [, name] of text.matchAll(/^ {4}get (\w+)[(<]/gm)) getters.add(name);
        for (const [, name] of text.matchAll(/^ {4}set (\w+)[(<]/gm)) setters.add(name);
    }
    return new Set([...getters].filter((name) => !setters.has(name)));
}

/**
 * Whether `method` is a verb derived from an accessor: `set_start_widget` from `set startWidget(…)`.
 * `property-verbs.ts` fills those in when a class is first constructed, so no class body spells them.
 * Only the port's own accessors have them, never a name the platform owns (ADR 0112).
 */
function isDerivedVerb(sources, klass, method, layoutAccessors) {
    const verb = /^(get|set)_([a-z][a-z0-9_]*)$/.exec(method);
    if (verb === null) return false;
    const property = verb[2].replace(/_([a-z0-9])/g, (_m, next) => next.toUpperCase());
    const accessor = `${verb[1]} ${property}`;
    if (layoutAccessors.has(accessor)) return true;
    const declared = new RegExp(`^ {4}${accessor}[(<]`, 'm');
    return chainOf(sources, klass).some((text) => declared.test(text));
}

const VERB_FIXTURES = [
    ['set_start_widget', true],
    ['get_start_widget', true],
    ['set_reading', false],
    ['get_reading', true],
    ['set_hexpand', true],
    ['set_rows', false],
    ['append', false],
];
for (const [method, want] of VERB_FIXTURES) {
    const source =
        'export class Box extends GridLayout {\n    get startWidget(): View {}\n' +
        '    set startWidget(view: View) {}\n    get reading(): string {}\n}\n';
    if (isDerivedVerb(new Map([['Box', { text: source }]]), 'Box', method, new Set(['set hexpand'])) === want) continue;
    fail('nativescript/self-test', `isDerivedVerb read ${method} as ${!want}; it must be ${want}.`);
}

function checkNativescriptFence(fence, where, nsWidgets, core, spellings) {
    const { properties: coreProperties, methods: coreMethods, layoutAccessors } = core;
    const held = new Map();
    for (const [, variable, spelling] of fence.body.matchAll(NS_CONSTRUCTION)) {
        const klass = widgetClassOf(spelling, spellings);
        if (klass !== null && nsWidgets.has(klass)) held.set(variable, klass);
    }
    /** Can a caller write `klass.name`, through either door? */
    const writable = (klass, name) =>
        (coreProperties.has(name) || membersOf(nsWidgets, klass).has(name)) &&
        !(readOnlyMembers(nsWidgets, klass).has(name) && !coreProperties.has(name));
    let writes = 0;
    let calls = 0;
    for (const [, variable, property] of fence.body.matchAll(/\b([A-Za-z0-9_$]+)\.([A-Za-z0-9_$]+)\s*=[^=]/g)) {
        const klass = held.get(variable);
        if (klass === undefined) continue;
        writes += 1;
        if (writable(klass, property)) continue;
        fail(
            `${where}:${fence.line}`,
            `\`${variable}.${property} = …\` — ${klass} has no such member, and NativeScript takes an ` +
                'unknown assignment as a dead own-property. The sample runs and that line does nothing. ' +
                'A renamed property is the usual cause; the ambient core slice ' +
                `(${NS_CORE_TYPES}) is the other place the name could legitimately live.`,
        );
    }
    // The bag door. `x.p = v` and `new X({ p: v })` are the same claim about the widget,
    // so they are held by the same predicate — and the bag is the door that TELLS the
    // reader, because an unknown key throws where an assignment sticks silently.
    for (const match of fence.body.matchAll(NS_ANY_CONSTRUCTION)) {
        const klass = widgetClassOf(match[1], spellings);
        if (klass === null || !nsWidgets.has(klass)) continue;
        const keys = constructBagKeys(fence.body, match.index + match[0].length - 1);
        if (keys === null) continue;
        for (const key of keys) {
            writes += 1;
            // `applyConstructProps` camel-cases a key first, as GJS takes `close_response` too.
            const camel = key.replace(/[-_]([a-z0-9])/g, (_m, next) => next.toUpperCase());
            if (writable(klass, key) || writable(klass, camel)) continue;
            fail(
                `${where}:${fence.line}`,
                `\`new ${match[1]}({ ${key}: … })\` — ${klass} has no settable \`${key}\`, and a ` +
                    'construct-props bag goes through the declared setters (ADR 0034 § Amendment 13), so ' +
                    'this one THROWS on the first run rather than rendering nothing. The ambient core ' +
                    `slice (${NS_CORE_TYPES}) is the other place the name could legitimately live.`,
            );
        }
    }
    // THE THIRD SHAPE A FENCE REACHES A WIDGET BY, and it was the one nothing read. A
    // property write and a construct-props key are both held above; a METHOD CALL was not,
    // and two of them had been wrong in the published gallery for as long as the panes
    // existed — `carousel.addPage(page)`, where `Adw.Carousel` declares `append`, and
    // `box.add(button)`, where `Adw.WrapBox` declares `append` too. Both are a
    // `TypeError: … is not a function` on the first run, which is LOUDER than the silent
    // drop the other two doors have — and that is exactly why nothing had noticed: the
    // gallery's snippets are read, not run, so a line that throws reads the same as a line
    // that works.
    for (const [, variable, method] of fence.body.matchAll(/\b([A-Za-z0-9_$]+)\.([A-Za-z0-9_$]+)\s*\(/g)) {
        const klass = held.get(variable);
        if (klass === undefined) continue;
        calls += 1;
        if (coreMethods.has(method) || membersOf(nsWidgets, klass).has(method)) continue;
        if (isDerivedVerb(nsWidgets, klass, method, layoutAccessors)) continue;
        fail(
            `${where}:${fence.line}`,
            `\`${variable}.${method}(…)\` — ${klass} declares no such method, and neither does the ambient ` +
                `core slice (${NS_CORE_TYPES}). That is a TypeError on the first run. The GIR verb the port ` +
                'actually ships is the usual fix — `append` where a snippet says `add` or `addPage`.',
        );
    }
    return { writes, calls };
}

/**
 * Vectors for {@link constructBagKeys}, run before any fence is read.
 *
 * A key reader that quietly returns nothing reports every bag as clean, which is the
 * vacuous pass this file refuses everywhere else — and the four shapes below are the ones
 * the gallery actually writes, each of which a `\w+:` scan gets wrong: a nested literal
 * whose inner keys belong to no widget, a comment above a key, a string value containing a
 * brace, and property shorthand.
 */
const NS_BAG_FIXTURES = [
    ['new Adw.Avatar()', []],
    ['new Adw.Avatar({ size: 96, text: "Ada" })', ['size', 'text']],
    ['new Adw.SpinRow({ title: "n", adjustment: { lower: 8, upper: 24 } })', ['title', 'adjustment']],
    ['new Adw.Banner({\n// `title` takes plain text\ntitle: "x",\nrevealed: true })', ['title', 'revealed']],
    ['new Adw.Banner({ title: "a { b", buttonLabel: "c" })', ['title', 'buttonLabel']],
    ['new Adw.StatusPage({ iconName: icon, title, description })', ['iconName', 'title', 'description']],
    ['new Adw.AlertDialog("Delete?", "body", { closeResponse: "cancel" })', ['closeResponse']],
    ['new Adw.ToggleGroup({ }); group.setToggles([{ label: "List" }])', []],
];

for (const [source, want] of NS_BAG_FIXTURES) {
    const at = /\bnew\s+[A-Za-z.]+\s*\(/.exec(source);
    const got = constructBagKeys(source, at.index + at[0].length - 1) ?? [];
    if (got.join(',') === want.join(',')) continue;
    fail(
        'nativescript/self-test',
        `constructBagKeys(${JSON.stringify(source)}) read [${got.join(', ')}] and must read ` +
            `[${want.join(', ')}]. The bag reader is wrong, so nothing it says about a fence can be ` +
            'believed — and a reader that finds no key passes every bag in the gallery.',
    );
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

const ledger = existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, 'utf8')) : { exemptions: {} };
const exempt = new Set(Object.keys(ledger.exemptions ?? {}));

// A missing root is "could not look", not "found nothing" — and it crashed with a
// Node stack trace, which reads like a broken gate rather than a bad argument.
for (const [label, dir] of [
    ...DOCS_SECTIONS.map((section) => [`the ${section} gallery pages`, docsDir(section)]),
    ['@gjsify/adwaita-icons', ICONS_PKG],
    ["adwaita-web's scss", WEB_SCSS],
]) {
    if (!existsSync(dir)) {
        console.error(`check-doc-fences: cannot look — ${label} is not at ${dir}. Wrong --root?`);
        process.exit(1);
    }
}

const icons = readIconExports();
const roundTripped = assertKebabRoundTrips(icons);
const webIcons = readWebIconNames();
const styled = readStyledClasses();
const { sources: nsWidgets } = readWidgets(ROOT);
const nsSpellings = readNamespaceSpellings(ROOT);
const nsCoreProperties = readCoreProperties(ROOT);
const nsCoreMethods = readCoreMethods(ROOT);
const nsLayoutAccessors = new Set();
// The `GtkWidget` members every `withSignals` class answers to (`widget-layout.ts`) are applied by
// a mixin, so no class body declares them and the chain reader cannot see them. They are written
// out once, in `GtkWidgetLayoutMembers`; read them from there rather than listing them twice.
const widgetLayoutPath = join(ROOT, 'packages/nativescript-bridge/adwaita/src/widgets/widget-layout.ts');
if (existsSync(widgetLayoutPath)) {
    const layoutText = readFileSync(widgetLayoutPath, 'utf8');
    const start = layoutText.indexOf('export declare abstract class GtkWidgetLayoutMembers');
    const end = start === -1 ? -1 : layoutText.indexOf('\n}', start);
    if (start !== -1 && end !== -1) {
        const members = layoutText.slice(start, end);
        for (const [, door, name] of members.matchAll(/^ {4}(get|set) (\w+)\(/gm)) {
            nsCoreProperties.add(name);
            nsLayoutAccessors.add(`${door} ${name}`);
        }
        for (const [, name] of members.matchAll(/^ {4}(\w+)\(/gm)) nsCoreMethods.add(name);
    }
}

const sources = [
    ...DOCS_SECTIONS.flatMap((section) =>
        readdirSync(docsDir(section))
            .filter((f) => f.endsWith('.mdx'))
            .map((f) => `website/src/content/docs/${section}/${f}`),
    ),
    ...EXTRA_SOURCES,
];

const frameworkSources = existsSync(FRAMEWORKS_DIR)
    ? readdirSync(FRAMEWORKS_DIR)
          .filter((f) => f.endsWith('.mdx') || f.endsWith('.md'))
          .map((f) => `website/src/content/docs/frameworks/${f}`)
    : [];

if (sources.length === 0) {
    console.error('check-doc-fences: found no sources to scan. A scan with nothing to scan proves nothing.');
    process.exit(1);
}

const dir = mkdtempSync(join(tmpdir(), 'gjsify-doc-fences-'));
const oracle = blueprintAvailable(dir);
let snippetFences = 0;
let checkedSnippets = 0;
let tsFences = 0;
let blueprintFences = 0;
let blueprintParsed = 0;
let styledFences = 0;
let nsWrites = 0;
let nsCalls = 0;

try {
    for (const rel of sources) {
        const abs = join(ROOT, rel);
        if (!existsSync(abs)) {
            fail(rel, 'listed as a source and not present');
            continue;
        }
        const text = readFileSync(abs, 'utf8');
        const list = fences(text);
        const parse = fenceParseProblem(text, list);
        if (parse !== null) fail(rel, parse);
        const slots = slotAtLine(text.split('\n'));
        for (const fence of list) {
            if (fence.lang !== 'ts') continue;
            tsFences++;
            checkTsFence(fence, rel, icons);
            // The fence opener sits INSIDE the Fragment, so its own line names the slot.
            if (slots[fence.line] === 'nativescript') {
                {
                    const seen = checkNativescriptFence(
                        fence,
                        rel,
                        nsWidgets,
                        { properties: nsCoreProperties, methods: nsCoreMethods, layoutAccessors: nsLayoutAccessors },
                        nsSpellings,
                    );
                    nsWrites += seen.writes;
                    nsCalls += seen.calls;
                }
            }
        }
        checkIconStrings(text, rel, icons, webIcons, exempt);
        checkClasses(text, rel, styled, webIcons, exempt);
        styledFences += checkStyleTokens(text, rel, list);
        // Stage PARSE, unconditionally — it is the half that has no host requirement.
        blueprintParsed += parseBlueprintFences(list, rel);
        if (oracle.ok) {
            blueprintFences += checkBlueprint(list, rel, dir);
        } else {
            blueprintFences += list.filter((f) => f.lang === 'blueprint').length;
        }
    }
} finally {
    rmSync(dir, { recursive: true, force: true });
}

for (const rel of frameworkSources) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) {
        fail(rel, 'listed as a token-arm source and not present');
        continue;
    }
    const text = readFileSync(abs, 'utf8');
    styledFences += checkStyleTokens(text, rel, fences(text));
}

// ---------------------------------------------------------------------------
// SNIPPETS — a prose code fence that shows its imports must have no name that
// nothing defines.
//
// THE INCIDENT (#1516). `website/src/content/docs/ship/windows.md` and
// `website/src/content/docs/cli-reference.md` shipped the SAME font-registration
// loop, for an unknown length of time, calling `listFontFiles(dir)` — a function
// defined nowhere on either page — with `GLib` unimported in one of them. Copy
// either one, get a `ReferenceError`. Both were fixed by hand (#1512, #1515);
// nothing could have found them. The four arms above read the ADWAITA gallery's
// `blueprint`/`ts`/`tsx`/`nativescript` fences and cannot SEE a `js` or `ts` fence
// in the reference docs at all, and `cli-reference.md` is hand-written — verified:
// no generator, no AUTO-GENERATED banner — which is exactly how two hand-kept
// copies of one snippet drifted apart and then both went stale.
//
// WHY tsc AND NOT AN IDENTIFIER SCAN. #1516 offers a cheaper option — resolve
// identifiers against the packages a fence imports — and warns not to build it
// without measuring its false-positive rate first. MEASURED on this tree, over EVERY
// js/ts/jsx/tsx fence in the docs: a rule flagging every called-but-unbound identifier
// reports a large minority of them, and reading every one, essentially none is a
// defect. They are class methods (`vfunc_startup`, a `constructor`), GJS ambient
// globals (`print`), deliberately elided namespace imports in the `patterns/` pages
// (`GObject`, `Gtk`, `Gio`), compiler-output samples (`_$createElement`) and helpers
// a page says in prose it defines elsewhere. That is the guard-with-more-noise-than-signal
// this repository has switched off before. TypeScript's own binder makes all six
// shapes correct for free.
//
// WHAT SELECTS THE CORPUS: the fence carries at least one `import … from '…'`. A
// snippet that shows its imports is claiming to be a program a reader can run; one
// that elides them is an excerpt, and holding an excerpt to a program's standard is
// exactly where the false positives come from. MEASURED: most fences qualify and
// TS2304 over all of them is **zero** — so this arm starts from a clean, non-empty
// corpus rather than from an exemption list. The two counts are DERIVED and printed
// on every run (`N of M js/ts fence(s) … show their imports`); restating either here
// is a live count in a comment, which drifts unseen.
//
// ONLY TS2304 ("Cannot find name") IS READ, and that is what lets this arm run in
// `tree-checks`, which does no build. An `import { X } from '@gjsify/gtk-host'`
// BINDS `X` whether or not the module resolves; the unresolved module is a separate
// TS2307, and reading it here would turn every fence red on a tree whose `lib/types`
// have not been built yet. Type ERRORS are not read either: a doc snippet elides
// arguments and narrows nothing, and this arm is about the identifier that does not
// exist, not about whether the sample would typecheck in a real project.
//
// IT ASSERTS POSITIVE FACTS BEFORE BELIEVING A CLEAN TREE, the shape
// `scripts/check-changelog-references.mjs` uses: a fixture matrix of the measured
// shapes runs FIRST and any wrong verdict is fatal, so a detector that has quietly
// stopped detecting cannot pass here. The load-bearing control is the GJS ambient
// one: with the `@girs/gjs` reference below removed, `printerr` and `logError` are
// unbound and the matrix says so loudly instead of the arm dying silently. NOT
// `print` — MEASURED, that one is bound by `lib.dom`'s `Window.print()` whatever
// `@girs/gjs` does, which is the DOM blind spot `status/open-todos/README.md` carries and
// exactly why the control cannot be built on it.

/** Every `.md`/`.mdx` under the docs tree — the reference pages included. */
function docPages(dir) {
    const out = [];
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const abs = join(dir, entry.name);
        if (entry.isDirectory()) out.push(...docPages(abs));
        else if (entry.name.endsWith('.md') || entry.name.endsWith('.mdx')) out.push(abs);
    }
    return out;
}

const SNIPPET_LANGS = new Set(['js', 'javascript', 'mjs', 'ts', 'typescript', 'jsx', 'tsx']);

/** A fence that shows its imports is claiming to be a program. See the header. */
const SHOWS_IMPORTS = /^\s*import\s[\s\S]*?\sfrom\s+['"]/m;

/**
 * The measured shapes, with the verdict each one must get.
 *
 * `names` is what TS2304 must report, exactly — an empty array means the fence must
 * come back clean. Fixture 1 is the #1516 incident; fixture 3 is the control that
 * proves the GJS ambient declarations loaded; fixture 4 proves an UNRESOLVED module
 * still binds its imports, which is the property that lets this run before a build.
 */
const SNIPPET_FIXTURES = [
    {
        why: 'the #1516 incident: a helper defined nowhere and an unimported namespace',
        lang: 'ts',
        names: ['GLib', 'listFontFiles'],
        body: [
            "import Gtk from 'gi://Gtk?version=4.0';",
            "const dir = '/usr/share/fonts';",
            'for (const file of listFontFiles(dir)) {',
            '    GLib.build_filenamev([dir, file]);',
            '}',
            'export const w = Gtk;',
        ].join('\n'),
    },
    {
        why: 'the same snippet once it defines what it calls and imports what it uses',
        lang: 'ts',
        names: [],
        body: [
            "import GLib from 'gi://GLib?version=2.0';",
            'function listFontFiles(dir: string): string[] {',
            '    return [dir];',
            '}',
            "const dir = '/usr/share/fonts';",
            'for (const file of listFontFiles(dir)) {',
            '    GLib.build_filenamev([dir, file]);',
            '}',
        ].join('\n'),
    },
    {
        // `printerr` and `logError` come from `@girs/gjs` and from nowhere else, so
        // this fence flags both the moment the ambient reference stops resolving.
        // `print` is deliberately NOT in here: `lib.dom` declares `Window.print()`,
        // so it stays bound with no GJS types at all and would vouch for a reference
        // that had silently gone away.
        why: "CONTROL: GJS's ambient globals must resolve, or every GJS fence would flag `printerr`",
        lang: 'ts',
        names: [],
        body: [
            "import GLib from 'gi://GLib?version=2.0';",
            'printerr(GLib.get_home_dir());',
            'logError(new Error());',
        ].join('\n'),
    },
    {
        why: 'an UNRESOLVED module still binds its imports — why TS2307 is not read',
        lang: 'ts',
        names: [],
        body: [
            "import { thereIsNoSuchPackage } from '@gjsify/definitely-not-published';",
            'thereIsNoSuchPackage();',
        ].join('\n'),
    },
    {
        // The near-miss shape. `logError` is one edit from the DOM's `onerror`, so
        // TypeScript reports it as TS2552 rather than TS2304; a reader of TS2304
        // alone calls this fence clean. Held here in its UNIMPORTED spelling on
        // purpose — the fixture above proves the ambient reference works, this one
        // proves the diagnostic code is read.
        why: 'a name one edit from a DOM global is reported as TS2552, not TS2304',
        lang: 'ts',
        names: ['notWindowOnerror'],
        body: ["import GLib from 'gi://GLib?version=2.0';", 'notWindowOnerror(GLib);'].join('\n'),
    },
    {
        why: 'class members, `this` and `super` — three of the shapes an identifier scan got wrong',
        lang: 'ts',
        names: [],
        body: [
            "import Gtk from 'gi://Gtk?version=4.0';",
            'export class Win extends Gtk.ApplicationWindow {',
            '    vfunc_realize(): void {',
            '        super.vfunc_realize();',
            '        this.wire();',
            '    }',
            '    wire(): void {}',
            '}',
        ].join('\n'),
    },
];

/** `node node_modules/typescript/bin/tsc` — see {@link unboundNames}. */
const TSC_ENTRY = join(ROOT, 'node_modules/typescript/bin/tsc');

/**
 * Typecheck a batch of fences and report, per fence, the names nothing defines.
 *
 * ONE tsc process for the whole batch: 167 fences one at a time is 167 program
 * constructions of the same `lib` files.
 */
function unboundNames(units) {
    const work = mkdtempSync(join(tmpdir(), 'gjsify-doc-snippets-'));
    try {
        for (const unit of units) writeFileSync(join(work, unit.file), `${unit.body}\n`);
        // The GJS ambient globals (`print`, `printerr`, `log`, `logError`, `ARGV`),
        // by FILE PATH. A `types: ['@girs/gjs/gjs']` entry cannot reach them — a
        // `types` name resolves as `<typeRoot>/<name>/index.d.ts`, so the subpath
        // came back TS2688 "Cannot find type definition file", tsc stopped before
        // checking a single fence, and this arm reported a clean corpus it had
        // never read. The fixture matrix is what caught that; the throw below is
        // what stops it recurring.
        writeFileSync(
            join(work, 'gjs-globals.d.ts'),
            `/// <reference path="${join(ROOT, 'node_modules/@girs/gjs/gjs.d.ts').split(sep).join('/')}" />\n`,
        );
        writeFileSync(
            join(work, 'tsconfig.json'),
            JSON.stringify({
                compilerOptions: {
                    noEmit: true,
                    target: 'ES2024',
                    module: 'ESNext',
                    moduleResolution: 'Bundler',
                    // A doc snippet narrows nothing and elides arguments; this arm reads
                    // TS2304 only, and strictness would just slow the program down.
                    strict: false,
                    skipLibCheck: true,
                    lib: ['ES2024', 'DOM'],
                    jsx: 'react-jsx',
                    allowJs: true,
                    checkJs: true,
                    // NOTHING auto-included: `@types/*` in this repo's root would
                    // put Node's globals into a GJS snippet's scope and quietly
                    // vouch for names that are not there at runtime.
                    types: [],
                },
            }),
        );
        // `node node_modules/typescript/bin/tsc`, not the `.bin` shim: the shim is a
        // `.cmd` on Windows and this script is spawned the same way everywhere.
        const result = spawnSync(process.execPath, [TSC_ENTRY, '-p', join(work, 'tsconfig.json')], {
            encoding: 'utf8',
            maxBuffer: 64 * 1024 * 1024,
        });
        const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
        if (result.error) {
            throw new Error(`could not run tsc for the SNIPPETS arm: ${result.error.message}`);
        }
        // A tsc KILLED BY A SIGNAL prints nothing and leaves `error` unset, so its
        // empty output is indistinguishable from a clean corpus — the same silent
        // pass as the TS2688 case below, arriving through the process boundary
        // instead of through the config. The fixture matrix cannot see it either:
        // it is a separate tsc run, and a crash in the docs run comes after it.
        if (result.signal !== null) {
            throw new Error(`tsc was killed by ${result.signal} in the SNIPPETS arm, so no fence was checked`);
        }
        const found = new Map(units.map((unit) => [unit.file, new Map()]));
        for (const line of output.split('\n')) {
            // TS2552 IS THE SAME DIAGNOSTIC with a suggestion attached — "Cannot find
            // name 'logError'. Did you mean 'onerror'?" — and reading only TS2304
            // would have missed every unbound name that happens to be one edit away
            // from a DOM global. Measured: with the ambient reference above removed,
            // `logError` reports TS2552 and `printerr` reports TS2304, from the same
            // three-line fence.
            const diagnostic =
                /^(?:.*[/\\])?([^/\\(]+)\((\d+),\d+\): error TS(?:2304|2552): Cannot find name '([^']+)'/.exec(line);
            if (!diagnostic) continue;
            found.get(diagnostic[1])?.set(diagnostic[3], Number(diagnostic[2]));
        }
        // tsc reports NOTHING for a program it never built. An exit code with no
        // diagnostics at all and no input files is the silent-pass shape.
        // A tsc diagnostic with NO file in front of it is a configuration failure —
        // it stops the program before any fence is checked and leaves stdout with no
        // per-file lines at all, which is indistinguishable from a clean corpus.
        // MEASURED: `error TS2688: Cannot find type definition file` did exactly
        // that here. So it is fatal rather than filtered.
        const configErrors = output.split('\n').filter((line) => /^error TS\d+:/.test(line));
        if (configErrors.length > 0) {
            throw new Error(
                `tsc could not build the SNIPPETS program, so no fence was checked:\n  ${configErrors.join('\n  ')}`,
            );
        }
        return found;
    } finally {
        rmSync(work, { recursive: true, force: true });
    }
}

if (!existsSync(TSC_ENTRY)) {
    // Unlike `blueprint-compiler` (a system package the blueprint arm degrades
    // around), TypeScript is a declared dependency of this repo at a version root
    // AND every workspace pins. Absent means the tree is not installed, and a
    // silent skip would be this arm reporting a clean corpus it never read.
    fail('scan', `TypeScript is not installed at ${TSC_ENTRY.replace(`${ROOT}/`, '')} — the SNIPPETS arm cannot run`);
} else {
    // The matrix FIRST: a detector that has stopped detecting must not reach the docs.
    const fixtureUnits = SNIPPET_FIXTURES.map((fixture, index) => ({
        file: `fixture-${index}.${fixture.lang === 'jsx' || fixture.lang === 'tsx' ? 'tsx' : 'ts'}`,
        body: fixture.body,
    }));
    const fixtureVerdicts = unboundNames(fixtureUnits);
    SNIPPET_FIXTURES.forEach((fixture, index) => {
        const got = [...(fixtureVerdicts.get(fixtureUnits[index].file)?.keys() ?? [])].sort();
        const want = [...fixture.names].sort();
        if (got.join(',') !== want.join(',')) {
            fail(
                'snippets/self-test',
                `the fixture for "${fixture.why}" must report [${want.join(', ')}] and reported ` +
                    `[${got.join(', ')}]. The SNIPPETS detector is wrong, so nothing it says about the ` +
                    'docs can be believed.',
            );
        }
    });

    // ONE UNIT PER PAGE, not per fence: a guide legitimately builds one program up
    // across several fences, and `patterns/bridges.mdx` is the measured instance —
    // it opens an `app` in its first fence and uses it in five more. Per-fence, that
    // page alone reported five names a reader has in scope by the time they get
    // there. The same rule the TOKENS arm already reads ("in the same fence, or
    // earlier on the same page"), and it does not weaken the incident this arm was
    // written for: `listFontFiles` was defined by no fence on either page.
    const snippetUnits = [];
    for (const abs of docPages(join(ROOT, 'website/src/content/docs'))) {
        const rel = abs
            .slice(ROOT.length + 1)
            .split(sep)
            .join('/');
        const text = readFileSync(abs, 'utf8');
        const pageFences = fences(text);
        const parse = fenceParseProblem(text, pageFences);
        if (parse !== null) fail(rel, parse);
        const page = [];
        let anyTsx = false;
        for (const fence of pageFences) {
            const lang = fence.lang.toLowerCase();
            if (!SNIPPET_LANGS.has(lang)) continue;
            snippetFences += 1;
            if (!SHOWS_IMPORTS.test(fence.body)) continue;
            if (lang === 'tsx' || lang === 'jsx') anyTsx = true;
            page.push(`// --- ${rel}:${fence.line} ---\n${fence.body}`);
            checkedSnippets += 1;
        }
        if (page.length === 0) continue;
        snippetUnits.push({
            file: `snippet-${snippetUnits.length}.${anyTsx ? 'tsx' : 'ts'}`,
            body: page.join('\n'),
            where: rel,
        });
    }
    if (snippetUnits.length === 0) {
        fail('scan', 'no import-bearing js/ts fence was found across the docs — the SNIPPETS extractor is broken');
    } else {
        const verdicts = unboundNames(snippetUnits);
        for (const unit of snippetUnits) {
            const unbound = [...(verdicts.get(unit.file) ?? new Map())].sort(([a], [b]) => a.localeCompare(b));
            if (unbound.length === 0) continue;
            // WHICH FENCE, not just which page. A unit is a whole page, so the page
            // alone leaves the reader diffing the fences by hand — which is what the
            // nine fixed in #1516 cost. `// --- <page>:<line> ---` opens every fence
            // in the unit, so the last marker at or above tsc's line IS the fence.
            const markers = unit.body.split('\n').flatMap((line, index) => {
                const marker = /^\/\/ --- (\S+?:\d+) ---$/.exec(line);
                return marker ? [{ at: index + 1, where: marker[1] }] : [];
            });
            const fenceOf = (line) => markers.filter((marker) => marker.at <= line).at(-1)?.where ?? unit.where;
            fail(
                unit.where,
                `this fence shows its imports, so a reader copies it whole — and it uses ` +
                    `${unbound.map(([name, line]) => `\`${name}\` (${fenceOf(line)})`).join(', ')}, ` +
                    'which nothing in it defines or imports. ' +
                    'That is a `ReferenceError` on the first run. Define it, import it, or drop the import line ' +
                    'so the fence reads as the excerpt it is.',
            );
        }
    }
}

// A scan whose corpus is empty reports green while proving nothing — the failure
// class this repository pays most for. Every arm states what it saw.
if (tsFences === 0) fail('scan', 'no `ts` fence was found across every source — the extractor is broken');
if (styledFences === 0) {
    fail('scan', 'no className-bearing tsx fence was found — the TOKENS extractor is broken, not the docs');
}
if (blueprintFences === 0) fail('scan', 'no `blueprint` fence was found — the extractor is broken');
// Stage PARSE has no skip path, so a zero here is not a host telling the truth about itself: it
// is this stage having read nothing while the line above says fences exist.
//
// WHAT THIS CANNOT CATCH, stated so nobody reads it as more: both counters are `fence.lang ===
// 'blueprint'` over the same list, so no .mdx anyone writes can make them differ. It is a CODE
// drift guard — one stage gaining a filter, an early `continue`, a wrong loop — and it is worth
// its two lines for that alone, because such a stage would otherwise go quiet rather than red.
// A check whose trigger nobody can state gets trusted for the wrong reason later.
if (blueprintParsed !== blueprintFences) {
    fail(
        'scan',
        `stage PARSE saw ${blueprintParsed} blueprint fence(s) and stage ORACLE ${blueprintFences}. ` +
            'The two stages read the same list, so a difference is one of them skipping silently.',
    );
}
if (nsWrites === 0) {
    fail(
        'scan',
        'no property write on a constructed NativeScript widget was found in any `nativescript` fence — ' +
            'the extractor is broken, not the docs',
    );
}
if (nsCalls === 0) {
    fail(
        'scan',
        'no method call on a constructed NativeScript widget was found in any `nativescript` fence — ' +
            'the extractor is broken, not the docs',
    );
}

notes.push(`${blueprintParsed} blueprint fence(s) parsed and emitted by @gjsify/blueprint (stage PARSE)`);
if (oracle.ok) {
    notes.push(`${blueprintFences} blueprint fence(s) re-compiled by blueprint-compiler (stage ORACLE)`);
} else {
    notes.push(
        `stage ORACLE SKIPPED: ${blueprintFences} blueprint fence(s) NOT re-compiled — ${oracle.why}. ` +
            'Stage PARSE ran on all of them and the other three arms ran, so this is the ParamSpec ' +
            "validation and the compiler's warnings going unread, not the fences going unchecked. " +
            "main.yml's `tree-checks` job is where this stage is real: the ci-fedora image bakes " +
            'blueprint-compiler, gtk4-devel and gobject-introspection.',
    );
}
notes.push(
    `${tsFences} ts fence(s) resolved against ${roundTripped} glyph exports in ${icons.bySubpath.size} subpaths ` +
        '(all round-tripping camel <-> kebab)',
);
notes.push(
    `${webIcons.size} web ICONS names, ${styled.size} adw- tokens in ${readdirSync(WEB_SCSS).length} scss files`,
);
notes.push(
    `${styledFences} className-bearing tsx fence(s) across the gallery and ${frameworkSources.length} ` +
        'frameworks page(s), each with the token step at or above it',
);
notes.push(
    `${nsWrites} property write(s) and ${nsCalls} method call(s) in nativescript fences held against ` +
        `${nsWidgets.size} widget class(es) ` +
        `and ${nsCoreProperties.size} ambient core name(s)`,
);
notes.push(
    `${checkedSnippets} of ${snippetFences} js/ts fence(s) across the whole docs tree show their imports and ` +
        `were typechecked for unbound names, page by page, after ${SNIPPET_FIXTURES.length} detector fixtures`,
);
if (exempt.size > 0) notes.push(`${exempt.size} exemption(s) from ${LEDGER.replace(`${ROOT}/`, '')}`);

for (const note of notes) console.log(`check-doc-fences: ${note}`);

if (failures.length > 0) {
    console.error(`\ncheck-doc-fences: ${failures.length} problem(s) across ${sources.length} source(s):\n`);
    for (const line of failures) console.error(`  ${line}`);
    console.error(
        '\nEvery one of these is a sample a reader copies. Fix the sample, or — when the\n' +
            `divergence is deliberate — record it in ${LEDGER.replace(`${ROOT}/`, '')} with a reason.`,
    );
    process.exit(1);
}

console.log(`check-doc-fences: OK across ${sources.length} source(s).`);
