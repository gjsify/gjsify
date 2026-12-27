// AdwActionRow — a Libadwaita-style action row for NativeScript.
//
// Renders a REAL NativeScript `GridLayout` (columns `auto, *, auto`): a leading
// PREFIX slot in column 0, a title+subtitle `Label` stack in column 1, and a
// trailing SUFFIX slot in column 2 — matching `Adw.ActionRow`'s prefix / text /
// suffix layout (the prefix typically holds an `GtkImage` symbolic icon). Styled
// via the `adw-row adw-action-row` CSS classes (see `src/theme/adwaita.css`) —
// NOT a webview.
//
// The label-visibility rule and the `activatable-widget` ↔ `activatable` coupling
// are HEADLESS and live in `@gjsify/adwaita-core` (ADR 0004); the NS mapping
// (`View.visibility`, `isUserInteractionEnabled`) is in the pure sibling
// `row-state.ts`, which the spec suite drives directly.
//
// Visual spec ported from `@gjsify/adwaita-web`'s `adw-action-row` / `_row.scss`.
// Reference: refs/libadwaita/src/adw-action-row.c, adw-action-row.ui
// Reference: refs/libadwaita/src/stylesheet/widgets/_lists.scss (AdwActionRow)
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.
//
// FOUR OF ITS PROPERTIES ARE A REAL GObject's (ADR 0105 § 2, route D). `title`, `subtitle`,
// `icon-name` and `activatable` are DECLARED at the `extends` and built by the seam: on Android
// this class is a GType registered over `GridLayout`, and `AdwSwitchRow` then registers over THIS
// GType — the first derived registration in the port, and the reason node-gi learned to walk a
// chain with a plain NativeScript class sitting between two registered ones. Off-device the seam
// installs its own accessors with the same names, notifies and equal-write rule.
//
// WHAT THAT COSTS THIS FILE, beyond the four accessors becoming `declare` lines:
//   - `_applyLabels()` and `_applyIconName()` hang off `notify::` instead of a setter, because
//     node-gi reads a declared property out of the GObject's store and never calls a JS getter.
//   - NOTHING MAY REFUSE A WRITE FROM A `notify::` HANDLER. A handler that throws is logged and
//     the next one still runs — GJS's own rule (measured), node-gi's (gi.js:431), and now the
//     seam's on both legs — while the property keeps the written value. A TypeError there would
//     therefore reject nothing. `iconName` therefore stands beside the prefixes instead
//     of refusing when there are some, as it does in libadwaita.
//   - `activated` is still a NativeScript event rather than a declared signal. Declaring it is
//     the eventual shape (a declared member lives behind `connect` alone, see `signals.ts`), and
//     it waits for the first widget that needs a signal ON the real leg to carry the node-gi
//     side of it; nothing here is kept as it is for a consumer's sake.
//   - `ActionRowState` keeps only the activatable-widget ↔ sensitivity BINDING (ADR 0004); the
//     labels' change detection is the property's now, and the binding's result is mirrored into
//     the declared `activatable` using the "changed" booleans, so an unchanged re-assert cannot
//     undo a direct write.

import type { View } from '@nativescript/core';
import { GridLayout, ItemSpec, StackLayout, Label, type EventData } from '@nativescript/core';
import { adwSubtitleWriteNotifies } from '@gjsify/adwaita-core';
import { ActionRowState, isViewSensitive, rowLabelVisuals } from './row-state.js';
import { builderSlotsOf, resolveBuilderSlot } from './builder-slots.js';
import { applyTemplateXalign } from './gtk-label.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { withSignals } from './signals.js';
import type { GObjectNotify } from './signals.js';
import { applyLineLimit } from './line-limit.js';
import { RowEdge } from './row-edge.js';
import { createBoxView } from './box-view.js';
import { drawTemplateText } from './template-label.js';
import { xmlBoolean, xmlNumber } from './xml-values.js';
import { GtkImage } from './gtk-image.js';
import { wearPlaceClass } from './style-classes.js';

/** Event name emitted when the row is activated. Mirrors `Adw.ActionRow::activated`. */
export const ACTIVATED = 'activated';

/** Event name emitted when {@link AdwActionRow.title} changes. */
export const NOTIFY_TITLE = 'notify::title';

/** Event name emitted when {@link AdwActionRow.subtitle} changes. */
export const NOTIFY_SUBTITLE = 'notify::subtitle';

/** Event name emitted when {@link AdwActionRow.iconName} changes. */
export const NOTIFY_ICON_NAME = 'notify::icon-name';

/** Event name emitted when {@link AdwActionRow.activatable} changes. */
export const NOTIFY_ACTIVATABLE = 'notify::activatable';

/** The state of a title without a subtitle under it; `.adw-row-title:alone` in the theme. */
export const TITLE_ALONE = 'alone';

/** The edges an XML child of an action row can ask for. */
const ACTION_ROW_SLOTS = ['prefix', 'suffix'] as const;

export class AdwActionRow extends withSignals(GridLayout, {
    GTypeName: 'AdwActionRow',
    Properties: {
        title: { kind: 'string', default: '', blurb: 'The title of the row' },
        // `adw_action_row_set_subtitle` (adw-action-row.c:571) guards on `g_strcmp0 (label text,
        // subtitle)`, and the label text is never NULL: a `null` write is never the early
        // return, notifies every time and reads `""` back. `''` against `''` is silent.
        subtitle: {
            kind: 'string',
            default: '',
            blurb: 'The subtitle of the row',
            normalize: (value) => (value === null || value === undefined ? '' : String(value)),
            changed: (next, held, written) =>
                adwSubtitleWriteNotifies(String(held), written === null || written === undefined ? null : String(next)),
        },
        // Canonical and dashed, as GObject spells it; the seam generates all three spellings.
        'icon-name': { kind: 'string', default: '', blurb: 'The icon name for this row' },
        activatable: { kind: 'boolean', default: false, blurb: 'Whether this row can be activated' },
    },
}) {
    static readonly GTypeName: string = 'AdwActionRow';

    /**
     * `activated` is a NativeScript event, not a declared signal (see `activate()`), yet the
     * builder's `bindSignals` accepts a `.blp` `activated => …` only for a name listed here.
     */
    static override readonly emittedSignals: readonly string[] = [...super.emittedSignals, ACTIVATED];

    /** The names this widget's `_addChildFromBuilder` honours — see `./builder-slots.ts`. */
    static readonly builderSlots: readonly string[] = builderSlotsOf(ACTION_ROW_SLOTS, 'suffix');

    /**
     * Whether libadwaita would answer `ADW_IS_ACTION_ROW` for this row, which decides
     * whether the preferences SEARCH consults its subtitle.
     *
     * A declared property, not an `instanceof` test, because this port's class tree
     * deliberately does NOT match the GObject one: `AdwEntryRow`, `AdwExpanderRow`
     * and `AdwButtonRow` extend this class to reuse the row chrome, while in C all
     * three derive from `AdwPreferencesRow`. They override this to `false`, so the
     * search behaves as GTK does.
     */
    readonly isActionRow: boolean = true;

    /** The row title (column 1, top line). Empty collapses its label. */
    declare title: string;

    /**
     * The row subtitle (column 1, dim second line). Empty collapses its label so it
     * leaves no blank gap — `string_is_not_empty`, the rule the title follows too.
     */
    declare subtitle: string;

    /**
     * `AdwActionRow:icon-name` — an icon in the prefix slot, before the title.
     *
     * It stands beside what `add_prefix` put there, nearest the title.
     */
    declare iconName: string;

    /** `GtkListBoxRow:activatable` — whether a tap activates this row at all. */
    declare activatable: boolean;

    /** `notify('title')` beside NativeScript's `notify({ eventName })` — see {@link GObjectNotify}. */
    declare notify: GObjectNotify;

    /** The text/value column (column 1). */
    protected readonly _textStack: StackLayout;
    protected readonly _titleLabel: Label;
    protected readonly _subtitleLabel: Label;
    /**
     * The activatable-widget ↔ sensitivity binding (ADR 0004). No longer the labels' store:
     * `title` and `subtitle` are the declared properties', and their change detection with them.
     */
    protected readonly _rowState = new ActionRowState<View>();
    private readonly _prefixes = new RowEdge(this, 0, true);
    private readonly _suffixesEdge = new RowEdge(this, 2, false);
    private _iconImage: GtkImage | null = null;
    private _titleLines = 0;
    private _subtitleLines = 0;
    private _subtitleSelectable = false;
    private _useMarkup = true;

    constructor(props?: ConstructProps<AdwActionRow>) {
        super();

        this.className = 'adw-row adw-action-row';

        // Columns: `auto, *, auto` — prefix hugs, text expands, suffix hugs.
        this.addColumn(new ItemSpec(1, 'auto'));
        this.addColumn(new ItemSpec(1, 'star'));
        this.addColumn(new ItemSpec(1, 'auto'));
        this.addRow(new ItemSpec(1, 'auto'));

        // Column 1: a vertical stack holding title + subtitle.
        const textStack = new StackLayout();
        textStack.orientation = 'vertical';
        textStack.className = 'adw-row-text';
        GridLayout.setColumn(textStack, 1);

        // `xalign 0` IS STATED, as `adw-action-row.ui` states it on both labels. GTK's own
        // default is 0.5 — a row reads left-aligned because the template says so, not because
        // a label centres nothing.
        const titleLabel = new Label();
        titleLabel.className = 'adw-row-title';
        titleLabel.textWrap = true;
        applyTemplateXalign(titleLabel, 0);
        textStack.addChild(titleLabel);

        // Both labels live in the tree from the start and are COLLAPSED when empty,
        // so the visibility rule stays a repaint rather than a structural change.
        const subtitleLabel = new Label();
        subtitleLabel.className = 'adw-row-subtitle';
        subtitleLabel.textWrap = true;
        applyTemplateXalign(subtitleLabel, 0);
        textStack.addChild(subtitleLabel);

        this.addChild(textStack);

        this._textStack = textStack;
        this._titleLabel = titleLabel;
        this._subtitleLabel = subtitleLabel;

        // The property is the source of truth now, and a notification is what says it moved — on
        // either leg. The handler reads the EMITTER rather than an enclosing `this`, the idiom
        // `tests/integration/nativescript-gi/app/specs/foreign-parent.ts` settled on.
        this.connect(NOTIFY_TITLE, (self) => self._applyLabels());
        this.connect(NOTIFY_SUBTITLE, (self) => self._applyLabels());
        this.connect(NOTIFY_ICON_NAME, (self) => self._applyIconName());
        // The other direction of the binding mirror, so the two halves cannot drift: a direct
        // write to `activatable` is also what `ActionRowState` holds, and the next unchanged
        // sensitivity re-assert therefore stays the no-op `gtk_widget_set_sensitive` makes it.
        this.connect(NOTIFY_ACTIVATABLE, (self) => {
            self._rowState.setActivatable(self.activatable);
        });

        this._applyLabels();

        this.addEventListener('tap', () => this.activate());
        this.addEventListener('loaded', () => {
            if (this._subtitleSelectable) this._applySubtitleSelectable();
        });

        applyConstructProps(this, props);
    }

    /** Title and suffixes share a row that is too narrow for both, as the header box of the C template does. */
    override createNativeView(): object {
        return createBoxView(this, { gap: () => 0 }) ?? super.createNativeView();
    }

    /**
     * Put a widget before the title — `adw_action_row_add_prefix`, which PREPENDS: the newest one
     * is the first.
     *
     * INSERTED FIRST, NOT APPENDED, and on a `GridLayout` that is about the COMPOSED TREE
     * rather than the layout: the column decides where it draws either way, so appending
     * looked free — until an authored tree put a prefix on a row and the port realised it
     * AFTER the disclosure's own rows, where `gtk_widget_get_first_child` and
     * `<div class="adw-entry-row-prefixes">` both put it first.
     */
    add_prefix(view: View): void {
        this._addPrefix(view, 'start');
    }

    private _addPrefix(view: View, where: 'start' | 'end'): void {
        wearPlaceClass(view, 'adw-row-prefix');
        this._prefixes.add(view, where);
    }

    /** The prefix added last, or `null`. */
    get prefix(): View | null {
        return this._prefixes.newest;
    }

    /** Put a widget after the title — `adw_action_row_add_suffix`, which appends. */
    add_suffix(view: View): void {
        wearPlaceClass(view, 'adw-row-suffix');
        this._suffixesEdge.add(view, 'end');
    }

    /**
     * Remove a prefix or suffix previously added — `adw_action_row_remove`.
     *
     * A view that is neither throws, where C logs a critical and returns: a silent
     * no-op here is the failure the construct-props bag refuses one door over.
     */
    remove(view: View): void {
        const edge = [this._prefixes, this._suffixesEdge].find((each) => each.has(view));
        if (edge === undefined) {
            throw new TypeError(
                `${this.constructor.name}.remove(): the view is neither a prefix nor a suffix of this row. ` +
                    'remove() takes what add_prefix() and add_suffix() put in.',
            );
        }
        edge.remove(view);
        // The icon taken out by hand is what clears `icon-name`, so the property and the tree agree.
        if (view === this._iconImage) {
            this._iconImage = null;
            this.iconName = '';
        }
    }

    /** The suffix added last, or `null`. */
    get suffix(): View | null {
        return this._suffixesEdge.newest;
    }

    /**
     * An XML child goes to a named edge, and a bare one to the SUFFIX.
     *
     * The fallback is libadwaita's: `AdwActionRow`'s buildable adds an untyped child
     * with `adw_action_row_add_suffix`. Without this override, `LayoutBase`'s default
     * `addChild` drops the child into the grid with no `adw-row-prefix` /
     * `adw-row-suffix` class and no column, so it lands on top of the title.
     */
    _addChildFromBuilder(name: string, view: View): void {
        if (resolveBuilderSlot(name, ACTION_ROW_SLOTS, 'suffix') === 'prefix') this.add_prefix(view);
        else this.add_suffix(view);
    }

    /** `Adw.ActionRow:activatable-widget` — the widget this row activates. */
    get activatableWidget(): View | null {
        return this._rowState.activatableWidget;
    }

    /**
     * Set the activatable widget. Its sensitivity is copied into `activatable`;
     * clearing it LEAVES the row activatable. Call
     * {@link syncActivatableWidgetSensitivity} when the widget's
     * `isUserInteractionEnabled` changes — NativeScript has no property-change
     * notification a plain `View` write goes through, so the live half of the binding
     * has to be driven, not observed.
     */
    set activatableWidget(widget: View | null) {
        if (!this._rowState.setActivatableWidget(widget, isViewSensitive(widget))) return;
        // `G_BINDING_SYNC_CREATE` copies the widget's sensitivity across on the spot; unsetting
        // leaves `activatable` alone, which is why only a non-null widget mirrors.
        if (widget !== null) this.activatable = this._rowState.activatable;
    }

    /** Re-read the activatable widget's sensitivity — the live half of the binding. */
    syncActivatableWidgetSensitivity(): void {
        const widget = this._rowState.activatableWidget;
        if (!widget) return;
        // The returned boolean is the gate: it is false both when nothing is bound and when the
        // sensitivity is unchanged, and mirroring unconditionally would let the binding re-assert
        // itself over a direct `activatable` write that GTK's one-way binding lets stand.
        if (this._rowState.setActivatableWidgetSensitive(isViewSensitive(widget))) {
            this.activatable = this._rowState.activatable;
        }
    }

    /**
     * `adw_action_row_activate`: forward to the activatable widget, then emit
     * `activated`. A no-op while unactivatable, because a tap on a non-activatable
     * `GtkListBoxRow` never reaches here.
     *
     * FORWARDING IS SUBCLASS BUSINESS here: GTK sends `mnemonic-activate` and every
     * widget knows what that means for itself, while NativeScript has no such
     * primitive on `View` — so `AdwSwitchRow` overrides this to toggle its slider and
     * a plain action row only emits.
     */
    activate(): void {
        if (!this.activatable) return;
        const data: EventData = { eventName: ACTIVATED, object: this };
        this.notify(data);
    }

    /** `Adw.PreferencesRow:use-markup` — whether the title and subtitle are Pango markup. Defaults to `true`. */
    get useMarkup(): boolean {
        return this._useMarkup;
    }

    set useMarkup(value: boolean | string) {
        this._useMarkup = xmlBoolean(value, this._useMarkup);
        this._applyLabels();
    }

    /** `Adw.ActionRow:title-lines` — the most lines the title takes; `0`, the default, is no limit. */
    get titleLines(): number {
        return this._titleLines;
    }

    set titleLines(value: number | string) {
        this._titleLines = Math.max(0, xmlNumber(value, this._titleLines));
        // A limited label ends in an ellipsis on the platform, as the row's does in GTK.
        applyLineLimit(this._titleLabel, this._titleLines);
    }

    /** `Adw.ActionRow:subtitle-lines` — the same for the subtitle. */
    get subtitleLines(): number {
        return this._subtitleLines;
    }

    set subtitleLines(value: number | string) {
        this._subtitleLines = Math.max(0, xmlNumber(value, this._subtitleLines));
        applyLineLimit(this._subtitleLabel, this._subtitleLines);
    }

    /** `Adw.ActionRow:subtitle-selectable` — whether a long press selects the subtitle, to copy it. */
    get subtitleSelectable(): boolean {
        return this._subtitleSelectable;
    }

    set subtitleSelectable(value: boolean | string) {
        this._subtitleSelectable = xmlBoolean(value, this._subtitleSelectable);
        this._applySubtitleSelectable();
    }

    private _applySubtitleSelectable(): void {
        // Only Android has the switch on a label, and its native view exists once the row is loaded.
        const native = this._subtitleLabel.nativeViewProtected as { setTextIsSelectable?(on: boolean): void } | null;
        native?.setTextIsSelectable?.(this._subtitleSelectable);
    }

    /**
     * Whether this row's own title visibility follows `string_is_not_empty`.
     *
     * `AdwEntryRow` sets it `false`: its two titles are the endpoints of libadwaita's
     * empty↔filled CROSS-FADE, so which shows is decided by `emptyTarget`, not by
     * whether the string is empty. Without the opt-out, setting a title on an entry
     * row reveals the small floating label on top of the large placeholder.
     */
    protected _managesTitleVisibility = true;

    /** Push the derived label text + visibility onto the two `Label`s. */
    protected _applyLabels(): void {
        const visuals = rowLabelVisuals({ title: this.title, subtitle: this.subtitle });
        drawTemplateText(this._titleLabel, visuals.title, this._useMarkup);
        if (this._managesTitleVisibility) {
            this._titleLabel.visibility = visuals.titleVisibility;
            // A stack starts at its top, so a title alone takes the whole line and centres in it.
            if (this.subtitle === '') this._titleLabel.addPseudoClass(TITLE_ALONE);
            else this._titleLabel.deletePseudoClass(TITLE_ALONE);
        }
        drawTemplateText(this._subtitleLabel, visuals.subtitle, this._useMarkup);
        this._subtitleLabel.visibility = visuals.subtitleVisibility;
    }

    /**
     * Put the named icon in the prefix slot, or take it out again — the render half of
     * `icon-name`, run from `notify::icon-name`.
     *
     * Everything that can refuse happens BEFORE the write reaches here: an unparseable value is
     * the seam's throw, and there is nothing left for this to reject (see the header on why it
     * could not throw anyway). `remove()` is what clears the field on the way out.
     */
    private _applyIconName(): void {
        const name = this.iconName;
        if (name === '') {
            if (this._iconImage !== null) this.remove(this._iconImage);
            return;
        }
        if (this._iconImage === null) {
            this._iconImage = new GtkImage();
            // After the prefixes, before the title, as `adw-action-row.ui` orders them.
            this._addPrefix(this._iconImage, 'end');
        }
        this._iconImage.iconName = name;
    }
}
