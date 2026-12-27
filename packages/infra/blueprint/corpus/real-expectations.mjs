// WHAT THE SHIPPED `.blp` FILES SHOULD PROJECT TO, WRITTEN BY HAND
//
// The companion of `expectations.mjs`, for the other half of the corpus. That file
// holds one small file per LANGUAGE RULE; this one holds every `.blp` a shipped
// build already compiles, which ADR 0053 clause 6 keeps as the probe against reality —
// a corpus written by the person who will write the parser proves that person
// self-consistent and nothing else.
//
// Written under the same discipline: by reading the `.blp` and the `SharedNode`
// contract, never by compiling anything, and never by shaping a tree to match a golden
// under `real/`. The goldens were consulted for one thing only, the SPELLING of a class
// name — `Adw.Bin` is `AdwBin` and `ToggleButton` is `GtkToggleButton` — because a typo
// there would fail for a reason that has nothing to do with the projection.
//
// THE TYPEDEFS ARE IMPORTED, NOT RESTATED
//
// `LossKind` is a closed vocabulary, and `check-blueprint-corpus.mjs` already holds a
// runtime copy of it that its own comment says is kept in step BY HAND. A third copy
// here would be the one that drifts: it could admit a kind the rules file never
// declared, and nothing would say so. So this file imports and adds no vocabulary.
//
// One field is used differently, and deliberately. Under `RULE_EXPECTATIONS` `file` is
// a name under `rules/`; here it is the repo-relative `source` from
// `CORPUS_REAL_FILES`, because these files are referenced where they live rather than
// copied. The slug is the name of the GOLDEN, not of the subject.
//
// WHAT THE REAL FILES ADD TO THE FOUR FINDINGS IN `expectations.mjs`
//
// Those four hold here and are not repeated per entry. Four more only real files show:
//
//  1. A BARE TYPE NAME RESOLVES AGAINST Gtk, AND ONLY Gtk. Three files write
//     `ToggleButton sidebarToggleButton {` with no namespace, and the tag here is
//     `GtkToggleButton`. So a projection that reads only the token cannot produce the
//     tag: it needs the GIR. What it does NOT need is the import list. Measured on
//     0.20.4: a bare `Bin` is refused as "Namespace Gtk does not contain a type called
//     Bin" even with `using Adw 1;` in the file, and every file must open with `using
//     Gtk` anyway. `24-unqualified-type.blp` was written for this after the eleven
//     turned it up.
//
//  2. TWO SIBLINGS CAN CARRY THE SAME `slot`. `[end]` appears twice under one
//     `Adw.HeaderBar` and `[start]` twice under one `Gtk.ActionBar`, while `content:`
//     may appear at most once. Finding 1 of `expectations.mjs` says `slot` cannot say
//     WHICH construct it came from; this says the two constructs also differ in
//     cardinality, and the shape records neither.
//
//  3. THE ROOT TAG OF A TEMPLATE FILE CAN NAME A WRAPPER, NOT THE SUBJECT. Both
//     `adw-blueprint-layout` files project to `AdwBin` because their own comments
//     record that `AdwHeaderBar` and `AdwToolbarView` are FINAL types and cannot be a
//     template parent. The widget each file is about sits one level down at
//     `slot: 'child'`, so the root tag is a GTK restriction showing through.
//
//     WHAT THE FILE IS ABOUT IS NOW SAID OUT LOUD, and this finding is why ADR 0066 made
//     `template` a field rather than leaving the class to be inferred from the tag. The
//     root here is `{ tag: 'AdwBin', template: 'GalleryHeaderBar' }`: the restriction is
//     still visible in the tag, and the subject is no longer missing beside it.
//
//  4. DROPPING BOTH ENDS OF A MUTUAL BINDING LEAVES A TREE THAT IS WHOLE AND INERT.
//     `13-binding.blp` loses a PROPERTY, so its projection is visibly short of the
//     source. In the three split-view files the two bindings are each other's mirror —
//     `active: bind splitView.show-sidebar` and `show-sidebar: bind
//     sidebarToggleButton.active` — and neither property is written any other way, so
//     nothing is missing from the projected tree and the toggle button controls
//     nothing. A loss that leaves no gap is the one no reader of the tree will notice.
//
// AND ONE NUMBER OF ADR 0053'S CENSUS IS OFF
//
// Its § Context row for object ids reads "41 of those". The ids declared below are 48,
// counted one per `Type id {` line plus the ids written on a property-assigned object
// (`content: Gtk.Box canvasContainer {`, which a grep for a leading type token misses). 48
// is the number to carry: it is the one an entry here names node by node, so it is the one
// that fails loudly when a file changes. They were 47 `object-id` LOSSES until ADR 0066 made
// them `id` fields, and the count moved by one because the twelfth file arrived with the
// same PR that stopped them being losses.
//
// The two conventions both files follow — which line a loss names, and that `children`
// is in source order — are stated once, in the header of `expectations.mjs`.
//
// @import {CorpusExpectation} from './expectations.mjs'

/** @type {readonly CorpusExpectation[]} */
export const REAL_EXPECTATIONS = [
    {
        file: 'showcases/dom/canvas2d-fireworks/src/gjs/fireworks-window.blp',
        node: {
            tag: 'AdwApplicationWindow',
            template: 'FireworksWindow',
            props: { 'default-width': 1100, 'default-height': 700, title: 'Fireworks — Canvas 2D' },
            breakpoints: [
                {
                    condition: 'max-width: 799sp',
                    setters: [
                        { object: 'splitView', property: 'collapsed', value: true },
                        { object: 'splitView', property: 'show-sidebar', value: false },
                    ],
                },
                {
                    condition: 'min-width: 800sp',
                    setters: [
                        { object: 'splitView', property: 'collapsed', value: false },
                        { object: 'splitView', property: 'show-sidebar', value: true },
                    ],
                },
            ],
            children: [
                {
                    tag: 'GtkBox',
                    slot: 'content',
                    props: { orientation: 'vertical' },
                    children: [
                        {
                            tag: 'AdwHeaderBar',
                            children: [
                                {
                                    tag: 'GtkToggleButton',
                                    id: 'sidebarToggleButton',
                                    slot: 'start',
                                    props: { 'icon-name': 'sidebar-show-symbolic', 'tooltip-text': 'Toggle Sidebar' },
                                    bindings: { active: { source: 'splitView', property: 'show-sidebar' } },
                                },
                                {
                                    tag: 'GtkButton',
                                    id: 'pauseButton',
                                    slot: 'end',
                                    props: {
                                        'icon-name': 'media-playback-pause-symbolic',
                                        'tooltip-text': 'Pause Rendering',
                                    },
                                },
                            ],
                        },
                        {
                            tag: 'AdwOverlaySplitView',
                            id: 'splitView',
                            props: {
                                'sidebar-width-fraction': 0.3,
                                'min-sidebar-width': 280,
                                'max-sidebar-width': 400,
                            },
                            bindings: { 'show-sidebar': { source: 'sidebarToggleButton', property: 'active' } },
                            children: [
                                {
                                    tag: 'GtkScrolledWindow',
                                    slot: 'sidebar',
                                    props: { 'hscrollbar-policy': 'never' },
                                    children: [
                                        {
                                            tag: 'GtkBox',
                                            props: {
                                                orientation: 'vertical',
                                                spacing: 12,
                                                'margin-top': 12,
                                                'margin-bottom': 12,
                                                'margin-start': 12,
                                                'margin-end': 12,
                                            },
                                            children: [
                                                {
                                                    tag: 'AdwPreferencesGroup',
                                                    props: { title: 'Fireworks' },
                                                    children: [
                                                        {
                                                            tag: 'AdwSpinRow',
                                                            id: 'particleCountRow',
                                                            props: { title: 'Particle Count' },
                                                        },
                                                        {
                                                            tag: 'AdwSpinRow',
                                                            id: 'autoIntervalRow',
                                                            props: { title: 'Auto Interval (ms)' },
                                                        },
                                                        {
                                                            tag: 'AdwSpinRow',
                                                            id: 'maxBurstRadiusRow',
                                                            props: { title: 'Max Burst Radius' },
                                                        },
                                                        {
                                                            tag: 'AdwSwitchRow',
                                                            id: 'autoFireworksRow',
                                                            props: { title: 'Auto Fireworks', active: true },
                                                        },
                                                    ],
                                                },
                                            ],
                                        },
                                    ],
                                },
                                {
                                    tag: 'GtkBox',
                                    id: 'canvasContainer',
                                    slot: 'content',
                                    props: { hexpand: true, vexpand: true },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
        lost: [],
        note: 'Line 32 writes `ToggleButton` with no namespace and this says `GtkToggleButton` — see finding 1 in the header of this file. `sidebar-width-fraction: 0.30` says `0.3` for the reason `17-numeric-forms.blp` gives.',
    },
    {
        file: 'showcases/dom/excalibur-jelly-jumper/src/gjs/jelly-jumper-window.blp',
        node: {
            tag: 'AdwApplicationWindow',
            template: 'JellyJumperWindow',
            props: { 'default-width': 1280, 'default-height': 720, title: 'Jelly Jumper — Excalibur.js' },
            children: [
                {
                    tag: 'GtkBox',
                    slot: 'content',
                    props: { orientation: 'vertical' },
                    children: [
                        {
                            tag: 'AdwHeaderBar',
                            children: [
                                {
                                    tag: 'GtkButton',
                                    id: 'pauseButton',
                                    slot: 'end',
                                    props: {
                                        'icon-name': 'media-playback-pause-symbolic',
                                        'tooltip-text': 'Pause Game',
                                    },
                                },
                                {
                                    tag: 'GtkButton',
                                    id: 'audioButton',
                                    slot: 'end',
                                    props: { 'icon-name': 'audio-volume-high-symbolic', 'tooltip-text': 'Mute Audio' },
                                },
                            ],
                        },
                        { tag: 'GtkBox', id: 'canvasContainer', props: { hexpand: true, vexpand: true } },
                    ],
                },
            ],
        },
        lost: [],
        note: 'The two buttons both carry `slot: end` and their ORDER is load-bearing — measured on libadwaita 1.9, `AdwHeaderBar` PREPENDS into its end box, so the second `[end]` child (audio) sits LEFT of the first (pause). See finding 2 in the header of this file.',
    },
    {
        file: 'showcases/dom/three-geometry-teapot/src/gjs/teapot-window.blp',
        node: {
            tag: 'AdwApplicationWindow',
            template: 'TeapotWindow',
            props: { 'default-width': 1100, 'default-height': 700, title: 'Three.js Teapot' },
            breakpoints: [
                {
                    condition: 'max-width: 799sp',
                    setters: [
                        { object: 'splitView', property: 'collapsed', value: true },
                        { object: 'splitView', property: 'show-sidebar', value: false },
                    ],
                },
                {
                    condition: 'min-width: 800sp',
                    setters: [
                        { object: 'splitView', property: 'collapsed', value: false },
                        { object: 'splitView', property: 'show-sidebar', value: true },
                    ],
                },
            ],
            children: [
                {
                    tag: 'GtkBox',
                    slot: 'content',
                    props: { orientation: 'vertical' },
                    children: [
                        {
                            tag: 'AdwHeaderBar',
                            children: [
                                {
                                    tag: 'GtkToggleButton',
                                    id: 'sidebarToggleButton',
                                    slot: 'start',
                                    props: { 'icon-name': 'sidebar-show-symbolic', 'tooltip-text': 'Toggle Sidebar' },
                                    bindings: { active: { source: 'splitView', property: 'show-sidebar' } },
                                },
                                {
                                    tag: 'GtkButton',
                                    id: 'pauseButton',
                                    slot: 'end',
                                    props: {
                                        'icon-name': 'media-playback-pause-symbolic',
                                        'tooltip-text': 'Pause Rendering',
                                    },
                                },
                            ],
                        },
                        {
                            tag: 'AdwOverlaySplitView',
                            id: 'splitView',
                            props: {
                                'sidebar-width-fraction': 0.3,
                                'min-sidebar-width': 280,
                                'max-sidebar-width': 400,
                            },
                            bindings: { 'show-sidebar': { source: 'sidebarToggleButton', property: 'active' } },
                            children: [
                                {
                                    tag: 'GtkScrolledWindow',
                                    slot: 'sidebar',
                                    props: { 'hscrollbar-policy': 'never' },
                                    children: [
                                        {
                                            tag: 'GtkBox',
                                            props: {
                                                orientation: 'vertical',
                                                spacing: 12,
                                                'margin-top': 12,
                                                'margin-bottom': 12,
                                                'margin-start': 12,
                                                'margin-end': 12,
                                            },
                                            children: [
                                                {
                                                    tag: 'AdwPreferencesGroup',
                                                    props: { title: 'Geometry' },
                                                    children: [
                                                        {
                                                            tag: 'AdwComboRow',
                                                            id: 'tessRow',
                                                            props: { title: 'Tessellation Level' },
                                                        },
                                                        {
                                                            tag: 'AdwSwitchRow',
                                                            id: 'lidRow',
                                                            props: { title: 'Display Lid', active: true },
                                                        },
                                                        {
                                                            tag: 'AdwSwitchRow',
                                                            id: 'bodyRow',
                                                            props: { title: 'Display Body', active: true },
                                                        },
                                                        {
                                                            tag: 'AdwSwitchRow',
                                                            id: 'bottomRow',
                                                            props: { title: 'Display Bottom', active: true },
                                                        },
                                                        {
                                                            tag: 'AdwSwitchRow',
                                                            id: 'fitLidRow',
                                                            props: { title: 'Snug Lid', active: false },
                                                        },
                                                        {
                                                            tag: 'AdwSwitchRow',
                                                            id: 'nonblinnRow',
                                                            props: { title: 'Original Scale', active: false },
                                                        },
                                                    ],
                                                },
                                                {
                                                    tag: 'AdwPreferencesGroup',
                                                    props: { title: 'Material' },
                                                    children: [
                                                        {
                                                            tag: 'AdwComboRow',
                                                            id: 'shadingRow',
                                                            props: { title: 'Shading' },
                                                        },
                                                    ],
                                                },
                                            ],
                                        },
                                    ],
                                },
                                {
                                    tag: 'GtkBox',
                                    id: 'glAreaContainer',
                                    slot: 'content',
                                    props: { hexpand: true, vexpand: true },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
        lost: [],
    },
    {
        file: 'showcases/dom/three-loader-ldraw/src/gjs/ldraw-window.blp',
        node: {
            tag: 'AdwApplicationWindow',
            template: 'LDrawWindow',
            props: { 'default-width': 1100, 'default-height': 700, title: 'LDraw Loader' },
            breakpoints: [
                {
                    condition: 'max-width: 799sp',
                    setters: [
                        { object: 'splitView', property: 'collapsed', value: true },
                        { object: 'splitView', property: 'show-sidebar', value: false },
                    ],
                },
                {
                    condition: 'min-width: 800sp',
                    setters: [
                        { object: 'splitView', property: 'collapsed', value: false },
                        { object: 'splitView', property: 'show-sidebar', value: true },
                    ],
                },
            ],
            children: [
                {
                    tag: 'GtkBox',
                    slot: 'content',
                    props: { orientation: 'vertical' },
                    children: [
                        {
                            tag: 'AdwHeaderBar',
                            children: [
                                {
                                    tag: 'GtkToggleButton',
                                    id: 'sidebarToggleButton',
                                    slot: 'start',
                                    props: { 'icon-name': 'sidebar-show-symbolic', 'tooltip-text': 'Toggle Sidebar' },
                                    bindings: { active: { source: 'splitView', property: 'show-sidebar' } },
                                },
                            ],
                        },
                        {
                            tag: 'AdwOverlaySplitView',
                            id: 'splitView',
                            props: {
                                'sidebar-width-fraction': 0.3,
                                'min-sidebar-width': 280,
                                'max-sidebar-width': 400,
                            },
                            bindings: { 'show-sidebar': { source: 'sidebarToggleButton', property: 'active' } },
                            children: [
                                {
                                    tag: 'GtkScrolledWindow',
                                    slot: 'sidebar',
                                    props: { 'hscrollbar-policy': 'never' },
                                    children: [
                                        {
                                            tag: 'GtkBox',
                                            props: {
                                                orientation: 'vertical',
                                                spacing: 12,
                                                'margin-top': 12,
                                                'margin-bottom': 12,
                                                'margin-start': 12,
                                                'margin-end': 12,
                                            },
                                            children: [
                                                {
                                                    tag: 'AdwPreferencesGroup',
                                                    props: { title: 'Model' },
                                                    children: [
                                                        {
                                                            tag: 'AdwComboRow',
                                                            id: 'modelRow',
                                                            props: { title: 'Model' },
                                                        },
                                                    ],
                                                },
                                                {
                                                    tag: 'AdwPreferencesGroup',
                                                    props: { title: 'Rendering' },
                                                    children: [
                                                        {
                                                            tag: 'AdwSwitchRow',
                                                            id: 'flatColorsRow',
                                                            props: { title: 'Flat Colors' },
                                                        },
                                                        {
                                                            tag: 'AdwSwitchRow',
                                                            id: 'mergeModelRow',
                                                            props: { title: 'Merge Model' },
                                                        },
                                                        {
                                                            tag: 'AdwSwitchRow',
                                                            id: 'smoothNormalsRow',
                                                            props: { title: 'Smooth Normals', active: true },
                                                        },
                                                    ],
                                                },
                                                {
                                                    tag: 'AdwPreferencesGroup',
                                                    props: { title: 'Display' },
                                                    children: [
                                                        {
                                                            tag: 'AdwSpinRow',
                                                            id: 'buildingStepRow',
                                                            props: { title: 'Building Step' },
                                                        },
                                                        {
                                                            tag: 'AdwSwitchRow',
                                                            id: 'displayLinesRow',
                                                            props: { title: 'Display Lines', active: true },
                                                        },
                                                        {
                                                            tag: 'AdwSwitchRow',
                                                            id: 'conditionalLinesRow',
                                                            props: { title: 'Conditional Lines', active: true },
                                                        },
                                                    ],
                                                },
                                            ],
                                        },
                                    ],
                                },
                                {
                                    tag: 'GtkBox',
                                    id: 'glAreaContainer',
                                    slot: 'content',
                                    props: { hexpand: true, vexpand: true },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
        lost: [],
        note: 'Same 800sp overlay-sidebar shape as the teapot and pixel showcases.',
    },
    {
        file: 'showcases/dom/three-postprocessing-pixel/src/gjs/pixel-window.blp',
        node: {
            tag: 'AdwApplicationWindow',
            template: 'PixelWindow',
            props: { 'default-width': 1100, 'default-height': 700, title: 'Pixel Post-Processing' },
            breakpoints: [
                {
                    condition: 'max-width: 799sp',
                    setters: [
                        { object: 'splitView', property: 'collapsed', value: true },
                        { object: 'splitView', property: 'show-sidebar', value: false },
                    ],
                },
                {
                    condition: 'min-width: 800sp',
                    setters: [
                        { object: 'splitView', property: 'collapsed', value: false },
                        { object: 'splitView', property: 'show-sidebar', value: true },
                    ],
                },
            ],
            children: [
                {
                    tag: 'GtkBox',
                    slot: 'content',
                    props: { orientation: 'vertical' },
                    children: [
                        {
                            tag: 'AdwHeaderBar',
                            children: [
                                {
                                    tag: 'GtkToggleButton',
                                    id: 'sidebarToggleButton',
                                    slot: 'start',
                                    props: { 'icon-name': 'sidebar-show-symbolic', 'tooltip-text': 'Toggle Sidebar' },
                                    bindings: { active: { source: 'splitView', property: 'show-sidebar' } },
                                },
                                {
                                    tag: 'GtkButton',
                                    id: 'pauseButton',
                                    slot: 'end',
                                    props: {
                                        'icon-name': 'media-playback-pause-symbolic',
                                        'tooltip-text': 'Pause Rendering',
                                    },
                                },
                            ],
                        },
                        {
                            tag: 'AdwOverlaySplitView',
                            id: 'splitView',
                            props: {
                                'sidebar-width-fraction': 0.3,
                                'min-sidebar-width': 280,
                                'max-sidebar-width': 400,
                            },
                            bindings: { 'show-sidebar': { source: 'sidebarToggleButton', property: 'active' } },
                            children: [
                                {
                                    tag: 'GtkScrolledWindow',
                                    slot: 'sidebar',
                                    props: { 'hscrollbar-policy': 'never' },
                                    children: [
                                        {
                                            tag: 'GtkBox',
                                            props: {
                                                orientation: 'vertical',
                                                spacing: 12,
                                                'margin-top': 12,
                                                'margin-bottom': 12,
                                                'margin-start': 12,
                                                'margin-end': 12,
                                            },
                                            children: [
                                                {
                                                    tag: 'AdwPreferencesGroup',
                                                    props: { title: 'Post-Processing' },
                                                    children: [
                                                        {
                                                            tag: 'AdwSpinRow',
                                                            id: 'pixelSizeRow',
                                                            props: { title: 'Pixel Size' },
                                                        },
                                                        {
                                                            tag: 'AdwSpinRow',
                                                            id: 'normalEdgeRow',
                                                            props: { title: 'Normal Edge' },
                                                        },
                                                        {
                                                            tag: 'AdwSpinRow',
                                                            id: 'depthEdgeRow',
                                                            props: { title: 'Depth Edge' },
                                                        },
                                                        {
                                                            tag: 'AdwSwitchRow',
                                                            id: 'pixelAlignRow',
                                                            props: { title: 'Pixel-Aligned Panning', active: true },
                                                        },
                                                    ],
                                                },
                                            ],
                                        },
                                    ],
                                },
                                {
                                    tag: 'GtkBox',
                                    id: 'glAreaContainer',
                                    slot: 'content',
                                    props: { hexpand: true, vexpand: true },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
        lost: [],
    },
    {
        file: 'showcases/gtk/adw-blueprint-layout/src/header-bar.blp',
        node: {
            tag: 'AdwBin',
            template: 'GalleryHeaderBar',
            children: [
                {
                    tag: 'AdwHeaderBar',
                    slot: 'child',
                    children: [
                        {
                            tag: 'AdwWindowTitle',
                            slot: 'title-widget',
                            props: { title: 'Text Editor', subtitle: 'notes.md' },
                            translatable: { title: {} },
                        },
                        {
                            tag: 'GtkButton',
                            slot: 'start',
                            props: { 'icon-name': 'go-previous-symbolic', 'tooltip-text': 'Back' },
                            translatable: { 'tooltip-text': {} },
                            styleClasses: ['flat'],
                        },
                        {
                            tag: 'GtkMenuButton',
                            id: 'menuButton',
                            slot: 'end',
                            props: { 'icon-name': 'open-menu-symbolic', 'tooltip-text': 'Main Menu' },
                            translatable: { 'tooltip-text': {} },
                            styleClasses: ['flat'],
                        },
                    ],
                },
            ],
        },
        lost: [],
        note: 'The root tag is `AdwBin` and the file is about the header bar under it — see finding 3 in the header of this file. `subtitle: "notes.md"` on line 10 is the one caption here that is NOT translatable, and the projection spells it exactly like the three that are — but no longer silently: the marking beside `props` is now what tells them apart. Lossless since ADR 0068 carried the two `flat` style classes, and this is one of the two `.blp` written as a REUSABLE WIDGET rather than as a window, so it is the pair ADR 0062 named as the proof case for composition.',
    },
    {
        file: 'showcases/gtk/adw-blueprint-layout/src/toolbar-view.blp',
        node: {
            tag: 'AdwBin',
            template: 'GalleryToolbarView',
            children: [
                {
                    tag: 'AdwToolbarView',
                    slot: 'child',
                    children: [
                        {
                            tag: 'AdwHeaderBar',
                            slot: 'top',
                            children: [
                                {
                                    tag: 'AdwWindowTitle',
                                    slot: 'title-widget',
                                    props: { title: 'Documents', subtitle: '12 items' },
                                    translatable: { title: {}, subtitle: {} },
                                },
                            ],
                        },
                        {
                            tag: 'AdwStatusPage',
                            slot: 'content',
                            props: {
                                'icon-name': 'folder-documents-symbolic',
                                title: 'Your library',
                                description: 'Content sits between the toolbars and scrolls independently of them.',
                            },
                            translatable: { title: {}, description: {} },
                        },
                        {
                            tag: 'GtkActionBar',
                            slot: 'bottom',
                            children: [
                                {
                                    tag: 'GtkButton',
                                    slot: 'start',
                                    props: { 'icon-name': 'list-add-symbolic', 'tooltip-text': 'Add' },
                                    translatable: { 'tooltip-text': {} },
                                    styleClasses: ['flat'],
                                },
                                {
                                    tag: 'GtkButton',
                                    slot: 'start',
                                    props: { 'icon-name': 'list-remove-symbolic', 'tooltip-text': 'Remove' },
                                    translatable: { 'tooltip-text': {} },
                                    styleClasses: ['flat'],
                                },
                                {
                                    tag: 'GtkLabel',
                                    slot: 'center',
                                    props: { label: 'Selection: none' },
                                    translatable: { label: {} },
                                },
                                {
                                    tag: 'GtkButton',
                                    slot: 'end',
                                    props: { 'icon-name': 'send-to-symbolic', 'tooltip-text': 'Share' },
                                    translatable: { 'tooltip-text': {} },
                                    styleClasses: ['flat'],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
        lost: [],
        note: 'Three slot spellings under `AdwToolbarView` — `top`, `content`, `bottom` — of which only `content` came from a property, and four more slotted children under the action bar below it (`start` twice, `center`, `end`). Nothing in the projected tree says which came from a bracket. The one shipped file that carries NO object id — its single child is reached by position — and lossless since ADR 0068 carried its three `flat` buttons.',
    },
    {
        file: 'showcases/gtk/effect-adw-services/src/window.blp',
        node: {
            tag: 'AdwApplicationWindow',
            template: 'EffectServicesWindow',
            props: { title: 'Effect services', 'default-width': 620, 'default-height': 640 },
            translatable: { title: {} },
            children: [
                {
                    tag: 'AdwToolbarView',
                    slot: 'content',
                    children: [
                        {
                            tag: 'AdwHeaderBar',
                            slot: 'top',
                            children: [
                                {
                                    tag: 'AdwWindowTitle',
                                    slot: 'title-widget',
                                    props: { title: 'Effect services', subtitle: 'effect/FileSystem over Gio.File' },
                                    translatable: { title: {}, subtitle: {} },
                                },
                            ],
                        },
                        {
                            tag: 'GtkScrolledWindow',
                            slot: 'content',
                            props: { 'hscrollbar-policy': 'never' },
                            children: [
                                {
                                    tag: 'AdwClamp',
                                    props: { 'maximum-size': 560 },
                                    children: [
                                        {
                                            tag: 'GtkBox',
                                            props: {
                                                orientation: 'vertical',
                                                spacing: 18,
                                                'margin-top': 24,
                                                'margin-bottom': 24,
                                                'margin-start': 12,
                                                'margin-end': 12,
                                            },
                                            children: [
                                                {
                                                    tag: 'AdwPreferencesGroup',
                                                    props: {
                                                        title: 'Read a directory',
                                                        description:
                                                            'Every keystroke is a Stream element; the read runs as a fiber owned by this window.',
                                                    },
                                                    translatable: { title: {}, description: {} },
                                                    children: [
                                                        {
                                                            tag: 'AdwEntryRow',
                                                            id: 'pathRow',
                                                            props: { title: 'Path' },
                                                            translatable: { title: {} },
                                                        },
                                                    ],
                                                },
                                                {
                                                    tag: 'AdwPreferencesGroup',
                                                    id: 'resultGroup',
                                                    props: { title: 'Entries' },
                                                    translatable: { title: {} },
                                                    children: [
                                                        {
                                                            tag: 'AdwActionRow',
                                                            id: 'statusRow',
                                                            props: { title: 'Waiting', subtitle: 'Type a path above.' },
                                                            translatable: { title: {}, subtitle: {} },
                                                        },
                                                    ],
                                                },
                                                {
                                                    tag: 'AdwPreferencesGroup',
                                                    props: { title: 'Fiber activity' },
                                                    translatable: { title: {} },
                                                    children: [
                                                        {
                                                            tag: 'AdwActionRow',
                                                            id: 'fibersRow',
                                                            props: { title: 'Reads started', subtitle: '0' },
                                                            translatable: { title: {} },
                                                        },
                                                        {
                                                            tag: 'AdwActionRow',
                                                            id: 'interruptedRow',
                                                            props: {
                                                                title: 'Superseded and interrupted',
                                                                subtitle: '0',
                                                            },
                                                            translatable: { title: {} },
                                                        },
                                                    ],
                                                },
                                            ],
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
        lost: [],
        note: 'The file states in its own header that it exists so that every caption is reachable by xgettext. Twelve `_()` markings, and this projection used to be where all twelve stopped being reachable. It is now the largest shipped `.blp` that projects with NO loss at all, and the only one whose captions the tree still describes as translatable — the two `subtitle: "0"` on the fiber rows are the control: they are spelled like the twelve and marked like neither.',
    },
    {
        file: 'templates/adw-canvas2d/src/main-window.blp',
        node: {
            tag: 'AdwApplicationWindow',
            template: 'MainWindow',
            props: { 'default-width': 800, 'default-height': 600, title: 'new-gjsify-app — Canvas 2D' },
            children: [
                {
                    tag: 'GtkBox',
                    slot: 'content',
                    props: { orientation: 'vertical' },
                    children: [
                        { tag: 'AdwHeaderBar' },
                        { tag: 'GtkBox', id: 'canvasContainer', props: { hexpand: true, vexpand: true } },
                    ],
                },
            ],
        },
        lost: [],
        note: 'The three `templates/*/src/main-window.blp` differ in one string, so this tree is also the next two with the title changed. Three entries, one shape: a parser that passes here passes all three, and the fifty-six probes are fewer than thirty-four distinct probes.',
    },
    {
        file: 'templates/adw-game/src/main-window.blp',
        node: {
            tag: 'AdwApplicationWindow',
            template: 'MainWindow',
            props: { 'default-width': 800, 'default-height': 600, title: 'new-gjsify-app — Game' },
            children: [
                {
                    tag: 'GtkBox',
                    slot: 'content',
                    props: { orientation: 'vertical' },
                    children: [
                        { tag: 'AdwHeaderBar' },
                        { tag: 'GtkBox', id: 'canvasContainer', props: { hexpand: true, vexpand: true } },
                    ],
                },
            ],
        },
        lost: [],
    },
    {
        file: 'templates/adw-webgl/src/main-window.blp',
        node: {
            tag: 'AdwApplicationWindow',
            template: 'MainWindow',
            props: { 'default-width': 800, 'default-height': 600, title: 'new-gjsify-app — WebGL' },
            children: [
                {
                    tag: 'GtkBox',
                    slot: 'content',
                    props: { orientation: 'vertical' },
                    children: [
                        { tag: 'AdwHeaderBar' },
                        { tag: 'GtkBox', id: 'canvasContainer', props: { hexpand: true, vexpand: true } },
                    ],
                },
            ],
        },
        lost: [],
    },
    {
        file: 'templates/gtk-minimal/src/main-window.blp',
        node: {
            tag: 'GtkApplicationWindow',
            template: 'MainWindow',
            props: { title: 'new-gjsify-app', 'default-width': 480, 'default-height': 280 },
            children: [
                {
                    tag: 'GtkBox',
                    slot: 'child',
                    props: {
                        orientation: 'vertical',
                        spacing: 12,
                        'margin-top': 24,
                        'margin-bottom': 24,
                        'margin-start': 24,
                        'margin-end': 24,
                    },
                    children: [
                        {
                            tag: 'GtkLabel',
                            props: { label: 'Hello from gjsify!' },
                            translatable: { label: {} },
                            styleClasses: ['title-2'],
                        },
                        { tag: 'GtkLabel', id: 'hint', props: { xalign: 0.5 }, styleClasses: ['demo-status'] },
                    ],
                },
            ],
        },
        lost: [
            {
                kind: 'comment',
                line: 17,
                detail: "comment lines in two blocks, saying why the tree lives here rather than in the callback that used to build it, and that the hint label's class is the contract with `src/style.css`; neither exit carries them",
            },
        ],
        note: 'The first probe that is neither Adwaita nor a showcase: plain `Gtk.ApplicationWindow`, `child:` rather than `content:`, and the only real file whose caption is the POINT — it was converted from a TypeScript `new Gtk.Label({ label: ... })` that xgettext could not see. Dropping the marking here turned the conversion back into the thing it replaced, which is the argument ADR 0067 § 2 makes from this one line. The `comment` loss is all that is left, and it is the one kind no projection can take: comments never reach the AST.',
    },
    {
        file: 'packages/framework/storybook/src/window.blp',
        node: {
            tag: 'AdwApplicationWindow',
            template: 'StorybookWindow',
            props: {
                'default-width': 1200,
                'default-height': 800,
                'width-request': 360,
                'height-request': 320,
                title: 'Storybook',
            },
            breakpoints: [
                {
                    condition: 'max-width: 720sp',
                    setters: [
                        { object: 'main_split_view', property: 'collapsed', value: true },
                        { object: 'controls_split_view', property: 'collapsed', value: true },
                    ],
                },
            ],
            children: [
                {
                    tag: 'AdwNavigationSplitView',
                    id: 'main_split_view',
                    slot: 'content',
                    props: { 'min-sidebar-width': 220, 'max-sidebar-width': 320 },
                    children: [
                        {
                            tag: 'AdwNavigationPage',
                            slot: 'sidebar',
                            props: { title: 'Stories', tag: 'stories' },
                            children: [
                                {
                                    tag: 'AdwToolbarView',
                                    slot: 'child',
                                    props: { 'top-bar-style': 'flat' },
                                    children: [
                                        {
                                            tag: 'AdwHeaderBar',
                                            slot: 'top',
                                            props: { 'show-end-title-buttons': false },
                                            children: [
                                                {
                                                    tag: 'AdwWindowTitle',
                                                    slot: 'title-widget',
                                                    props: { title: 'Stories' },
                                                },
                                            ],
                                        },
                                        {
                                            tag: 'GtkScrolledWindow',
                                            slot: 'content',
                                            props: { hexpand: true, vexpand: true },
                                            children: [
                                                {
                                                    tag: 'GtkListBox',
                                                    id: 'sidebar_list',
                                                    props: { 'selection-mode': 'single' },
                                                    styleClasses: ['navigation-sidebar'],
                                                    signals: [{ name: 'row-selected', handler: '_onRowSelected' }],
                                                },
                                            ],
                                        },
                                    ],
                                },
                            ],
                        },
                        {
                            tag: 'AdwNavigationPage',
                            slot: 'content',
                            props: { title: 'Preview', tag: 'preview' },
                            children: [
                                {
                                    tag: 'AdwToolbarView',
                                    slot: 'child',
                                    props: { 'top-bar-style': 'flat' },
                                    children: [
                                        {
                                            tag: 'AdwHeaderBar',
                                            slot: 'top',
                                            children: [
                                                {
                                                    tag: 'AdwWindowTitle',
                                                    id: 'preview_title',
                                                    slot: 'title-widget',
                                                    props: { title: 'Preview' },
                                                },
                                                {
                                                    tag: 'GtkToggleButton',
                                                    id: 'show_controls_button',
                                                    slot: 'end',
                                                    props: {
                                                        'icon-name': 'sidebar-show-right-symbolic',
                                                        'tooltip-text': 'Toggle Controls',
                                                        active: true,
                                                    },
                                                    signals: [{ name: 'toggled', handler: '_onToggleControls' }],
                                                },
                                                {
                                                    tag: 'GtkButton',
                                                    slot: 'end',
                                                    props: {
                                                        'icon-name': 'applications-graphics-symbolic',
                                                        'tooltip-text': 'Appearance',
                                                    },
                                                    signals: [{ name: 'clicked', handler: '_onAppearanceClicked' }],
                                                },
                                            ],
                                        },
                                        {
                                            tag: 'AdwOverlaySplitView',
                                            id: 'controls_split_view',
                                            slot: 'content',
                                            props: {
                                                'show-sidebar': true,
                                                'sidebar-position': 'end',
                                                'min-sidebar-width': 280,
                                                'max-sidebar-width': 360,
                                            },
                                            styleClasses: ['storybook-controls'],
                                            children: [
                                                {
                                                    tag: 'GtkScrolledWindow',
                                                    slot: 'content',
                                                    props: { hexpand: true, vexpand: true },
                                                    styleClasses: ['sb-preview-area'],
                                                    children: [
                                                        {
                                                            tag: 'AdwBin',
                                                            id: 'content_area',
                                                            props: { hexpand: true, vexpand: true },
                                                        },
                                                    ],
                                                },
                                                {
                                                    tag: 'GtkScrolledWindow',
                                                    slot: 'sidebar',
                                                    props: { vexpand: true },
                                                    children: [
                                                        {
                                                            tag: 'AdwPreferencesPage',
                                                            children: [
                                                                {
                                                                    tag: 'AdwPreferencesGroup',
                                                                    id: 'control_panel',
                                                                    props: { title: 'Controls' },
                                                                },
                                                            ],
                                                        },
                                                    ],
                                                },
                                            ],
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
        lost: [
            {
                kind: 'comment',
                line: 4,
                detail: '17 comment lines across seven blocks, none reaching either exit',
            },
        ],
        note: "The first real file from `packages/framework` rather than a showcase or a template — the storybook's own chrome, split out of `window.ts` by this PR. Its own header comment says captions are deliberately not marked translatable, and the projection shows that literally: this is the largest real file so far (20 nodes) with NO `translatable` field on any of them. Two siblings share `slot: 'end'` under one `AdwHeaderBar`, the same cardinality finding 2 above already names. `top-bar-style: flat` on both toolbar views is source spelling, not the `0` the golden resolves it to — finding 4 in `expectations.mjs`'s header. Unlike the three showcases that reach `breakpoint`, this one writes `Adw.Breakpoint` bare, with no `[breakpoint]` slot annotation — `14-breakpoint.blp` already proved that slot optional, and this is the first real file to take that path.",
    },
    {
        file: 'website/src/blueprints/adwaita/clamp.blp',
        node: {
            tag: 'AdwClamp',
            id: 'clamp',
            props: { 'maximum-size': 400, 'tightening-threshold': 300 },
            children: [
                {
                    tag: 'GtkLabel',
                    id: 'label',
                    slot: 'child',
                    props: {
                        label: 'This content is clamped: it stops growing past the maximum size and stays centred.',
                        wrap: true,
                    },
                    translatable: { label: {} },
                    styleClasses: ['card'],
                },
            ],
        },
        lost: [],
        note: "The first probe that is a documentation block rather than a program: the website gallery builds the clamp from this one file on GTK, on the web and on NativeScript, and each pane reaches the label by its id. The label goes in as `child:`, which projects as `slot: 'child'`: both the web clamp and the NativeScript one declare that placement, so all three builders take the file as GTK spells it.",
    },
    {
        file: 'packages/web/adwaita-core/src/conformance/blueprints/bottom-sheet-layout.blp',
        node: {
            tag: 'AdwBottomSheet',
            id: 'sheet',
            props: { open: true, modal: true, 'can-close': true },
            children: [
                {
                    tag: 'GtkButton',
                    id: 'toggle',
                    slot: 'content',
                    props: { label: 'Toggle sheet', halign: 'center', valign: 'center', vexpand: true },
                    translatable: { label: {} },
                    styleClasses: ['pill', 'suggested-action'],
                },
                {
                    tag: 'GtkBox',
                    id: 'box',
                    slot: 'sheet',
                    props: {
                        orientation: 'vertical',
                        spacing: 12,
                        'margin-start': 18,
                        'margin-end': 12,
                        'margin-top': 18,
                        'margin-bottom': 24,
                    },
                    children: [
                        {
                            tag: 'GtkLabel',
                            id: 'title',
                            props: { label: 'Share track', xalign: 0, halign: 'start' },
                            translatable: { label: {} },
                            styleClasses: ['title-2'],
                        },
                        {
                            tag: 'GtkLabel',
                            id: 'caption',
                            props: { label: 'Pick where it goes', hexpand: true },
                            translatable: { label: {} },
                        },
                        {
                            tag: 'GtkLabel',
                            id: 'body',
                            props: { label: 'The link stays valid for a week.', wrap: true, vexpand: true },
                            translatable: { label: {} },
                        },
                    ],
                },
            ],
        },
        lost: [],
        note: "A renderer fixture rather than a program: both the web and the NativeScript builder mount it to hold the GtkWidget layout properties — `halign`, `valign`, `hexpand`, `vexpand` and the four `margin-*` — plus `Gtk.Label:xalign` and a modal `Adw.BottomSheet`, in the shape the gallery's bottom-sheet block writes them. Every one of them is a plain scalar on the node; the enum nicks stay strings (`center`, not the `3` the golden writes), which is what each builder has to translate.",
    },
    {
        file: 'packages/web/adwaita-core/src/conformance/blueprints/view-stack-pages.blp',
        node: {
            tag: 'GtkBox',
            props: { orientation: 'vertical' },
            children: [
                {
                    tag: 'AdwInlineViewSwitcher',
                    id: 'inline',
                    props: { stack: 'stack', halign: 'center' },
                },
                {
                    tag: 'AdwViewStack',
                    id: 'stack',
                    props: { vexpand: true },
                    children: [
                        {
                            tag: 'AdwViewStackPage',
                            props: { name: 'inbox', title: 'Inbox', 'icon-name': 'mail-unread-symbolic' },
                            translatable: { title: {} },
                            children: [
                                {
                                    tag: 'AdwStatusPage',
                                    slot: 'child',
                                    props: { title: 'Inbox' },
                                    translatable: { title: {} },
                                },
                            ],
                        },
                        {
                            tag: 'AdwViewStackPage',
                            props: {
                                name: 'starred',
                                title: 'Starred',
                                'icon-name': 'starred-symbolic',
                                'badge-number': 3,
                            },
                            translatable: { title: {} },
                            children: [
                                {
                                    tag: 'AdwStatusPage',
                                    slot: 'child',
                                    props: { title: 'Starred' },
                                    translatable: { title: {} },
                                },
                            ],
                        },
                    ],
                },
                {
                    tag: 'AdwViewSwitcherBar',
                    id: 'bar',
                    props: { stack: 'stack', reveal: true },
                },
            ],
        },
        lost: [],
        note: 'The first probe with an OBJECT REFERENCE a renderer has to resolve: `stack: stack` projects as the prop `stack` holding the string `\'stack\'`, indistinguishable on the node from `name: "inbox"`, so a builder has to know from the widget which properties name another object. The switcher above the stack names it forward, which GtkBuilder allows because it resolves ids after the parse. `Adw.ViewStackPage` is a GObject record, not a widget, and places its page with `child:`. Built by the NativeScript port; the web switchers bundle their own pages and do not bind a stack by id yet.',
    },
    {
        file: 'packages/web/adwaita-core/src/conformance/blueprints/carousel-indicators.blp',
        node: {
            tag: 'GtkBox',
            props: { orientation: 'vertical', spacing: 12 },
            children: [
                {
                    tag: 'AdwCarousel',
                    id: 'carousel',
                    children: [
                        {
                            tag: 'GtkLabel',
                            props: { label: 'Welcome' },
                            translatable: { label: {} },
                        },
                        {
                            tag: 'GtkLabel',
                            props: { label: 'Discover' },
                            translatable: { label: {} },
                        },
                        {
                            tag: 'GtkLabel',
                            props: { label: 'Get started' },
                            translatable: { label: {} },
                        },
                    ],
                },
                {
                    tag: 'AdwCarouselIndicatorDots',
                    id: 'dots',
                    props: { carousel: 'carousel' },
                },
                {
                    tag: 'AdwCarouselIndicatorLines',
                    id: 'lines',
                    props: { carousel: 'carousel' },
                },
            ],
        },
        lost: [],
        note: "Two indicators naming one carousel by id — the same object-reference shape as `view-stack-pages.blp`, on a property both renderers now resolve: the NativeScript builder through the indicators' `builderReferences`, the web indicators through the `carousel` attribute GTK's property name projects to. The carousel itself draws no indicator, as upstream.",
    },
    {
        file: 'website/src/blueprints/adwaita/header-bar.blp',
        node: {
            tag: 'AdwHeaderBar',
            id: 'header_bar',
            children: [
                {
                    tag: 'AdwWindowTitle',
                    id: 'window_title',
                    slot: 'title-widget',
                    props: { title: 'Text Editor', subtitle: 'notes.md' },
                    translatable: { title: {} },
                },
                {
                    tag: 'GtkButton',
                    id: 'back_button',
                    slot: 'start',
                    props: { 'icon-name': 'go-previous-symbolic' },
                    styleClasses: ['flat'],
                },
                {
                    tag: 'GtkMenuButton',
                    id: 'menu_button',
                    slot: 'end',
                    props: { 'icon-name': 'open-menu-symbolic' },
                    styleClasses: ['flat'],
                },
            ],
        },
        lost: [],
        note: "The second gallery block built from one file. It places children the three ways GTK has: a property slot (`title-widget:`, projected as `slot: 'title-widget'`) and two bracket slots (`[start]`, `[end]`). The NativeScript header bar spelled only its own names (`titleWidget`, `startBox`, `endBox`) until this file, so it refused all three; it now takes the GTK names too. The `Gio.Menu` the old block built stays out of the file, since the subset has no `menu` block: each pane sets the model on `menu_button` after building.",
    },
    {
        file: 'website/src/blueprints/adwaita/wrap-box.blp',
        node: {
            tag: 'AdwWrapBox',
            id: 'wrap_box',
            props: { 'child-spacing': 8, 'line-spacing': 8 },
            children: [
                {
                    tag: 'GtkButton',
                    props: { label: 'Design' },
                    translatable: { label: {} },
                    styleClasses: ['pill'],
                },
                {
                    tag: 'GtkButton',
                    props: { label: 'Adwaita' },
                    translatable: { label: {} },
                    styleClasses: ['pill'],
                },
                {
                    tag: 'GtkButton',
                    props: { label: 'GNOME' },
                    translatable: { label: {} },
                    styleClasses: ['pill'],
                },
                {
                    tag: 'GtkButton',
                    props: { label: 'GTK' },
                    translatable: { label: {} },
                    styleClasses: ['pill'],
                },
                {
                    tag: 'GtkButton',
                    props: { label: 'TypeScript' },
                    translatable: { label: {} },
                    styleClasses: ['pill'],
                },
                {
                    tag: 'GtkButton',
                    props: { label: 'Storybook' },
                    translatable: { label: {} },
                    styleClasses: ['pill'],
                },
                {
                    tag: 'GtkButton',
                    props: { label: 'Wrapping' },
                    translatable: { label: {} },
                    styleClasses: ['pill'],
                },
                {
                    tag: 'GtkButton',
                    props: { label: 'Layout' },
                    translatable: { label: {} },
                    styleClasses: ['pill'],
                },
            ],
        },
        lost: [],
        note: "Eight unnamed children and one named root: the gallery panes reach only the box, so the chips need no ids. Building it on the NativeScript double is what exposed the double's own `_childViews` field shadowing the method of the same name on `AdwWrapBox` and `GtkBox`.",
    },
    {
        file: 'website/src/blueprints/gtk/button.blp',
        node: {
            tag: 'AdwWrapBox',
            id: 'button_box',
            props: { 'child-spacing': 12, 'line-spacing': 12 },
            children: [
                {
                    tag: 'GtkButton',
                    id: 'pill_button',
                    props: { label: 'Pill' },
                    translatable: { label: {} },
                    styleClasses: ['pill'],
                },
                {
                    tag: 'GtkButton',
                    id: 'add_button',
                    props: { 'icon-name': 'list-add-symbolic' },
                    styleClasses: ['circular'],
                },
                {
                    tag: 'GtkButton',
                    id: 'suggested_button',
                    props: { label: 'Suggested' },
                    translatable: { label: {} },
                    styleClasses: ['suggested-action'],
                },
                {
                    tag: 'GtkButton',
                    id: 'delete_button',
                    props: { label: 'Delete' },
                    translatable: { label: {} },
                    styleClasses: ['destructive-action'],
                },
                {
                    tag: 'GtkButton',
                    id: 'flat_button',
                    props: { label: 'Flat' },
                    translatable: { label: {} },
                    styleClasses: ['flat'],
                },
            ],
        },
        lost: [],
        note: "The GTK buttons page's block, and the first gallery probe outside `adwaita/`. Five buttons in a wrap box, each styled by one class; the circular one is the only child with no label, so it is the only one the web element renders `icon-only`. The old block centred the box with `halign: center`, which the NativeScript builder cannot write yet, so the file leaves it out and the gallery stage centres the box instead.",
    },
    {
        file: 'website/src/blueprints/gtk/menu-button.blp',
        node: {
            tag: 'GtkMenuButton',
            id: 'menu_button',
            props: { 'icon-name': 'open-menu-symbolic' },
            styleClasses: ['flat'],
        },
        lost: [],
        note: 'The file holds only the button. The menu and `primary` stay out: the subset has no `menu` block, and NativeScript has no F10 key to bind `primary` to, so each pane sets the model after building and the GJS pane also sets `primary`.',
    },
    {
        file: 'website/src/blueprints/adwaita/button-content.blp',
        node: {
            tag: 'GtkButton',
            id: 'download_button',
            styleClasses: ['suggested-action', 'pill'],
            children: [
                {
                    tag: 'AdwButtonContent',
                    id: 'content',
                    slot: 'child',
                    props: { label: 'Download', 'icon-name': 'folder-download-symbolic' },
                    translatable: { label: {} },
                },
            ],
        },
        lost: [],
        note: "`child:` on a `Gtk.Button` projects as `slot: 'child'`. Neither the web button nor the NativeScript one declared that placement before this file: the web element wiped its children on connect, and the NativeScript builder refused the slot.",
    },
    {
        file: 'website/src/blueprints/adwaita/split-button.blp',
        node: {
            tag: 'AdwSplitButton',
            id: 'split_button',
            props: { label: 'Save', 'icon-name': 'document-save-symbolic' },
            translatable: { label: {} },
        },
        lost: [],
        note: 'Like the header bar, the menu model stays out of the file, since the subset has no `menu` block; each pane sets it on `split_button` after building.',
    },
    {
        file: 'website/src/blueprints/adwaita/action-row.blp',
        node: {
            tag: 'AdwPreferencesGroup',
            children: [
                {
                    tag: 'AdwActionRow',
                    id: 'row',
                    props: { title: 'Wi-Fi', subtitle: 'Connected to Highgarden 5GHz', activatable: true },
                    translatable: { title: {}, subtitle: {} },
                    children: [
                        { tag: 'GtkImage', slot: 'prefix', props: { 'icon-name': 'network-wireless-symbolic' } },
                        { tag: 'GtkImage', slot: 'suffix', props: { 'icon-name': 'go-next-symbolic' } },
                    ],
                },
            ],
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/switch-row.blp',
        node: {
            tag: 'AdwPreferencesGroup',
            children: [
                {
                    tag: 'AdwSwitchRow',
                    id: 'row',
                    props: {
                        title: 'Automatic updates',
                        subtitle: 'Download and install updates without asking',
                        active: true,
                    },
                    translatable: { title: {}, subtitle: {} },
                },
            ],
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/entry-row.blp',
        node: {
            tag: 'AdwPreferencesGroup',
            children: [
                {
                    tag: 'AdwEntryRow',
                    id: 'row',
                    props: { title: 'Display name', text: 'Ada Lovelace' },
                    translatable: { title: {} },
                },
            ],
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/password-entry-row.blp',
        node: {
            tag: 'AdwPreferencesGroup',
            children: [
                {
                    tag: 'AdwPasswordEntryRow',
                    id: 'row',
                    props: { title: 'Password', text: 'correct-horse-battery' },
                    translatable: { title: {} },
                },
            ],
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/expander-row.blp',
        node: {
            tag: 'AdwPreferencesGroup',
            children: [
                {
                    tag: 'AdwExpanderRow',
                    id: 'row',
                    props: {
                        title: 'Proxy settings',
                        subtitle: 'Route traffic through a custom proxy',
                        expanded: true,
                    },
                    translatable: { title: {}, subtitle: {} },
                    children: [
                        { tag: 'GtkButton', slot: 'prefix', props: { label: 'Test' }, translatable: { label: {} } },
                        {
                            tag: 'AdwEntryRow',
                            id: 'host_row',
                            props: { title: 'Host', text: 'proxy.example.com' },
                            translatable: { title: {} },
                        },
                        { tag: 'AdwSwitchRow', props: { title: 'Use authentication' }, translatable: { title: {} } },
                    ],
                },
            ],
        },
        lost: [],
        note: 'The only gallery probe that mixes a bracket slot (`[prefix]`) with unslotted children, which the expander row takes as its nested rows.',
    },
    {
        file: 'website/src/blueprints/adwaita/button-row.blp',
        node: {
            tag: 'AdwPreferencesGroup',
            children: [
                {
                    tag: 'AdwButtonRow',
                    id: 'row',
                    props: { title: 'Add account', 'start-icon-name': 'list-add-symbolic' },
                    translatable: { title: {} },
                    styleClasses: ['suggested-action'],
                },
            ],
        },
        lost: [],
        note: 'The row takes its appearance from `styles ["suggested-action"]`, and the NativeScript row had no style-class door, so the builder refused it until this file.',
    },
    {
        file: 'website/src/blueprints/adwaita/avatar.blp',
        node: {
            tag: 'AdwAvatar',
            id: 'avatar',
            props: { text: 'Ada Lovelace', size: 96, 'show-initials': true, 'icon-name': 'avatar-default-symbolic' },
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/banner.blp',
        node: {
            tag: 'AdwBanner',
            id: 'banner',
            props: { title: 'Metered connection: updates paused', 'button-label': 'Resume', revealed: true },
            translatable: { title: {}, 'button-label': {} },
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/shortcut-label.blp',
        node: {
            tag: 'GtkBox',
            id: 'shortcuts',
            props: { orientation: 'horizontal', spacing: 24 },
            children: [
                { tag: 'AdwShortcutLabel', id: 'copy_shortcut', props: { accelerator: '<Control>C' } },
                { tag: 'AdwShortcutLabel', props: { accelerator: '<Shift>A Home' } },
                { tag: 'AdwShortcutLabel', props: { accelerator: '<Alt>1...9' } },
                { tag: 'AdwShortcutLabel', props: { accelerator: 'Control_L&Control_R' } },
                {
                    tag: 'AdwShortcutLabel',
                    props: { accelerator: '', 'disabled-text': 'Disabled' },
                    translatable: { 'disabled-text': {} },
                },
            ],
        },
        lost: [],
        note: "`orientation: horizontal` is source spelling, not the `0` the golden resolves it to, as finding 4 in `expectations.mjs`'s header records. The fifth label's empty `accelerator` is authored, not omitted: it is what makes the label show `disabled-text`.",
    },
    {
        file: 'website/src/blueprints/adwaita/window-title.blp',
        node: {
            tag: 'AdwWindowTitle',
            id: 'window_title',
            props: { title: 'Inbox', subtitle: '3 unread messages' },
            translatable: { title: {}, subtitle: {} },
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/toolbar-view.blp',
        node: {
            tag: 'AdwToolbarView',
            children: [
                {
                    tag: 'AdwHeaderBar',
                    slot: 'top',
                    children: [
                        {
                            tag: 'AdwWindowTitle',
                            slot: 'title-widget',
                            props: { title: 'Documents', subtitle: '12 items' },
                            translatable: { title: {}, subtitle: {} },
                        },
                    ],
                },
                {
                    tag: 'AdwStatusPage',
                    slot: 'content',
                    props: {
                        'icon-name': 'folder-documents-symbolic',
                        title: 'Your library',
                        description: 'Content sits between the toolbars and scrolls independently of them.',
                    },
                    translatable: { title: {}, description: {} },
                },
                {
                    tag: 'GtkActionBar',
                    slot: 'bottom',
                    children: [
                        {
                            tag: 'GtkButton',
                            id: 'add_button',
                            slot: 'start',
                            props: { 'icon-name': 'list-add-symbolic', 'tooltip-text': 'Add' },
                            translatable: { 'tooltip-text': {} },
                            styleClasses: ['flat'],
                        },
                        {
                            tag: 'GtkButton',
                            slot: 'start',
                            props: { 'icon-name': 'list-remove-symbolic', 'tooltip-text': 'Remove' },
                            translatable: { 'tooltip-text': {} },
                            styleClasses: ['flat'],
                        },
                        {
                            tag: 'GtkLabel',
                            id: 'selection',
                            slot: 'center',
                            props: { label: 'Selection: none' },
                            translatable: { label: {} },
                        },
                        {
                            tag: 'GtkButton',
                            slot: 'end',
                            props: { 'icon-name': 'send-to-symbolic', 'tooltip-text': 'Share' },
                            translatable: { 'tooltip-text': {} },
                            styleClasses: ['flat'],
                        },
                    ],
                },
            ],
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/navigation-split-view.blp',
        node: {
            tag: 'AdwNavigationSplitView',
            id: 'split_view',
            children: [
                {
                    tag: 'AdwNavigationPage',
                    slot: 'sidebar',
                    props: { title: 'Mailboxes' },
                    translatable: { title: {} },
                    children: [
                        {
                            tag: 'AdwToolbarView',
                            slot: 'child',
                            children: [
                                { tag: 'AdwHeaderBar', slot: 'top' },
                                {
                                    tag: 'AdwSidebar',
                                    id: 'sidebar',
                                    slot: 'content',
                                    props: { mode: 'sidebar', selected: 0 },
                                    children: [
                                        {
                                            tag: 'AdwSidebarSection',
                                            children: [
                                                {
                                                    tag: 'AdwSidebarItem',
                                                    props: {
                                                        title: 'All Mail',
                                                        subtitle: '128 messages',
                                                        'icon-name': 'mail-unread-symbolic',
                                                    },
                                                    translatable: { title: {}, subtitle: {} },
                                                },
                                                {
                                                    tag: 'AdwSidebarItem',
                                                    props: {
                                                        title: 'Starred',
                                                        subtitle: '6 messages',
                                                        'icon-name': 'starred-symbolic',
                                                    },
                                                    translatable: { title: {}, subtitle: {} },
                                                },
                                                {
                                                    tag: 'AdwSidebarItem',
                                                    props: {
                                                        title: 'Drafts',
                                                        subtitle: '2 messages',
                                                        'icon-name': 'document-edit-symbolic',
                                                    },
                                                    translatable: { title: {}, subtitle: {} },
                                                },
                                                {
                                                    tag: 'AdwSidebarItem',
                                                    props: {
                                                        title: 'Archive',
                                                        subtitle: '512 messages',
                                                        'icon-name': 'folder-symbolic',
                                                    },
                                                    translatable: { title: {}, subtitle: {} },
                                                },
                                            ],
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
                {
                    tag: 'AdwNavigationPage',
                    slot: 'content',
                    props: { title: 'All Mail' },
                    translatable: { title: {} },
                    children: [
                        {
                            tag: 'AdwToolbarView',
                            slot: 'child',
                            children: [
                                { tag: 'AdwHeaderBar', slot: 'top' },
                                {
                                    tag: 'AdwStatusPage',
                                    id: 'status',
                                    slot: 'content',
                                    props: {
                                        'icon-name': 'mail-unread-symbolic',
                                        title: 'All Mail',
                                        description: 'Select a conversation from the list to read it here.',
                                    },
                                    translatable: { title: {}, description: {} },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/overlay-split-view.blp',
        node: {
            tag: 'AdwOverlaySplitView',
            id: 'split_view',
            props: { 'show-sidebar': true },
            children: [
                {
                    tag: 'AdwToolbarView',
                    slot: 'sidebar',
                    children: [
                        { tag: 'AdwHeaderBar', slot: 'top' },
                        {
                            tag: 'AdwSidebar',
                            id: 'sidebar',
                            slot: 'content',
                            props: { mode: 'sidebar', selected: 0 },
                            children: [
                                {
                                    tag: 'AdwSidebarSection',
                                    children: [
                                        {
                                            tag: 'AdwSidebarItem',
                                            props: { title: 'Home', 'icon-name': 'go-home-symbolic' },
                                            translatable: { title: {} },
                                        },
                                        {
                                            tag: 'AdwSidebarItem',
                                            props: { title: 'Discover', 'icon-name': 'system-search-symbolic' },
                                            translatable: { title: {} },
                                        },
                                        {
                                            tag: 'AdwSidebarItem',
                                            props: { title: 'Library', 'icon-name': 'folder-music-symbolic' },
                                            translatable: { title: {} },
                                        },
                                        {
                                            tag: 'AdwSidebarItem',
                                            props: { title: 'Settings', 'icon-name': 'emblem-system-symbolic' },
                                            translatable: { title: {} },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
                {
                    tag: 'AdwToolbarView',
                    slot: 'content',
                    children: [
                        { tag: 'AdwHeaderBar', slot: 'top' },
                        {
                            tag: 'AdwStatusPage',
                            id: 'status',
                            slot: 'content',
                            props: {
                                'icon-name': 'folder-music-symbolic',
                                title: 'Your Library',
                                description:
                                    'Toggle the sidebar to browse sections. Collapse it to overlay the content.',
                            },
                            translatable: { title: {}, description: {} },
                        },
                    ],
                },
            ],
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/navigation-view.blp',
        node: {
            tag: 'AdwNavigationView',
            id: 'navigation_view',
            children: [
                {
                    tag: 'AdwNavigationPage',
                    props: { tag: 'root', title: 'Contacts' },
                    translatable: { title: {} },
                    children: [
                        {
                            tag: 'AdwToolbarView',
                            slot: 'child',
                            children: [
                                { tag: 'AdwHeaderBar', slot: 'top' },
                                {
                                    tag: 'GtkButton',
                                    id: 'open_button',
                                    slot: 'content',
                                    props: { label: 'Open contact', halign: 'center', valign: 'center' },
                                    translatable: { label: {} },
                                    styleClasses: ['pill', 'suggested-action'],
                                },
                            ],
                        },
                    ],
                },
                {
                    tag: 'AdwNavigationPage',
                    props: { tag: 'detail', title: 'Ada Lovelace' },
                    translatable: { title: {} },
                    children: [
                        {
                            tag: 'AdwToolbarView',
                            slot: 'child',
                            children: [
                                { tag: 'AdwHeaderBar', slot: 'top' },
                                {
                                    tag: 'AdwStatusPage',
                                    slot: 'content',
                                    props: {
                                        'icon-name': 'avatar-default-symbolic',
                                        title: 'Ada Lovelace',
                                        description: 'Mathematician and writer, the first computer programmer.',
                                    },
                                    translatable: { title: {}, description: {} },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/sidebar.blp',
        node: {
            tag: 'AdwSidebar',
            id: 'sidebar',
            props: { mode: 'sidebar', selected: 0 },
            children: [
                {
                    tag: 'AdwSidebarSection',
                    props: { title: 'Mailboxes' },
                    translatable: { title: {} },
                    children: [
                        {
                            tag: 'AdwSidebarItem',
                            props: { title: 'Inbox', subtitle: '3 unread', 'icon-name': 'mail-unread-symbolic' },
                            translatable: { title: {}, subtitle: {} },
                        },
                        {
                            tag: 'AdwSidebarItem',
                            props: { title: 'Starred', subtitle: 'Favourites', 'icon-name': 'starred-symbolic' },
                            translatable: { title: {}, subtitle: {} },
                        },
                        {
                            tag: 'AdwSidebarItem',
                            props: { title: 'Sent', subtitle: 'Outgoing mail', 'icon-name': 'mail-send-symbolic' },
                            translatable: { title: {}, subtitle: {} },
                        },
                        {
                            tag: 'AdwSidebarItem',
                            props: { title: 'Archive', subtitle: 'Older mail', 'icon-name': 'folder-symbolic' },
                            translatable: { title: {}, subtitle: {} },
                        },
                    ],
                },
            ],
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/bottom-sheet.blp',
        node: {
            tag: 'AdwBottomSheet',
            id: 'sheet',
            props: { open: true, 'can-close': true },
            children: [
                {
                    tag: 'GtkButton',
                    id: 'toggle',
                    slot: 'content',
                    props: { label: 'Toggle sheet', halign: 'center', valign: 'center' },
                    translatable: { label: {} },
                    styleClasses: ['pill', 'suggested-action'],
                },
                {
                    tag: 'GtkBox',
                    slot: 'sheet',
                    props: {
                        orientation: 'vertical',
                        spacing: 12,
                        'margin-start': 18,
                        'margin-end': 18,
                        'margin-top': 18,
                        'margin-bottom': 24,
                    },
                    children: [
                        {
                            tag: 'GtkLabel',
                            props: { label: 'Share track', xalign: 0 },
                            translatable: { label: {} },
                            styleClasses: ['title-2'],
                        },
                        {
                            tag: 'AdwPreferencesGroup',
                            children: [
                                {
                                    tag: 'AdwActionRow',
                                    props: { title: 'Copy link', activatable: true },
                                    translatable: { title: {} },
                                    children: [
                                        {
                                            tag: 'GtkImage',
                                            slot: 'prefix',
                                            props: { 'icon-name': 'edit-copy-symbolic' },
                                        },
                                    ],
                                },
                                {
                                    tag: 'AdwActionRow',
                                    props: { title: 'Send to a friend', activatable: true },
                                    translatable: { title: {} },
                                    children: [
                                        {
                                            tag: 'GtkImage',
                                            slot: 'prefix',
                                            props: { 'icon-name': 'mail-send-symbolic' },
                                        },
                                    ],
                                },
                                {
                                    tag: 'AdwActionRow',
                                    props: { title: 'Add to playlist', activatable: true },
                                    translatable: { title: {} },
                                    children: [
                                        {
                                            tag: 'GtkImage',
                                            slot: 'prefix',
                                            props: { 'icon-name': 'list-add-symbolic' },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/view-switcher-bar.blp',
        node: {
            tag: 'AdwToolbarView',
            children: [
                {
                    tag: 'AdwViewStack',
                    id: 'stack',
                    slot: 'content',
                    children: [
                        {
                            tag: 'AdwViewStackPage',
                            props: { name: 'inbox', title: 'Inbox', 'icon-name': 'mail-unread-symbolic' },
                            translatable: { title: {} },
                            children: [
                                {
                                    tag: 'AdwStatusPage',
                                    slot: 'child',
                                    props: {
                                        'icon-name': 'mail-unread-symbolic',
                                        title: 'Inbox',
                                        description: 'The inbox page.',
                                    },
                                    translatable: { title: {}, description: {} },
                                },
                            ],
                        },
                        {
                            tag: 'AdwViewStackPage',
                            props: { name: 'starred', title: 'Starred', 'icon-name': 'starred-symbolic' },
                            translatable: { title: {} },
                            children: [
                                {
                                    tag: 'AdwStatusPage',
                                    slot: 'child',
                                    props: {
                                        'icon-name': 'starred-symbolic',
                                        title: 'Starred',
                                        description: 'The starred page.',
                                    },
                                    translatable: { title: {}, description: {} },
                                },
                            ],
                        },
                        {
                            tag: 'AdwViewStackPage',
                            props: { name: 'archive', title: 'Archive', 'icon-name': 'folder-symbolic' },
                            translatable: { title: {} },
                            children: [
                                {
                                    tag: 'AdwStatusPage',
                                    slot: 'child',
                                    props: {
                                        'icon-name': 'folder-symbolic',
                                        title: 'Archive',
                                        description: 'The archive page.',
                                    },
                                    translatable: { title: {}, description: {} },
                                },
                            ],
                        },
                    ],
                },
                { tag: 'AdwViewSwitcherBar', slot: 'bottom', props: { stack: 'stack', reveal: true } },
            ],
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/carousel.blp',
        node: {
            tag: 'GtkBox',
            props: { orientation: 'vertical', spacing: 12, 'margin-bottom': 12 },
            children: [
                {
                    tag: 'AdwCarousel',
                    id: 'intro_carousel',
                    props: { vexpand: true },
                    children: [
                        {
                            tag: 'AdwStatusPage',
                            props: { 'icon-name': 'go-home-symbolic', title: 'Welcome' },
                            translatable: { title: {} },
                            styleClasses: ['compact'],
                        },
                        {
                            tag: 'AdwStatusPage',
                            props: { 'icon-name': 'system-search-symbolic', title: 'Discover' },
                            translatable: { title: {} },
                            styleClasses: ['compact'],
                        },
                        {
                            tag: 'AdwStatusPage',
                            props: { 'icon-name': 'starred-symbolic', title: 'Get started' },
                            translatable: { title: {} },
                            styleClasses: ['compact'],
                        },
                    ],
                },
                { tag: 'AdwCarouselIndicatorDots', props: { carousel: 'intro_carousel' } },
            ],
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/status-page.blp',
        node: {
            tag: 'AdwStatusPage',
            props: {
                'icon-name': 'folder-symbolic',
                title: 'No Documents',
                description: 'Documents you create or open will appear here.',
            },
            translatable: { title: {}, description: {} },
            children: [
                {
                    tag: 'GtkButton',
                    id: 'new_button',
                    slot: 'child',
                    props: { label: 'New Document', halign: 'center' },
                    translatable: { label: {} },
                    styleClasses: ['pill', 'suggested-action'],
                },
            ],
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/preferences-group.blp',
        node: {
            tag: 'AdwPreferencesGroup',
            props: { title: 'Account', description: 'Manage how this device signs in and syncs.' },
            translatable: { title: {}, description: {} },
            children: [
                {
                    tag: 'GtkButton',
                    id: 'sign_out',
                    slot: 'header-suffix',
                    props: { label: 'Sign out', valign: 'center' },
                    translatable: { label: {} },
                    styleClasses: ['flat'],
                },
                {
                    tag: 'AdwEntryRow',
                    props: { title: 'Display name', text: 'Grace Hopper' },
                    translatable: { title: {} },
                },
                {
                    tag: 'AdwSwitchRow',
                    props: {
                        title: 'Sync over Wi-Fi only',
                        subtitle: 'Avoid using mobile data for backups',
                        active: true,
                    },
                    translatable: { title: {}, subtitle: {} },
                },
                {
                    tag: 'AdwComboRow',
                    props: { title: 'Region', selected: 0 },
                    translatable: { title: {} },
                    children: [
                        {
                            tag: 'GtkStringList',
                            slot: 'model',
                            extensions: {
                                strings: [
                                    { value: 'Europe', translatable: {} },
                                    { value: 'Americas', translatable: {} },
                                    { value: 'Asia', translatable: {} },
                                    { value: 'Oceania', translatable: {} },
                                ],
                            },
                        },
                    ],
                },
            ],
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/combo-row.blp',
        node: {
            tag: 'AdwPreferencesGroup',
            children: [
                {
                    tag: 'AdwComboRow',
                    id: 'row',
                    props: { title: 'Accent colour', subtitle: 'Used to highlight selected items', selected: 1 },
                    translatable: { title: {}, subtitle: {} },
                    children: [
                        {
                            tag: 'GtkStringList',
                            slot: 'model',
                            extensions: {
                                strings: [
                                    { value: 'Blue', translatable: {} },
                                    { value: 'Teal', translatable: {} },
                                    { value: 'Green', translatable: {} },
                                    { value: 'Orange', translatable: {} },
                                    { value: 'Purple', translatable: {} },
                                ],
                            },
                        },
                    ],
                },
            ],
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/spin-row.blp',
        node: {
            tag: 'AdwPreferencesGroup',
            children: [
                {
                    tag: 'AdwSpinRow',
                    id: 'row',
                    props: { title: 'Font size' },
                    translatable: { title: {} },
                    children: [
                        {
                            tag: 'GtkAdjustment',
                            slot: 'adjustment',
                            props: { lower: 0, upper: 100, value: 16, 'step-increment': 1 },
                        },
                    ],
                },
            ],
        },
        lost: [],
    },
    {
        file: 'website/src/blueprints/adwaita/toggle-group.blp',
        node: {
            tag: 'AdwToggleGroup',
            id: 'toggle_group',
            props: { 'active-name': 'list' },
            children: [
                {
                    tag: 'AdwToggle',
                    props: { name: 'list', label: 'List', 'icon-name': 'view-list-symbolic' },
                    translatable: { label: {} },
                },
                {
                    tag: 'AdwToggle',
                    props: { name: 'grid', label: 'Grid', 'icon-name': 'view-grid-symbolic' },
                    translatable: { label: {} },
                },
                {
                    tag: 'AdwToggle',
                    props: { name: 'pages', label: 'Pages', 'icon-name': 'view-paged-symbolic' },
                    translatable: { label: {} },
                },
            ],
        },
        lost: [],
    },
    {
        file: 'packages/nativescript-bridge/gtksource/src/fixtures/source-view.blp',
        node: {
            tag: 'AdwBin',
            template: 'SourceView',
            styleClasses: ['source-view'],
            children: [
                {
                    tag: 'GtkOverlay',
                    children: [
                        {
                            tag: 'GtkScrolledWindow',
                            id: 'scrolledWindow',
                            props: { hexpand: true, vexpand: true, 'has-frame': false },
                            children: [
                                {
                                    tag: 'GtkSourceView',
                                    id: 'sourceView',
                                    props: {
                                        hexpand: true,
                                        vexpand: true,
                                        'auto-indent': true,
                                        'indent-width': 4,
                                        'show-line-numbers': true,
                                        'highlight-current-line': true,
                                        monospace: true,
                                        editable: false,
                                        'left-margin': 12,
                                        'right-margin': 12,
                                        'top-margin': 12,
                                        'bottom-margin': 12,
                                    },
                                    children: [
                                        {
                                            tag: 'GtkSourceBuffer',
                                            slot: 'buffer',
                                            props: { text: 'LDA #$01\nSTA $0200', 'highlight-syntax': false },
                                        },
                                    ],
                                },
                            ],
                        },
                        {
                            tag: 'GtkButton',
                            id: 'copyButton',
                            slot: 'overlay',
                            props: {
                                halign: 'end',
                                valign: 'start',
                                'margin-end': 12,
                                'margin-top': 12,
                                'icon-name': 'edit-copy-symbolic',
                                'tooltip-text': 'Copy',
                                visible: false,
                            },
                            translatable: { 'tooltip-text': {} },
                            styleClasses: ['osd'],
                        },
                    ],
                },
            ],
        },
        lost: [],
    },
    {
        file: 'tests/e2e/report-target-gap/fixtures/project/signals.blp',
        node: {
            tag: 'GtkBox',
            children: [
                {
                    tag: 'GtkToggleButton',
                    id: 'pressed',
                    signals: [{ name: 'clicked', handler: 'onClicked' }],
                },
                {
                    tag: 'GtkButton',
                    signals: [
                        { name: 'clicked', handler: 'onClicked' },
                        { name: 'activate', handler: 'onActivate' },
                    ],
                    bindings: { sensitive: { source: 'pressed', property: 'active' } },
                },
                {
                    tag: 'GtkCheckButton',
                    signals: [{ name: 'toggled', handler: 'onToggled' }],
                    bindings: { sensitive: { source: 'pressed', property: 'can-shrink' } },
                },
            ],
        },
        lost: [],
    },
    {
        file: 'tests/e2e/report-target-gap/fixtures/project/window.blp',
        node: {
            tag: 'AdwBin',
            children: [
                {
                    tag: 'GtkGrid',
                    slot: 'child',
                    children: [
                        {
                            tag: 'GtkLabel',
                            props: { label: 'report fixture' },
                            layout: { row: 0, column: 0 },
                        },
                    ],
                },
            ],
        },
        lost: [],
    },
    {
        file: 'packages/nativescript-bridge/adwaita/src/gobject-door.blp',
        node: {
            tag: 'AdwBin',
            template: 'GoNsHexdump',
            children: [
                {
                    tag: 'GtkBox',
                    children: [
                        {
                            tag: 'GtkToggleButton',
                            id: 'toggle',
                            bindings: {
                                active: { source: 'template', property: 'enabled', flags: ['bidirectional'] },
                            },
                        },
                        {
                            tag: 'GtkButton',
                            id: 'copyButton',
                            signals: [{ name: 'clicked', handler: 'onCopy' }],
                        },
                    ],
                },
            ],
        },
        lost: [],
    },
    {
        file: 'packages/nativescript-bridge/adwaita/src/gobject-siblings.blp',
        node: {
            tag: 'AdwBin',
            template: 'GoNsSiblings',
            children: [
                {
                    tag: 'GtkBox',
                    children: [
                        {
                            tag: 'GtkLabel',
                            id: 'caption',
                            bindings: { label: { source: 'peer', property: 'title' } },
                        },
                    ],
                },
            ],
            siblings: [
                { tag: 'AdwAlertDialog', id: 'unsavedChangesDialog', props: { heading: 'Save changes?' } },
                { tag: 'GoNsPeer', extern: true, id: 'peer' },
            ],
        },
        lost: [],
    },
    {
        file: 'packages/framework/adwaita-app/src/switcher-shell.blp',
        node: {
            tag: 'AdwBin',
            template: 'AdwaitaAppSwitcherShell',
            children: [
                {
                    tag: 'AdwToolbarView',
                    id: 'toolbar_view',
                    slot: 'child',
                    children: [
                        {
                            tag: 'AdwHeaderBar',
                            id: 'header_bar',
                            slot: 'top',
                            children: [
                                {
                                    tag: 'AdwViewSwitcher',
                                    id: 'switcher',
                                    slot: 'title-widget',
                                    props: { policy: 'wide', stack: 'stack' },
                                },
                            ],
                        },
                        { tag: 'AdwViewSwitcherBar', id: 'switcher_bar', slot: 'bottom', props: { stack: 'stack' } },
                        { tag: 'AdwViewStack', id: 'stack', slot: 'content' },
                    ],
                },
            ],
        },
        lost: [
            {
                kind: 'comment',
                line: 4,
                detail: 'four comment lines saying why the template is an Adw.Bin and where the pages and the breakpoint come from; neither exit carries them',
            },
        ],
        note: 'The view-switcher shell of `@gjsify/adwaita-app`: a template whose ONLY child is a final layout container, because libadwaita lets no class subclass `Adw.ToolbarView`. Both switchers name the stack that follows them, forward, as in the view-stack-pages probe. The stack itself is empty in the source; its pages are data-driven and added in TypeScript, so this is the first real file whose content slot holds a node with no props and no children.',
    },
    {
        file: 'packages/framework/adwaita-extended/src/board-card.blp',
        node: {
            tag: 'GtkButton',
            template: 'GjsifyAdwBoardCard',
            props: { 'focus-on-click': true },
            styleClasses: ['card', 'gjsify-board-card'],
            children: [
                {
                    tag: 'GtkBox',
                    slot: 'child',
                    props: { orientation: 'horizontal' },
                    children: [
                        { tag: 'GtkBox', id: 'bar', styleClasses: ['gjsify-board-bar'] },
                        {
                            tag: 'GtkBox',
                            props: {
                                orientation: 'vertical',
                                spacing: 6,
                                hexpand: true,
                                'margin-start': 10,
                                'margin-end': 10,
                                'margin-top': 8,
                                'margin-bottom': 8,
                            },
                            children: [
                                {
                                    tag: 'GtkLabel',
                                    id: 'title',
                                    props: { xalign: 0, wrap: true, lines: 3, ellipsize: 'end' },
                                    styleClasses: ['body'],
                                },
                                {
                                    tag: 'GtkBox',
                                    props: { orientation: 'horizontal', spacing: 8 },
                                    children: [
                                        { tag: 'GjsifyAdwSourceBadge', extern: true, id: 'badge' },
                                        {
                                            tag: 'GtkBox',
                                            id: 'labels',
                                            props: { orientation: 'horizontal', spacing: 4 },
                                        },
                                    ],
                                },
                                {
                                    tag: 'GtkBox',
                                    props: { orientation: 'horizontal', spacing: 8, valign: 'center' },
                                    children: [
                                        { tag: 'GjsifyAdwDueChip', extern: true, id: 'chip' },
                                        {
                                            tag: 'GtkImage',
                                            id: 'lock',
                                            props: {
                                                'icon-name': 'changes-prevent-symbolic',
                                                'pixel-size': 12,
                                                visible: false,
                                            },
                                            styleClasses: ['dim-label'],
                                        },
                                        {
                                            tag: 'GtkBox',
                                            id: 'avatars',
                                            props: {
                                                orientation: 'horizontal',
                                                spacing: 0,
                                                halign: 'end',
                                                hexpand: true,
                                            },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
        lost: [
            {
                kind: 'comment',
                line: 3,
                detail: 'two comment lines saying which parts are data filled in TypeScript and why the translatable tooltip is set there; neither exit carries them',
            },
        ],
        note: "The kanban card of `@gjsify/adwaita-extended`, the first template there: a `Gtk.Button` whose child is the card's fixed frame. Two of its nodes are this package's own classes (`$GjsifyAdwSourceBadge`, `$GjsifyAdwDueChip`), so `extern` children sit inside a template next to plain Gtk ones. Labels and avatars are empty boxes here; their contents are data and are added in TypeScript, as are the only caption (the lock's tooltip), because the library's gettext domain is not the app's.",
    },
    {
        file: 'packages/framework/adwaita-extended/src/board-column.blp',
        node: {
            tag: 'GtkBox',
            template: 'GjsifyAdwBoardColumn',
            props: { orientation: 'vertical', spacing: 0, vexpand: true, hexpand: true },
            styleClasses: ['gjsify-board-column'],
            children: [
                {
                    tag: 'GtkBox',
                    props: {
                        orientation: 'horizontal',
                        spacing: 8,
                        'margin-start': 12,
                        'margin-end': 12,
                        'margin-top': 10,
                        'margin-bottom': 6,
                    },
                    children: [
                        {
                            tag: 'GtkLabel',
                            id: 'title_label',
                            props: { xalign: 0, hexpand: true, ellipsize: 'end', 'single-line-mode': true },
                            styleClasses: ['heading'],
                        },
                        {
                            tag: 'GtkLabel',
                            id: 'count',
                            props: { valign: 'center' },
                            styleClasses: ['caption-heading', 'numeric', 'dim-label'],
                        },
                    ],
                },
                {
                    tag: 'GtkScrolledWindow',
                    props: { 'hscrollbar-policy': 'never', vexpand: true, 'propagate-natural-height': false },
                    children: [
                        {
                            tag: 'GtkBox',
                            id: 'list',
                            slot: 'child',
                            props: {
                                orientation: 'vertical',
                                valign: 'start',
                                'margin-start': 8,
                                'margin-end': 8,
                                'margin-bottom': 8,
                            },
                            children: [
                                {
                                    tag: 'GtkLabel',
                                    id: 'empty',
                                    props: { vexpand: false, 'margin-top': 24, 'margin-bottom': 24 },
                                    styleClasses: ['dim-label'],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
        lost: [
            {
                kind: 'comment',
                line: 3,
                detail: 'three comment lines saying which parts are data or captions set in TypeScript, and why the card spacing is owned by `board-rules.ts`; neither exit carries them',
            },
        ],
        note: "The kanban column of `@gjsify/adwaita-extended`, the second template there. The card list sits in a `child:` property of a `Gtk.ScrolledWindow` and still carries an id, so the template reaches an internal child through an object-valued property. The list's `spacing` is deliberately absent: `board-rules.ts` computes drop positions from it, so TypeScript sets it from that one constant rather than the template restating the number.",
    },
    {
        file: 'packages/framework/adwaita-extended/src/composer-bar.blp',
        node: {
            tag: 'GtkBox',
            template: 'GjsifyAdwComposerBar',
            props: { orientation: 'vertical', spacing: 2 },
            styleClasses: ['gjsify-composer-bar'],
            children: [
                {
                    tag: 'GtkBox',
                    props: { orientation: 'horizontal', spacing: 4 },
                    children: [
                        {
                            tag: 'GtkBox',
                            id: 'start',
                            props: { orientation: 'horizontal', spacing: 2, valign: 'end' },
                        },
                        { tag: 'GjsifyAdwChatEntry', extern: true, id: 'entry' },
                        {
                            tag: 'GtkBox',
                            id: 'end',
                            props: { orientation: 'horizontal', spacing: 2, valign: 'end' },
                        },
                        { tag: 'GjsifyAdwChatActionButton', extern: true, id: 'action_button' },
                    ],
                },
                {
                    tag: 'GtkLabel',
                    id: 'status_label',
                    props: { xalign: 0, wrap: true, visible: false, 'margin-start': 6, 'margin-end': 6 },
                    styleClasses: ['gjsify-composer-status', 'caption'],
                },
            ],
        },
        lost: [
            {
                kind: 'comment',
                line: 3,
                detail: 'three comment lines saying the bar only arranges and why slots and button sit on the bottom line; neither exit carries them',
            },
        ],
        note: "The chat composer of `@gjsify/adwaita-extended`. Two of the four row children are the package's own classes with empty bodies (`$GjsifyAdwChatEntry entry {}`), so an `extern` node can be a bare leaf with an id and nothing else, and the widget exposes them through typed getters because the sidecar can only name them `GObject.Object`.",
    },
    {
        file: 'packages/framework/adwaita-extended/src/time-grid.blp',
        node: {
            tag: 'GtkBox',
            template: 'GjsifyAdwTimeGrid',
            props: { orientation: 'vertical', spacing: 0, hexpand: true, vexpand: true },
            children: [
                {
                    tag: 'GtkBox',
                    props: { orientation: 'horizontal', spacing: 0 },
                    children: [
                        { tag: 'GtkBox', id: 'header_spacer' },
                        {
                            tag: 'GtkScrolledWindow',
                            id: 'header_scroller',
                            props: {
                                'hscrollbar-policy': 'external',
                                'vscrollbar-policy': 'never',
                                'propagate-natural-height': true,
                                hexpand: true,
                            },
                            children: [
                                {
                                    tag: 'GtkBox',
                                    id: 'header_days',
                                    slot: 'child',
                                    props: {
                                        orientation: 'horizontal',
                                        spacing: 0,
                                        homogeneous: true,
                                        hexpand: true,
                                        'margin-end': 6,
                                    },
                                },
                            ],
                        },
                    ],
                },
                {
                    tag: 'GtkBox',
                    props: { orientation: 'horizontal', spacing: 0 },
                    styleClasses: ['gjsify-time-strip'],
                    children: [
                        {
                            tag: 'GtkLabel',
                            id: 'strip_label',
                            props: { xalign: 1, valign: 'start', 'margin-end': 6, 'margin-top': 4 },
                            styleClasses: ['caption', 'dim-label'],
                        },
                        {
                            tag: 'GtkScrolledWindow',
                            id: 'strip_scroller',
                            props: {
                                'hscrollbar-policy': 'external',
                                'vscrollbar-policy': 'never',
                                'propagate-natural-height': true,
                                hexpand: true,
                            },
                            children: [
                                {
                                    tag: 'GtkBox',
                                    id: 'strip_days',
                                    slot: 'child',
                                    props: {
                                        orientation: 'horizontal',
                                        spacing: 0,
                                        homogeneous: true,
                                        hexpand: true,
                                        'margin-end': 6,
                                    },
                                },
                            ],
                        },
                    ],
                },
                {
                    tag: 'GtkScrolledWindow',
                    id: 'scroller',
                    props: { 'hscrollbar-policy': 'never', vexpand: true },
                    children: [
                        {
                            tag: 'GtkBox',
                            slot: 'child',
                            props: { orientation: 'horizontal', spacing: 0 },
                            children: [
                                { tag: 'GtkFixed', id: 'gutter' },
                                {
                                    tag: 'GtkScrolledWindow',
                                    id: 'days_scroller',
                                    props: {
                                        'hscrollbar-policy': 'external',
                                        'vscrollbar-policy': 'never',
                                        'propagate-natural-height': true,
                                        hexpand: true,
                                    },
                                    children: [
                                        {
                                            tag: 'GtkBox',
                                            id: 'columns',
                                            slot: 'child',
                                            props: {
                                                orientation: 'horizontal',
                                                spacing: 0,
                                                homogeneous: true,
                                                hexpand: true,
                                                'margin-end': 6,
                                            },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
                {
                    tag: 'GtkBox',
                    props: { orientation: 'horizontal', spacing: 0 },
                    children: [
                        { tag: 'GtkBox', id: 'scroll_spacer' },
                        { tag: 'GtkScrollbar', id: 'hscrollbar', props: { orientation: 'horizontal', hexpand: true } },
                    ],
                },
            ],
        },
        lost: [
            {
                kind: 'comment',
                line: 3,
                detail: 'comment lines in three blocks, saying what TypeScript owns (the gutter width, the size group, the shared adjustment, the caption), why the three day rows are homogeneous, and why the sideways scrollbar sits below the grid rather than inside it; neither exit carries them',
            },
        ],
        note: 'The week grid of `@gjsify/adwaita-extended`, the largest template there: four rows that share a left edge, three of them holding a sideways `Gtk.ScrolledWindow` whose `child:` is an id-carrying day row, one of those nested a level deeper inside the vertical scroller. What the template cannot say is computed in TypeScript and named in the comments: the gutter width every spacer gets from `GUTTER_WIDTH`, the `Gtk.SizeGroup` over four widgets in different rows, and the one horizontal adjustment the three day rows and the bottom scrollbar share.',
    },
];
