// Types for `adwaita-gallery-shared-trees.mjs`, so the TREE DRIVERS can read the corpus
// itself rather than a transcription of it (ADR 0051).
//
// WHY A DECLARATION FILE AND NOT A MOVE. The corpus is authored here because its two
// consumers are plain-Node generators that run in CI jobs with no `node_modules` — a bare
// specifier would not resolve for them. The drivers are TypeScript specs in two packages.
// A declaration beside the source lets both read the SAME file: `tsc` resolves the types
// here and never puts the `.mjs` in its program, so `rootDir` is not crossed, and the test
// bundlers inline the module like any other relative import.
//
// A second transcript of the tree — generated or hand-copied — is the defect ADR 0051
// exists to prevent, so there is deliberately no way to get one.
//
// NOTHING CHECKS THIS FILE AGAINST THE `.mjs`, so it declares ONLY what a TypeScript spec
// imports — every name below is imported by at least one live spec, which makes a rename
// over there a build error over here. A declaration nobody imports has no such backstop: it is a
// claim about the module that can quietly stop being true, which is this file's own failure
// mode. The `.mjs`'s remaining export (`ADWAITA_GALLERY_TREE_DIVERGENCES`) has plain-`.mjs`
// consumers only and is deliberately absent; add one here when, and only when, a spec
// imports it.

/**
 * One node of an authored tree, spelled in GIR class names.
 *
 * A RESTATEMENT, not the original: that is `SharedTreeNode` in
 * `packages/web/adwaita-core/src/conformance/shared-trees.ts`, and the paragraph above is why
 * this file cannot import it. `scripts/check-shared-tree-shape.mjs` holds the two together
 * field by field, so the copy cannot drift in silence.
 */
export interface SharedNode {
    tag: string;
    /** What the node is addressed by from outside the tree. */
    id?: string;
    /** Root only: the composite class the tree defines, where `tag` is the type it extends. */
    template?: string;
    /** `tag` is a class the application registers, in no GIR — ADR 0093. */
    extern?: true;
    slot?: string;
    props?: Record<string, string | number | boolean>;
    /** The child as a page of a `Gtk.Notebook` or `Gtk.Stack`: tab text or title, and a stack page's name. */
    page?: { label?: string; name?: string };
    /** Which of `props` carry an `_()` marking, with `C_()`'s context where there is one. */
    translatable?: Record<string, { context?: string }>;
    /** The style classes the node carries, as a list and in source order — ADR 0068. */
    styleClasses?: string[];
    /** Value-carrying extension blocks, one key per kind — ADR 0072. */
    extensions?: {
        strings?: { value: string; translatable?: { context?: string } }[];
        widgets?: string[];
        responses?: {
            id: string;
            label: string;
            translatable?: { context?: string };
            appearance?: 'suggested' | 'destructive';
            enabled?: boolean;
        }[];
    };
    layout?: Record<string, string | number | boolean>;
    accessibility?: Record<string, { value: string | number | boolean; translatable?: { context?: string } }>;
    /** The signal handlers the node binds, as names — ADR 0093. */
    signals?: {
        name: string;
        detail?: string;
        handler: string;
        object?: string;
        flags?: ('swapped' | 'after' | 'not-swapped')[];
    }[];
    /** The simple binds, keyed by target property — ADR 0093. */
    bindings?: Record<
        string,
        {
            source: string;
            property: string;
            flags?: ('bidirectional' | 'inverted' | 'no-sync-create')[];
        }
    >;
    breakpoints?: {
        id?: string;
        condition: string;
        setters: {
            object: string;
            property: string;
            value: string | number | boolean;
            translatable?: { context?: string };
        }[];
    }[];
    /**
     * Root only: the OBJECT roots the file declares beside this one — `Adw.AlertDialog dialog { }`
     * or `$Learn learn { }` after the template — each a tree of its own (ADR 0093). They share the
     * root's id scope, so a setter or a reference may name one, and a renderer hands the built
     * object back to the code beside the file; none of them is a child of the root.
     */
    siblings?: SharedNode[];
    /**
     * Root only: the root `menu id { }` of the file, by id (ADR 0097 § 1). A `menu-model: id`
     * property stays the scalar id; the builder resolves it here.
     */
    menus?: Record<string, MenuNodeShape[]>;
    /**
     * The menu written AT a property (`menu-model: menu { }`), by property name: the model itself,
     * not an id into `menus` (ADR 0097 § 1).
     */
    menuModels?: Record<string, MenuNodeShape[]>;
    children?: SharedNode[];
}

/** One node of a projected menu: the `AdwMenuNode` of ADR 0042, spelled structurally. */
export type MenuNodeShape =
    | {
          kind: 'item';
          label: string;
          action?: string;
          icon?: string;
          verbIcon?: string;
          accel?: string;
          hiddenWhen?: 'action-disabled' | 'action-missing' | 'macos-menubar';
          custom?: string;
          useMarkup?: boolean;
          id?: string;
      }
    | {
          kind: 'section';
          label?: string;
          displayHint?: 'horizontal-buttons' | 'circular-buttons' | 'inline-buttons';
          textDirection?: 'ltr' | 'rtl' | 'none';
          items: MenuNodeShape[];
      }
    | {
          kind: 'submenu';
          label: string;
          icon?: string;
          submenuAction?: string;
          macosSpecial?: string;
          items: MenuNodeShape[];
      };

/** One gallery block whose widget tree is authored once. */
export interface SharedTree {
    /** The `<AdwWidget title="…">` this belongs to, e.g. `Adw.Banner`. */
    widget: string;
    /** The gallery page it sits on. */
    page: string;
    root: SharedNode;
}

export declare const ADWAITA_GALLERY_SHARED_TREES: readonly SharedTree[];

// `hostTagOf`/`attributeOf` used to be declared here too. No TypeScript spec imports them
// from this `.mjs` any more — `packages/web/adwaita-web/src/shared-trees.spec.ts` now reads
// the published originals from `@gjsify/adwaita-core/tags` — so per the rule above (this
// file declares ONLY what a live spec imports) they are gone. The `.mjs` still exports its
// own restatement of both, for `gtkHostTree` below and for the plain-Node readers named in
// `scripts/check-tag-case-rules.mjs`.

/** The shared block in `gtk-host` tags. */
export declare const gtkHostTree: (widget: string) => SharedTree;

/**
 * The shared block as the NativeScript dialect needs it — the GIR class names unchanged.
 *
 * The identity today, and declared rather than assumed for exactly that reason: the port's
 * widget classes already carry the GIR names the corpus is authored in (ADR 0034 clause 1),
 * so this emitter has nothing to transform. Its tree driver reads it anyway, so the day that
 * stops being true the driver follows instead of quietly building the old spelling.
 */
export declare const nativeScriptTree: (widget: string) => SharedTree;
