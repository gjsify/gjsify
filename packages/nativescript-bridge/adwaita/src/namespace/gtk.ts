// The GTK half of `@gjsify/adwaita-nativescript`'s vocabulary — `Gtk.Entry`, `Gtk.Button`,
// one member per widget that `NS_WIDGET_ALIGNMENT` declares a `gir` alias of a GTK GType.
// `export * as Gtk from './namespace/gtk.js'` in `src/index.ts` makes it the namespace.
//
// The derivation, the three widgets with no member, and why this is a re-export barrel
// rather than the object literal § Amendment 7 left here are all in `./adw.ts`. One
// statement of it, because a second copy is the one that drifts.
//
// `Gtk.Image` IS `GtkImage`, and it is the one member whose binding does not read like its
// name. Converging the CLASS would also change the bare name (`icon` -> `image`), which is
// what `check-storybook-widget-coverage.mjs` joins the two renderers on, so the rename
// waits for `@gjsify/adwaita-web` to make it in the same change — ADR 0034 § Amendment 7,
// § Clause 1. The namespace does not have to wait: the member is read off the GIR tag the
// ledger already declares, so `Gtk.Image` is right here today and stays right after the
// class is renamed.
//
// THREE MEMBERS HERE ARE NOT WIDGETS — `Gtk.Adjustment`, `Gtk.StringList` and the
// `Gtk.StringObject` the list holds, the values an `adjustment` and a `model` property take.
// ADR 0034 § Amendment 19 is what lets a clause-2 namespace carry them,
// `CONSTRUCTIBLE_VALUES` in `scripts/value-types.mjs` is where each one is declared, and the
// GIR answers for all three in gtk-host's committed `generated/value-types.mts`. They are
// re-exported from `@gjsify/adwaita-core`, which is where the portable list and adjustment
// already live.
//
// `Gtk.StringList` IS A LIST MODEL, NOT AN ARRAY (ADR 0122). The first version of it was an
// `Array` subclass, which made `model: ['a','b']` and `model: new Gtk.StringList(…)` the same
// write; it is now what GTK ships — `Implements: [Gio.ListModel]`, items that are
// `Gtk.StringObject`s, read by `get_n_items` / `get_item` and never by `length` or `[0]`.

export { GtkAdjustment as Adjustment } from '@gjsify/adwaita-core';
// ADR 0100: the file dialog is no widget either — it asks the driver `../file-chooser-host.ts`
// registers (imported by `./gio.ts`) and resolves a `Gio.File`.
export { GtkFileDialog as FileDialog, GtkFileFilter as FileFilter, DialogError } from '@gjsify/adwaita-core';
export {
    AccessibleProperty,
    Align,
    ArrowType,
    ContentFit,
    InputPurpose,
    Justification,
    License,
    NaturalWrapMode,
    Orientation,
    PolicyType,
    PropagationPhase,
    SelectionMode,
    SizeGroupMode,
    StackTransitionType,
    TextDirection,
    TextExtendSelection,
    TextWindowType,
    WrapMode,
} from '../widgets/gtk-enums.js';
export { GtkActionBar as ActionBar } from '../widgets/gtk-action-bar.js';
export { GtkBox as Box } from '../widgets/gtk-box.js';
export { GtkCenterBox as CenterBox } from '../widgets/gtk-center-box.js';
export { GtkButton as Button } from '../widgets/gtk-button.js';
export { GtkDropDown as DropDown } from '../widgets/gtk-drop-down.js';
export { GtkCheckButton as CheckButton } from '../widgets/gtk-check-button.js';
export { GtkDrawingArea as DrawingArea } from '../widgets/gtk-drawing-area.js';
export { GtkEntry as Entry } from '../widgets/gtk-entry.js';
export { GtkFlowBox as FlowBox } from '../widgets/gtk-flow-box.js';
export { GtkGrid as Grid } from '../widgets/gtk-grid.js';
export { GtkFrame as Frame } from '../widgets/gtk-frame.js';
export { GtkImage as Image } from '../widgets/gtk-image.js';
export { GtkLabel as Label } from '../widgets/gtk-label.js';
export { GtkLinkButton as LinkButton } from '../widgets/gtk-link-button.js';
export { GtkProgressBar as ProgressBar } from '../widgets/gtk-progress-bar.js';
export { GtkSearchEntry as SearchEntry } from '../widgets/gtk-search-entry.js';
export { GtkLevelBar as LevelBar } from '../widgets/gtk-level-bar.js';
export { GtkListBox as ListBox } from '../widgets/gtk-list-box.js';
export { GtkListBoxRow as ListBoxRow } from '../widgets/gtk-list-box-row.js';
export { GtkPasswordEntry as PasswordEntry } from '../widgets/gtk-password-entry.js';
export { GtkPicture as Picture } from '../widgets/gtk-picture.js';
export { GtkMenuButton as MenuButton } from '../widgets/gtk-menu-button.js';
export { GtkPopover as Popover } from '../widgets/gtk-popover.js';
export { GtkPopoverMenu as PopoverMenu } from '../widgets/gtk-popover-menu.js';
export { GtkOverlay as Overlay } from '../widgets/gtk-overlay.js';
export { GtkRevealer as Revealer } from '../widgets/gtk-revealer.js';
export { GtkScrolledWindow as ScrolledWindow } from '../widgets/gtk-scrolled-window.js';
export { GtkWindow as Window } from '../widgets/gtk-window.js';
export { GtkApplicationWindow as ApplicationWindow } from '../widgets/gtk-application-window.js';
// ADR 0098 Amendment 4: the `Gtk.Window` subset both ports and GJS share, for code that runs on all three.
export type { WindowCommon } from '@gjsify/adwaita-core';
export { GtkSizeGroup as SizeGroup } from '../values/size-group.js';
export { GtkSpinner as Spinner } from '../widgets/gtk-spinner.js';
export { GtkSeparator as Separator } from '../widgets/gtk-separator.js';
export { GtkStack as Stack } from '../widgets/gtk-stack.js';
export { GtkStackPage as StackPage } from '../widgets/stack-page.js';
export { GtkStringList as StringList, GtkStringObject as StringObject } from '@gjsify/adwaita-core';
export { GtkText as Text } from '../widgets/gtk-text.js';
export { GtkTextView as TextView } from '../widgets/gtk-text-view.js';
export { GtkToggleButton as ToggleButton } from '../widgets/gtk-toggle-button.js';
export { GtkViewport as Viewport } from '../widgets/gtk-viewport.js';
export {
    DropTarget,
    GtkEventControllerFocus as EventControllerFocus,
    EventSequenceState,
    GtkEventControllerKey as EventControllerKey,
    GtkGestureDrag as GestureDrag,
} from '@gjsify/adwaita-core';
export { ApplicationInhibitFlags } from '@gjsify/adwaita-core';
export { GtkApplication as Application } from '../widgets/application.js';
export {
    STYLE_PROVIDER_PRIORITY_APPLICATION,
    STYLE_PROVIDER_PRIORITY_FALLBACK,
    STYLE_PROVIDER_PRIORITY_SETTINGS,
    STYLE_PROVIDER_PRIORITY_THEME,
    STYLE_PROVIDER_PRIORITY_USER,
} from '@gjsify/adwaita-core';
export { CssProvider, FileLauncher, IconTheme, Settings, show_uri, StyleContext, UriLauncher } from './gtk-platform.js';
export { GtkTextBuffer as TextBuffer } from '@gjsify/adwaita-core';
export type { TextIter } from '@gjsify/adwaita-core';
