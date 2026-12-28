// The GTK half of `@gjsify/adwaita-web`'s vocabulary — `Gtk.Entry`, `Gtk.Button`, one
// member per element that `WEB_ELEMENT_ALIGNMENT` declares an alias of a `gtk-*` tag.
// `export * as Gtk from './namespace/gtk.js'` in `src/index.ts` makes it the namespace.
//
// The derivation, the reason these are NOT `Adw.*`, why the `webOnly` elements have no
// member, and why this is a re-export barrel rather than an object literal are all in
// `./adw.ts`. One statement of it, because a second copy is the one that drifts.
//
// `Gtk.CheckButton` IS `GtkCheckButton`, NOT `AdwRadio` — the one GIR name two elements
// declare. GTK4 has no radio type: a radio is a GtkCheckButton with its `group` set,
// which is what `<adw-radio>`'s own `why` in the ledger says. So the plain form takes the
// GIR name and the grouped one keeps its flat export in `src/index.ts`.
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
// ADR 0100: the file dialog is no element either — `present`-less, it asks the driver
// `../file-chooser-host.ts` registers (imported by `./gio.ts`) and resolves a `Gio.File`.
export { GtkFileDialog as FileDialog, GtkFileFilter as FileFilter, DialogError } from '@gjsify/adwaita-core';
export {
    AccessibleProperty,
    AccessibleRole,
    Align,
    ArrowType,
    ContentFit,
    DirectionType,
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
} from './gtk-enums.js';
export {
    GtkEventControllerFocus as EventControllerFocus,
    GtkEventControllerKey as EventControllerKey,
    DropTarget,
    GtkGestureDrag as GestureDrag,
    EventSequenceState,
} from '@gjsify/adwaita-core';
export { GtkAboutDialog as AboutDialog } from '../elements/gtk-about-dialog.js';
export { GtkActionBar as ActionBar } from '../elements/gtk-action-bar.js';
export { GtkApplicationWindow as ApplicationWindow } from '../elements/gtk-application-window.js';
export { GtkAspectFrame as AspectFrame } from '../elements/gtk-aspect-frame.js';
export { GtkBox as Box } from '../elements/gtk-box.js';
export { GtkButton as Button } from '../elements/gtk-button.js';
export { GtkCalendar as Calendar } from '../elements/gtk-calendar.js';
export { GtkCenterBox as CenterBox } from '../elements/gtk-center-box.js';
export { GtkCheckButton as CheckButton } from '../elements/checks.js';
export { GtkColorDialogButton as ColorDialogButton } from '../elements/gtk-color-dialog-button.js';
export { GtkColumnView as ColumnView } from '../elements/gtk-column-view.js';
export { GtkDropDown as DropDown } from '../elements/gtk-drop-down.js';
export { GtkDrawingArea as DrawingArea } from '../elements/gtk-drawing-area.js';
export { GtkDragIcon as DragIcon } from '../elements/gtk-drag-icon.js';
export { GtkEditableLabel as EditableLabel } from '../elements/gtk-editable-label.js';
export { GtkEmojiChooser as EmojiChooser } from '../elements/gtk-emoji-chooser.js';
export { GtkEntry as Entry } from '../elements/gtk-entry.js';
export { GtkExpander as Expander } from '../elements/gtk-expander.js';
export { GtkFixed as Fixed } from '../elements/gtk-fixed.js';
export { GtkFlowBox as FlowBox } from '../elements/gtk-flow-box.js';
export { GtkFlowBoxChild as FlowBoxChild } from '../elements/gtk-flow-box-child.js';
export { GtkFontDialogButton as FontDialogButton } from '../elements/gtk-font-dialog-button.js';
export { GtkFrame as Frame } from '../elements/gtk-frame.js';
export { GtkGLArea as GLArea } from '../elements/gtk-gl-area.js';
export { GtkGraphicsOffload as GraphicsOffload } from '../elements/gtk-graphics-offload.js';
export { GtkGrid as Grid } from '../elements/gtk-grid.js';
export { GtkGridView as GridView } from '../elements/gtk-grid-view.js';
export { GtkHeaderBar as HeaderBar } from '../elements/gtk-header-bar.js';
export { GtkImage as Image } from '../elements/gtk-image.js';
export { GtkLinkButton as LinkButton } from '../elements/gtk-link-button.js';
export { GtkLabel as Label } from '../elements/gtk-label.js';
export { GtkInscription as Inscription } from '../elements/gtk-inscription.js';
export { GtkLevelBar as LevelBar } from '../elements/gtk-level-bar.js';
export { GtkListBox as ListBox } from '../elements/gtk-list-box.js';
export { GtkListBoxRow as ListBoxRow } from '../elements/gtk-list-box-row.js';
export { GtkListView as ListView } from '../elements/gtk-list-view.js';
export { GtkMediaControls as MediaControls } from '../elements/gtk-media-controls.js';
export { GtkMenuButton as MenuButton } from '../elements/gtk-menu-button.js';
export { GtkNotebook as Notebook } from '../elements/gtk-notebook.js';
export { GtkOverlay as Overlay } from '../elements/gtk-overlay.js';
export { GtkPageSetupUnixDialog as PageSetupUnixDialog } from '../elements/gtk-page-setup-unix-dialog.js';
export { GtkPaned as Paned } from '../elements/gtk-paned.js';
export { GtkPasswordEntry as PasswordEntry } from '../elements/gtk-password-entry.js';
export { GtkPicture as Picture } from '../elements/gtk-picture.js';
export { GtkPopover as Popover } from '../elements/gtk-popover.js';
export { GtkPopoverBin as PopoverBin } from '../elements/gtk-popover-bin.js';
export { GtkPopoverMenu as PopoverMenu } from '../elements/gtk-popover-menu.js';
export { GtkPopoverMenuBar as PopoverMenuBar } from '../elements/gtk-popover-menu-bar.js';
export { GtkPrintUnixDialog as PrintUnixDialog } from '../elements/gtk-print-unix-dialog.js';
export { GtkProgressBar as ProgressBar } from '../elements/gtk-progress-bar.js';
export { GtkRevealer as Revealer } from '../elements/gtk-revealer.js';
export { GtkScale as Scale } from '../elements/gtk-scale.js';
export { GtkScaleButton as ScaleButton } from '../elements/gtk-scale-button.js';
export { GtkSearchBar as SearchBar } from '../elements/gtk-search-bar.js';
export { GtkSearchEntry as SearchEntry } from '../elements/gtk-search-entry.js';
export { GtkScrolledWindow as ScrolledWindow } from '../elements/gtk-scrolled-window.js';
export { GtkScrollbar as Scrollbar } from '../elements/gtk-scrollbar.js';
export { GtkSeparator as Separator } from '../elements/gtk-separator.js';
export { GtkSpinButton as SpinButton } from '../elements/gtk-spin-button.js';
export { GtkSpinner as Spinner } from '../elements/gtk-spinner.js';
export { GtkStack as Stack } from '../elements/gtk-stack.js';
export { GtkStackPage as StackPage } from '../elements/gtk-stack-page.js';
export { GtkStackSidebar as StackSidebar } from '../elements/gtk-stack-sidebar.js';
export { GtkStackSwitcher as StackSwitcher } from '../elements/gtk-stack-switcher.js';
export { GtkStringList as StringList, GtkStringObject as StringObject } from '@gjsify/adwaita-core';
export { GtkSwitch as Switch } from '../elements/gtk-switch.js';
export { GtkText as Text } from '../elements/gtk-text.js';
export { GtkTextView as TextView } from '../elements/gtk-text-view.js';
export { GtkToggleButton as ToggleButton } from '../elements/gtk-toggle-button.js';
export { GtkTreeExpander as TreeExpander } from '../elements/gtk-tree-expander.js';
export { GtkVideo as Video } from '../elements/gtk-video.js';
export { GtkWindow as Window } from '../elements/gtk-window.js';
// ADR 0098 Amendment 4: the `Gtk.Window` subset both ports and GJS share, for code that runs on all three.
export type { WindowCommon } from '@gjsify/adwaita-core';
export { GtkWindowControls as WindowControls } from '../elements/gtk-window-controls.js';
export { GtkViewport as Viewport } from '../elements/gtk-viewport.js';
export { GtkWindowHandle as WindowHandle } from '../elements/gtk-window-handle.js';
export { ApplicationInhibitFlags } from '@gjsify/adwaita-core';
export {
    ActivateAction,
    AlternativeTrigger,
    CallbackAction,
    KeyvalTrigger,
    MnemonicAction,
    MnemonicTrigger,
    NamedAction,
    NeverTrigger,
    NothingAction,
    Shortcut,
    ShortcutAction,
    ShortcutActionFlags,
    ShortcutController,
    ShortcutScope,
    ShortcutTrigger,
    SignalAction,
} from '@gjsify/adwaita-core';
export { GtkApplication as Application } from '../application.js';
export {
    STYLE_PROVIDER_PRIORITY_APPLICATION,
    STYLE_PROVIDER_PRIORITY_FALLBACK,
    STYLE_PROVIDER_PRIORITY_SETTINGS,
    STYLE_PROVIDER_PRIORITY_THEME,
    STYLE_PROVIDER_PRIORITY_USER,
} from '@gjsify/adwaita-core';
export { CssProvider, FileLauncher, IconTheme, show_uri, StyleContext, Settings, UriLauncher } from './gtk-platform.js';
export { GtkSizeGroup as SizeGroup } from './size-group.js';
export { GtkTextBuffer as TextBuffer } from '@gjsify/adwaita-core';
export type { TextIter } from '@gjsify/adwaita-core';
export { WidgetElement as Widget } from '../widget-element.js';
