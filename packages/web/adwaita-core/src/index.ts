// @gjsify/adwaita-core — headless Adwaita widget behavior (ADR 0004).
//
// Renderer-agnostic logic shared by the Adwaita design-identity renderers
// (`@gjsify/adwaita-web`, `@gjsify/adwaita-nativescript`; GTK stays native
// Libadwaita). Pure TS: NO platform imports (no `gi://`, no `@girs/*`, no
// `@nativescript/core`, no DOM assumptions), no `/register` subpath, no
// `globalThis` writes but one (the Gio resource registry's non-enumerable
// singleton mark, ADR 0116 § 3) — pure named exports only. Follows the
// `@gjsify/storybook-core` seam pattern: behavior lives here once, renderers
// stay thin adapters.
//
// Seed modules (implementation step 1): breakpoint condition grammar/parser/
// evaluator + the transition-only `AdwBreakpoint` apply/unapply state machine,
// and the light/dark color-scheme observable. Step 2: the toast queue
// (one-at-a-time + auto-dismiss lifecycle) and the alert-dialog response model.
// Step 3: the row interaction state machines — expander disclosure, combo
// selection, spin clamp/step, toggle-group selection. Step 4: pure derivations
// ported straight from the libadwaita C source and held to per-input vectors
// that BOTH renderers assert against — see `@gjsify/adwaita-core/conformance`.

// --- Action-row family (Adw.ActionRow/SwitchRow/ButtonRow/WindowTitle) ---
export {
    ActionRowState,
    BUTTON_ROW_ACTIVATABLE,
    ButtonRowState,
    SwitchRowState,
    WindowTitleState,
    deriveRowLabels,
} from './action-row.js';
export type {
    ActionRowRenderState,
    AdwRowLabelInput,
    AdwRowLabels,
    ButtonRowRenderState,
    WindowTitleRenderState,
} from './action-row.js';

// --- About dialog (Adw.AboutDialog licences, credits, page visibility) ---
export {
    ADW_ABOUT_DIALOG_LABELS,
    ADW_LINK_ROW_ICON_NAME,
    ADW_LINK_ROW_MAIL_ICON_NAME,
    linkRowIconName,
    linkRowTooltip,
    ADW_CREDITS_SECTION_TITLES,
    ADW_LEGAL_DEFAULT_TITLE,
    ADW_LICENSES,
    ADW_LICENSE_ALIASES,
    ADW_LICENSE_DEFAULTS,
    ADW_LICENSE_WARRANTY_TEMPLATE,
    ADW_TRANSLATOR_CREDITS_SENTINELS,
    GTK_LICENSE,
    aboutDialogVisibility,
    acknowledgementSections,
    creditsSections,
    flatCardShowsWebsite,
    isLicenseType,
    legalSectionVisible,
    legalSections,
    legalMarkupText,
    legalVisible,
    licenseText,
    licenseTypeForNick,
    licenseTypeForSpdxId,
    parseCreditPerson,
    refuseNewFromAppdata,
    setLicense,
    setLicenseType,
    translatorCreditsPeople,
} from './about-dialog.js';
export type {
    AdwAboutDialogProps,
    AdwAboutDialogVisibility,
    AdwCreditPerson,
    AdwCreditsInput,
    AdwCreditsSection,
    AdwCreditsSectionInput,
    AdwLegalInput,
    AdwLegalSection,
    AdwLegalSectionInput,
    AdwLicenseAlias,
    AdwLicenseInfo,
    AdwLicenseNotify,
    AdwLicenseState,
    AdwLicenseTransition,
    AdwLicenseType,
} from './about-dialog.js';
export { RELEASE_NOTES_LABELS, releaseNotesBuffer } from './release-notes.js';
export type {
    ReleaseNotesBuffer,
    ReleaseNotesError,
    ReleaseNotesInput,
    ReleaseNotesLabels,
    ReleaseNotesSegment,
    ReleaseNotesTag,
} from './release-notes.js';

// --- Avatar derivation (Adw.Avatar initials + colour) ---
export {
    AVATAR_COLOR_COUNT,
    AVATAR_COLORS,
    avatarColor,
    avatarColorClass,
    avatarFontSize,
    avatarIconSize,
    avatarInitials,
    avatarMaxFontSize,
    avatarMode,
    flattenAvatarGradient,
    gStrHash,
    randomAvatarColorClass,
} from './avatar.js';
export type { AdwAvatarColor, AdwAvatarMode } from './avatar.js';

// --- Banner defaults + derivations (Adw.Banner) ---
export {
    ADW_BANNER_BUTTON_MIN_WIDTH,
    ADW_BANNER_BUTTON_MIN_WIDTH_BELOW,
    ADW_BANNER_PADDING,
    ADW_BANNER_VERTICAL_SPACING,
    ADW_BANNER_BUTTON_STYLES,
    ADW_BANNER_BUTTON_STYLE_CLASSES,
    ADW_BANNER_DEFAULTS,
    bannerArrangement,
    bannerButtonStyleClasses,
    bannerButtonText,
    bannerButtonVisible,
    bannerRenderState,
    isBannerButtonStyle,
    parseBannerButtonStyle,
} from './banner.js';
export type { AdwBannerArrangement, AdwBannerButtonStyle, AdwBannerProps, AdwBannerRenderState } from './banner.js';

// --- Button content: icon+label slots + the parent-button style class (Adw.ButtonContent) ---
export {
    ADW_BUTTON_CONTENT_DEFAULTS,
    BUTTON_CONTENT_BOX_SPACING,
    BUTTON_CONTENT_FALLBACK_ICON,
    BUTTON_CONTENT_STYLE_CLASS,
    buttonContentEllipsize,
    buttonContentIconExpands,
    buttonContentIconIsEmpty,
    buttonContentIconName,
    buttonContentLabelText,
    buttonContentLabelVisible,
    buttonContentRenderState,
    buttonContentStyleTargetIndex,
} from './button-content.js';
export type {
    AdwButtonContentProps,
    AdwButtonContentRenderState,
    ButtonContentAncestor,
    ButtonContentEllipsize,
} from './button-content.js';

// --- Button style classes (Gtk.Button + Adwaita style classes) ---
export { ADW_BUTTON_STYLE_ALIASES, ADW_BUTTON_STYLE_CLASSES, buttonStyleClass, buttonStyleClasses } from './button.js';
export type { AdwButtonStyleClass } from './button.js';

// --- Checks + radio-group exclusivity (Adwaita check/radio) ---
export { RadioGroupState, resolveCheckState } from './checks.js';
export type { AdwCheckState, RadioGroupChange, RadioGroupListener } from './checks.js';
export { checkActivationFlips, checkGroupNeighbours, isRadioCheck, setCheckGroup } from './check-group.js';

// --- Responsive breakpoints (Adw.Breakpoint / Adw.BreakpointCondition) ---
export { AdwBreakpoint, evaluateBreakpointCondition, parseBreakpointCondition } from './breakpoint.js';
export type {
    AdwBreakpointHandlers,
    BreakpointBound,
    BreakpointConditionGroup,
    BreakpointConditionLeaf,
    BreakpointConditionNode,
    BreakpointDimension,
    BreakpointSize,
} from './breakpoint.js';

// --- Accent colours (AdwAccentColor + the OkLab standalone derivation) ---
export {
    ADW_ACCENT_BG_COLORS,
    ADW_ACCENT_COLOR_NAMES,
    ADW_ACCENT_FG_COLOR,
    ADW_DEFAULT_ACCENT_COLOR,
    adwaitaAccent,
    adwaitaAccentBgColor,
    adwaitaAccentColor,
    adwaitaStandaloneColor,
    formatAdwRgb,
    isAdwAccentColorName,
    nearestAccent,
    onAdwaitaAccentChanged,
    parseAdwRgb,
    setAdwaitaAccent,
} from './accent.js';
export type { AdwAccentColorName, AdwRgb } from './accent.js';
export { APPLE_ACCENT_COLORS, APPLE_MULTICOLOR_ACCENT, adwAccentFromAppleAccentColor } from './apple-accent.js';

// --- Desktop appearance (system accent + colour scheme) and its web handoff, ADR 0078 ---
export {
    ADW_ACCENT_META,
    ADW_ACCENT_META_SYSTEM,
    ADW_COLOR_SCHEME_META,
    ADW_SYSTEM_COLOR_SCHEMES,
    appearanceFromMeta,
    isAdwSystemColorScheme,
    parseDesktopAppearance,
    renderAppearanceMeta,
} from './appearance.js';
export type { AdwSystemColorScheme, AppearanceMeta, DesktopAppearance } from './appearance.js';

// --- Color scheme (light/dark) ---
export {
    DEFAULT_ICON_COLOR,
    DEFAULT_ICON_COLOR_DARK,
    adwaitaColorScheme,
    isThemeIconColor,
    onAdwaitaColorSchemeChanged,
    setAdwaitaColorScheme,
    themeIconColor,
    toggleAdwaitaColorScheme,
} from './color-scheme.js';
export type { AdwColorScheme } from './color-scheme.js';

// --- Data grid (AdwDataGrid — the aligned numeric grid; ours, not upstream's) ---
export {
    ADW_DATA_GRID_ROW_VARIANTS,
    DATA_GRID_CELL_CLASS,
    DATA_GRID_ROW_CLASS,
    dataGridCellText,
    dataGridColumnAlign,
    dataGridColumnClasses,
    dataGridRowInteractive,
    dataGridTrackTemplate,
    dataGridTracks,
    normalizeDataGridColumns,
    normalizeDataGridVariant,
} from './data-grid.js';
export type {
    AdwDataGridAlign,
    AdwDataGridCellValue,
    AdwDataGridColumn,
    AdwDataGridRow,
    AdwDataGridRowVariant,
    DataGridTrack,
} from './data-grid.js';

// --- Toast queue (Adw.ToastOverlay / Adw.Toast) ---
export { AdwToast, AdwToastQueue, DEFAULT_TOAST_TIMEOUT } from './toast.js';
export type {
    AdwToastOptions,
    AdwToastQueueHandlers,
    AdwToastQueueOptions,
    ToastScheduler,
    ToastTimerHandle,
} from './toast.js';
export { Toast, ToastOverlayQueue, ToastPriority } from './toast-object.js';
export type { ToastOverlayQueueOptions } from './toast-object.js';

// --- Dialogs: alert responses + bottom-sheet dismissal (Adw.AlertDialog / Adw.BottomSheet) ---
export {
    AdwAlertResponses,
    BottomSheetPresentation,
    resolveBottomSheetChrome,
    resolveBottomSheetClose,
    resolveBottomSheetOpen,
    resolveBottomSheetSwipeTracker,
} from './dialog.js';
export type {
    AdwAlertResponse,
    AdwResponseAppearance,
    AdwResponseOptions,
    BottomSheetChrome,
    BottomSheetChromeState,
    BottomSheetCloseOutcome,
    BottomSheetCloseSource,
    BottomSheetCloseState,
    BottomSheetLayer,
    BottomSheetOpenOutcome,
    BottomSheetOpenSource,
    BottomSheetOpenState,
    BottomSheetPresentationListener,
    BottomSheetPresentationOptions,
    BottomSheetSwipeTrackerConfig,
    BottomSheetSwipeTrackerState,
    BottomSheetTeardownCallback,
    OrderedConfirmResponses,
} from './dialog.js';

// --- The portable list model (the item vocabulary + items-changed — ADR 0046) ---
export { ADW_COMBO_NO_SELECTION, listItemsChanged, normalizeComboOptions, parseListModel } from './list.js';
export type {
    AdwComboOption,
    AdwComboOptionInput,
    AdwListItemsChanged,
    AdwListModel,
    AdwListModelInput,
} from './list.js';

// --- The view half of that model: factory, selection rules, columns (ADR 0089) ---
export {
    ADW_COLUMN_VIEW_NO_FIXED_WIDTH,
    ADW_GRID_VIEW_MAX_COLUMNS,
    ADW_GRID_VIEW_MIN_COLUMNS,
    columnViewSort,
    columnViewTracks,
    gridViewColumns,
    listItemField,
    listViewSelect,
    listViewSelectAll,
    ListViewState,
    normalizeColumnViewColumns,
    normalizeListSelectionMode,
    parseColumnViewColumns,
} from './list-view.js';
export type {
    AdwColumnViewColumn,
    AdwColumnViewSort,
    AdwListItemContext,
    AdwListItemFactory,
    AdwListItemField,
    AdwListSelectStep,
    AdwListSelection,
    AdwListSelectionMode,
    AdwListSelectResult,
    ListViewItemsListener,
    ListViewSelectionChange,
    ListViewSelectionListener,
} from './list-view.js';

// --- Gtk.TreeExpander's node arithmetic and shortcuts (ADR 0089) ---
export { treeExpanderAction, treeExpanderExpanded, treeExpanderLayout } from './tree-expander.js';
export type {
    AdwTreeExpanderAction,
    AdwTreeExpanderIcon,
    AdwTreeExpanderKeyState,
    AdwTreeExpanderLayout,
    AdwTreeExpanderOptions,
    AdwTreeExpanderRow,
} from './tree-expander.js';

// --- The selection rules of the two child-holding containers (Gtk.ListBox / Gtk.FlowBox) ---
export {
    listBoxSelect,
    listBoxSelectAll,
    listBoxSelectRow,
    listBoxUnselectAll,
    listBoxUnselectRow,
    normalizeBoxSelectionMode,
} from './box-selection.js';
export type { AdwBoxSelectResult, AdwBoxSelection, AdwBoxSelectionMode, AdwBoxSelectStep } from './box-selection.js';

// --- Gtk.Calendar's date arithmetic (the 6x7 grid, ISO weeks, the clamped steps) ---
export {
    CALENDAR_MARK_MAX,
    CALENDAR_MARK_MIN,
    CALENDAR_YEAR_MAX,
    CALENDAR_YEAR_MIN,
    calendarClearMarks,
    calendarDayIsMarked,
    calendarDays,
    calendarDaysInMonth,
    calendarIsLeapYear,
    calendarMarkDay,
    calendarNavigationButtons,
    calendarSelectDay,
    calendarStep,
    calendarWeekNumber,
    calendarWeekStart,
} from './calendar.js';
export type {
    AdwCalendarCell,
    AdwCalendarCellMonth,
    AdwCalendarDate,
    AdwCalendarNavigation,
    AdwCalendarSelectResult,
    AdwCalendarStep,
} from './calendar.js';

// --- The portable adjustment (Gtk.Adjustment's six numbers + its two signals — ADR 0047) ---
export {
    ADW_ADJUSTMENT_DEFAULTS,
    adjustmentRange,
    clampAdjustmentValue,
    normalizeAdjustment,
    parseAdjustment,
    snapAdjustmentValue,
    SpinState,
} from './adjustment.js';
export type {
    AdwAdjustment,
    AdwAdjustmentInput,
    SpinStateChange,
    SpinStateListener,
    SpinStateRangeListener,
} from './adjustment.js';

// --- The GIR authoring doors onto the two values above (ADR 0034 § Amendment 19) ---
// Prefixed here, as clause 1 prefixes every class: the ports re-export them as
// `Gtk.StringList` / `Gtk.Adjustment`, which is the name an author writes.
export { GtkAdjustment } from './gtk-adjustment.js';
export type { GtkAdjustmentProps } from './gtk-adjustment.js';
export { GtkStringList, GtkStringObject, INVALID_LIST_POSITION } from './gtk-string-list.js';
export type { GtkStringListProps } from './gtk-string-list.js';

// NOT prefixed for a library, because no library has it: a `Gio.ListModel` of two-field option
// items is what a GTK author builds out of `Gio.ListStore` plus a `GObject` subclass of their
// own, and this is that subclass, written once (ADR 0122 § 6, `option-list.ts`).
export { GjsifyOptionList, GjsifyOptionObject, readModelWrite } from './option-list.js';
export type { GjsifyOptionListProps } from './option-list.js';

// --- Row interaction state machines (Adw.ExpanderRow/ComboRow/ToggleGroup) ---
export { ComboState, ExpanderState, ToggleGroupState, keptToggles, toggleIndexOfName } from './rows.js';
export type {
    ComboItemsListener,
    ComboNotify,
    ComboNotifyListener,
    ComboStateChange,
    ComboStateListener,
    ComboWatchableModel,
    ExpanderNotify,
    ExpanderStateListener,
    ToggleGroupStateChange,
    ToggleGroupStateListener,
} from './rows.js';

// --- Gtk.Box / Gtk.Label property readings and the label's text reduction ---
export {
    boxShrinkAllocation,
    DEFAULT_BOX_SPACING,
    distributeNaturalAllocation,
    normalizeBoxOrientation,
    normalizeBoxSpacing,
} from './box.js';
export type { BoxOrientation, RequestedSize } from './box.js';
export {
    DEFAULT_LABEL_ELLIPSIZE,
    DEFAULT_LABEL_LINES,
    DEFAULT_LABEL_MAX_WIDTH_CHARS,
    DEFAULT_LABEL_WIDTH_CHARS,
    DEFAULT_LABEL_WRAP_MODE,
    DEFAULT_LABEL_XALIGN,
    DEFAULT_LABEL_YALIGN,
    LABEL_ELLIPSIZE_MODES,
    LABEL_JUSTIFICATIONS,
    LABEL_WRAP_MODES,
    labelDisplayText,
    labelEffectiveLines,
    labelEllipsizeOverflowValue,
    labelMarkupIsUnparseable,
    labelWidthCharsExtent,
    labelYalignAlignItems,
    normalizeLabelEllipsize,
    normalizeLabelJustify,
    normalizeLabelLines,
    normalizeLabelMaxWidthChars,
    normalizeLabelWidthChars,
    normalizeLabelWrapMode,
    normalizeLabelXalign,
    normalizeLabelYalign,
} from './label.js';
export type {
    LabelAlignItems,
    LabelEllipsizeMode,
    LabelJustification,
    LabelWidthCharsExtent,
    LabelWrapMode,
} from './label.js';
export {
    LABEL_MARKUP_STYLE_PLAIN,
    labelActivateLink,
    labelHasLinks,
    labelLinkVisited,
    labelLinksHaveTooltip,
    labelLinksInheritVisited,
    labelMarkupRender,
} from './label-markup.js';
export type {
    LabelActivateLinkSteps,
    LabelLink,
    LabelMarkupRender,
    LabelMarkupRun,
    LabelMarkupStyle,
} from './label-markup.js';

// --- GLib primitives Adwaita arithmetic is written in ---
export { adwSubtitleWriteNotifies, glibClamp, gStrStrip, gtkButtonIconNameReadback, stringIsNotEmpty } from './glib.js';
export {
    AppLaunchContext as GdkAppLaunchContext,
    ContentFormats,
    ContentProvider,
    Clipboard,
    Display,
    createGdk,
    widgetDisplayMembers,
} from './gdk.js';
export {
    CURRENT_TIME,
    CssProvider,
    EventControllerKey,
    EventControllerKey as GtkEventControllerKey,
    GtkSettings,
    IconTheme,
    STYLE_PROVIDER_PRIORITY_APPLICATION,
    STYLE_PROVIDER_PRIORITY_FALLBACK,
    STYLE_PROVIDER_PRIORITY_SETTINGS,
    STYLE_PROVIDER_PRIORITY_THEME,
    STYLE_PROVIDER_PRIORITY_USER,
    createGtkPlatform,
    deliverKeyToControllers,
    widgetControllerMembers,
} from './gtk-platform.js';
export type { GtkPlatform, PlatformHost } from './gtk-platform.js';
export { GDK_KEYS, keyvalOfKey } from './gdk-keys.js';
export type { HostKeyEvent } from './gdk-keys.js';
export {
    ActivateAction,
    AlternativeTrigger,
    CallbackAction,
    KeyMatch,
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
    registerShortcutHost,
    runShortcuts,
} from './gtk-shortcuts.js';
export type { ShortcutHost } from './gtk-shortcuts.js';
export {
    DropTarget,
    EventControllerFocus,
    EventControllerFocus as GtkEventControllerFocus,
    EventSequenceState,
    GestureDrag,
    GestureDrag as GtkGestureDrag,
    WidgetEventController,
} from './gtk-event-controllers.js';
export type { ControllerHost, HostDragEvent } from './gtk-event-controllers.js';
export { createLaunchers } from './gtk-launchers.js';
export type { LaunchableFile, LauncherHost } from './gtk-launchers.js';
export { DragAction, EVENT_PROPAGATE, EVENT_STOP, FileList, ModifierType } from './gdk-input.js';
export { GdkTexture, pictureSize, textureBytes } from './gdk-texture.js';
export type { PaintableLike, PictureSize } from './gdk-texture.js';
export { iconLookupNames, lookupResourceIcon } from './icon-theme-resources.js';
export type { IconDirection, ResourceIconMatch, ResourceIconRequest } from './icon-theme-resources.js';
export { isWidgetNode, syncDirection, widgetTreeMembers } from './widget-members.js';
export type { ClipboardHost, GdkClipboard } from './gdk.js';
export { PRIEL_CONTEXT, PRIEL_REFRESH, prielRefreshSlope, prielRefreshSpring, prielRefreshTravel } from './priel.js';
export { Point, Rect, computePoint } from './graphene.js';
export type { PointNode } from './graphene.js';
export { createGLibTimers } from './glib-timers.js';
export type { GLibTimers, SourceFunc, TimerHost } from './glib-timers.js';

// --- Gtk.FileDialog, Gio.File and the GLib values they need (ADR 0100) ---
export { GLibError, DialogError, IOErrorEnum, ResourceError, asGLibError } from './glib-error.js';
export {
    Resource as GioResource,
    ResourceLookupFlags,
    resources_register,
    resources_unregister,
    resources_lookup_data,
    resources_enumerate_children,
    resources_get_info,
} from './gio-resource.js';
export { Bytes as GLibBytes } from './glib-bytes.js';
export { Variant as GLibVariant, VariantType as GLibVariantType } from './glib-variant.js';
export { GLibDateTime, getMonotonicTime } from './glib-time.js';
export { randomInt } from './glib-random.js';
export { base64Decode } from './glib-base64.js';
export { formatSize, markupEscapeText } from './glib-text.js';
export { constantName, enumNick, nickOf, tableOf } from './enum-table.js';
export type { EnumTable } from './enum-table.js';
export { EllipsizeMode as PangoEllipsizeMode, Weight as PangoWeight, WrapMode as PangoWrapMode } from './pango.js';
export {
    FileDialog as GtkFileDialog,
    FileFilter as GtkFileFilter,
    GioFile,
    GioListStore,
    FileListModel,
    OutputStream as GioOutputStream,
    FileOutputStream as GioFileOutputStream,
    FileCreateFlags,
    promisify,
    registerFileChooserDriver,
    fileForHandle,
    fileFilterSpec,
    fileFilterAccepts,
    dismissedError,
    dialogFailedError,
    dialogError,
    AsyncResult,
    runAsync,
} from './file-chooser.js';
export type {
    AsyncReadyCallback,
    FileChooserDriver,
    FileChooserHandle,
    FileChooserRequest,
    FileChooserWriter,
    FileFilterSpec,
} from './file-chooser.js';

// --- View stack selection (Adw.ViewStack) ---
export { ViewStackState, normalizeIconName, resolvePageTitle } from './view-stack.js';
export type {
    AdwViewStackPageInfo,
    AdwViewStackPageSpec,
    ViewStackPageChanges,
    ViewStackStateChange,
    ViewStackStateListener,
} from './view-stack.js';

// --- Navigation stack (Adw.NavigationView) ---
export { BACK_BUTTON_FALLBACK_TOOLTIP, NavigationViewState, describeNavigationDiagnostic } from './navigation-view.js';
export type {
    AdwNavigationPageProps,
    NavigationChangeReason,
    NavigationDiagnostic,
    NavigationDiagnosticCode,
    NavigationDiagnosticListener,
    NavigationPagePropsResolver,
    NavigationShortcutResult,
    NavigationStackChange,
    NavigationStackListener,
    NavigationViewOptions,
} from './navigation-view.js';

// --- Sidebar selection + sections (Adw.Sidebar) ---
export {
    ADW_SIDEBAR_NO_SELECTION,
    SidebarState,
    adjustSidebarSelection,
    clampSidebarSelection,
    flattenSidebarItems,
    sidebarHeaders,
} from './sidebar.js';
export type {
    AdwSidebarItemSpec,
    AdwSidebarMode,
    AdwSidebarSectionSpec,
    SidebarActivation,
    SidebarFlatItem,
    SidebarHeaderSpec,
    SidebarItemFilter,
    SidebarSelectionChange,
    SidebarStateListener,
} from './sidebar.js';

// --- Entry rows (Adw.EntryRow / Adw.PasswordEntryRow) ---
export {
    CAPS_LOCK_ICON_NAME,
    CAPS_LOCK_TOOLTIP,
    EMPTY_ANIMATION_DURATION_MS,
    ENTRY_ROW_APPLY_ICON_NAME,
    ENTRY_ROW_APPLY_TOOLTIP,
    ENTRY_ROW_EDIT_ICON_NAME,
    ENTRY_ROW_MAX_LENGTH_LIMIT,
    ENTRY_ROW_TITLE_SPACING,
    EntryRowState,
    PASSWORD_CONCEAL_ICON_NAME,
    PASSWORD_CONCEAL_LABEL,
    PASSWORD_REVEAL_ICON_NAME,
    PASSWORD_REVEAL_LABEL,
    PasswordEntryRowState,
    clampEntryMaxLength,
    clampEntryText,
    deriveEntryRowState,
    entryRowLatches,
    entryTextLength,
    resolveEntryRowActivation,
} from './entry-row.js';
export type {
    EntryRowActivation,
    EntryRowIndicatorSink,
    EntryRowInputs,
    EntryRowRenderState,
    EntryRowStateListener,
    PasswordEntryRowRenderState,
    PasswordEntryRowStateListener,
} from './entry-row.js';

// --- Interpolation + easing (adw_lerp, AdwEasing) ---
export { adwLerp, easeInOutSine, easeOutCubic, inverseLerp } from './easing.js';

// --- Adw.Spinner animation (AdwSpinnerPaintable's breathing arc) ---
export {
    ADW_SPINNER_CYCLES_PER_LOOP,
    ADW_SPINNER_CYCLE_LENGTH,
    ADW_SPINNER_CONTRACT_DISTANCE,
    ADW_SPINNER_EXTEND_DISTANCE,
    ADW_SPINNER_IDLE_DISTANCE,
    ADW_SPINNER_MAX_ARC_LENGTH,
    ADW_SPINNER_MIN_ARC_LENGTH,
    ADW_SPINNER_N_CYCLES,
    ADW_SPINNER_OVERLAP_DISTANCE,
    ADW_SPINNER_SPIN_DURATION_MS,
    ADW_SPINNER_START_ANGLE,
    ADW_SPINNER_STILL_PROGRESS,
    ADW_SPINNER_TRACK_OPACITY,
    normalizeSpinnerAngle,
    spinnerArc,
    spinnerArcEnd,
    spinnerArcStart,
    spinnerProgressAt,
} from './spinner.js';
export type { SpinnerArc } from './spinner.js';

// --- Shortcut labels (Adw.ShortcutLabel — accelerator string → keycaps) ---
export { parseAccelerator, parseShortcutLabel, shortcutKeycaps } from './shortcut-label.js';
export type { ShortcutKeycap, ShortcutLabelNode, ShortcutLabelOptions, ShortcutLabelParse } from './shortcut-label.js';

// --- Shortcut display (WebExtension manifest strings + GTK accelerator labels) ---
export { formatAcceleratorLabel, formatManifestShortcut } from './shortcut-format.js';
export type { ShortcutPlatform } from './shortcut-format.js';

// --- Length units (AdwLengthUnit — split views, wrap box, clamp) ---
export { ADW_LENGTH_UNITS, DEFAULT_DPI, adwLengthToPx, normalizeLengthUnit } from './length-unit.js';
export type { AdwLengthUnit } from './length-unit.js';

// --- Split views (Adw.NavigationSplitView / Adw.OverlaySplitView) ---
export {
    ADW_SWIPE_BORDER,
    DEFAULT_MAX_SIDEBAR_WIDTH,
    DEFAULT_MIN_SIDEBAR_WIDTH,
    DEFAULT_SIDEBAR_WIDTH_FRACTION,
    DEFAULT_SIDEBAR_WIDTH_UNIT,
    INSTANT_SPLIT_VIEW_ANIMATOR,
    NAVIGATION_SPLIT_VIEW_CRITICALS,
    NavigationSplitViewState,
    OverlaySplitViewState,
    isSidebarAtVisualStart,
    layoutNavigationSplitView,
    layoutOverlaySplitView,
    measureSplitViewHorizontal,
    resolveNaturalSidebarWidth,
    resolveNavigationAction,
    resolveNavigationSidebarWidth,
    resolveNavigationStack,
    resolveOverlaySidebarWidth,
    resolveSidebarBounds,
    resolveSwipeArea,
    resolveSwipeRelease,
    resolveSwipeSnapPoints,
    resolveSwipeStart,
    swipeCancelProgress,
    tagsConflict,
} from './split-view.js';
export type {
    AdwPackType,
    AdwTextDirection,
    NavigationActionInput,
    NavigationActionResult,
    NavigationPageRef,
    NavigationSplitViewChange,
    NavigationSplitViewHandlers,
    NavigationSplitViewLayout,
    NavigationSplitViewListener,
    NavigationSplitViewOptions,
    NavigationSplitViewProperty,
    NavigationStackPlan,
    OverlaySplitViewChange,
    OverlaySplitViewLayout,
    OverlaySplitViewListener,
    OverlaySplitViewOptions,
    OverlaySplitViewProperty,
    SidebarBounds,
    SidebarWidthInput,
    SidebarWidthSpec,
    SplitViewAnimation,
    SplitViewAnimationRequest,
    SplitViewAnimator,
    SplitViewMeasureInput,
    SplitViewPane,
    SplitViewPaneRect,
    SwipeReleasePlan,
} from './split-view.js';

// --- Split button (Adw.SplitButton) ---
export {
    DEFAULT_DROPDOWN_TOOLTIP,
    SPLIT_BUTTON_DISABLED_OPACITY,
    SplitButtonState,
    isSplitButtonDirection,
    menuButtonArrowIcon,
    menuButtonPopupDirection,
    resolveDropdownTooltip,
    splitButtonArrowIcon,
    splitButtonPopupDirection,
    splitButtonRootState,
    splitButtonStyleClasses,
} from './split-button.js';
export type {
    AdwArrowIcon,
    SplitButtonChange,
    SplitButtonContentMode,
    SplitButtonDirection,
    SplitButtonHalfState,
    SplitButtonListener,
    SplitButtonProperty,
    SplitButtonStyleClass,
} from './split-button.js';

// --- The real `Gio.MenuModel` (ADR 0128) ---
// Prefixed here, as clause 1 prefixes every class: the ports re-export them as
// `Gio.MenuModel` / `Gio.Menu` / `Gio.MenuItem`, which is the name an author writes.
// `GjsifyMenu` is NOT re-exported by the ports: it is the menu an element owns behind its
// authored `menuModel` attribute, not a type an author names (ADR 0128 § 5).
export {
    GioMenu,
    GioMenuAttributeIter,
    GioMenuItem,
    GioMenuLinkIter,
    GioMenuModel,
    GjsifyMenu,
    MENU_ATTRIBUTE_ACTION,
    MENU_ATTRIBUTE_ACTION_NAMESPACE,
    MENU_ATTRIBUTE_ICON,
    MENU_ATTRIBUTE_LABEL,
    MENU_ATTRIBUTE_TARGET,
    MENU_EXPORTER_MAX_SECTION_SIZE,
    MENU_LINK_SECTION,
    MENU_LINK_SUBMENU,
    buildMenu,
    menuTree,
    readMenuModelWrite,
    watchMenuModel,
} from './gio-menu.js';
export { activateMenuItem, menuActionsFor } from './menu-actions.js';
export { assertPopupMenuPlan, planPopupMenu } from './popup-menu-plan.js';
export type {
    PopupMenuEntryPlan,
    PopupMenuGroupPlan,
    PopupMenuItemPlan,
    PopupMenuLevelPlan,
    PopupMenuPlan,
    PopupMenuRefusal,
    PopupMenuSubmenuPlan,
} from './popup-menu-plan.js';
export { menuAssignments } from './menu-tree.js';
export type { MenuTreeNode } from './menu-tree.js';

// --- The portable menu model (GMenuModel as plain data — ADR 0042) ---
export {
    ADW_MENU_SURFACE_NATIVESCRIPT,
    ADW_MENU_SURFACE_WEB,
    assertMenuRenderable,
    flattenMenu,
    menuItemAt,
    menuLabelText,
    menuNodeAt,
    menuRefusals,
    normalizeMenuModel,
    parseDetailedAction,
    parseMenuModel,
    resolveMenuItemState,
} from './menu.js';
export type {
    AdwDetailedAction,
    AdwMenuAction,
    AdwMenuActions,
    AdwMenuDisplayHint,
    AdwMenuEntryInput,
    AdwMenuFlatRow,
    AdwMenuHiddenWhen,
    AdwMenuInput,
    AdwMenuItem,
    AdwMenuItemInput,
    AdwMenuItemRole,
    AdwMenuItemState,
    AdwMenuModel,
    AdwMenuNode,
    AdwMenuPath,
    AdwMenuRefusal,
    AdwMenuSection,
    AdwMenuSectionInput,
    AdwMenuSubmenu,
    AdwMenuSubmenuInput,
    AdwMenuSurface,
    AdwMenuTextDirection,
    AdwMenuTree,
} from './menu.js';

// --- View switcher + bar (Adw.ViewSwitcher / Adw.InlineViewSwitcher) ---
export {
    DEFAULT_INDICATOR_DESCRIPTION_STRINGS,
    INLINE_VIEW_SWITCHER_DISPLAY_MODES,
    VIEW_SWITCHER_BADGE_LIMIT,
    VIEW_SWITCHER_DRAG_SWITCH_DELAY,
    VIEW_SWITCHER_FALLBACK_ICON,
    VIEW_SWITCHER_NO_SELECTION,
    VIEW_SWITCHER_POLICIES,
    ViewSwitcherBarState,
    ViewSwitcherDragSwitch,
    ViewSwitcherState,
    buildInlineToggles,
    buildViewSwitcherButtons,
    createViewSwitcherPage,
    inlineToggleTooltip,
    isInlineViewSwitcherDisplayMode,
    isViewSwitcherButtonVisible,
    isViewSwitcherPolicy,
    pageIndexForToggle,
    shouldRevealViewSwitcherBar,
    stripMnemonic,
    toggleIndexForPage,
    viewSwitcherBadgeLabel,
    viewSwitcherButtonOrientation,
    viewSwitcherIconName,
    viewSwitcherIndicatorDescription,
    viewSwitcherLabel,
    viewSwitcherPageFromStackPage,
    viewSwitcherPagesFromStack,
    viewSwitcherSidebarSections,
} from './view-switcher.js';
export type {
    AdwInlineViewSwitcherDisplayMode,
    AdwViewSwitcherPage,
    AdwViewSwitcherPageInit,
    AdwViewSwitcherPolicy,
    IndicatorDescriptionStrings,
    InlineToggleModel,
    ViewSwitcherBarChange,
    ViewSwitcherBarListener,
    ViewSwitcherButtonModel,
    ViewSwitcherDragSwitchOptions,
    ViewSwitcherScheduler,
    ViewSwitcherSidebarSection,
    ViewSwitcherStateChange,
    ViewSwitcherStateListener,
    ViewSwitcherStateOptions,
    ViewSwitcherTimerHandle,
} from './view-switcher.js';

// --- Tab view (Adw.TabView) ---
export {
    DEFAULT_TAB_AUTOHIDE,
    TabViewState,
    isDescendantOfPage,
    successorAfterClose,
    tabCloseVisible,
    tabIconState,
    tabSearchMatches,
    tabTooltip,
    tabTooltipIsMarkup,
    tabViewItemsChanged,
    tabsRevealed,
} from './tab-view.js';
export type {
    AdwTabPageSpec,
    AdwTabPageState,
    TabIconState,
    TabViewHandlers,
    TabViewPagesChange,
    TabViewPagesChangeKind,
    TabViewPagesListener,
    TabViewSelectionChange,
    TabViewSelectionListener,
} from './tab-view.js';

// --- Grid arrow-key arithmetic (GtkGridView) ---
export { gridColumns, gridNavigate } from './grid-navigation.js';

// --- Swipe gestures (Adw.SwipeTracker) ---
export {
    ADW_SWIPE_DECELERATION_TOUCH,
    ADW_SWIPE_DECELERATION_TOUCHPAD,
    ADW_SWIPE_DRAG_THRESHOLD,
    ADW_SWIPE_EPSILON,
    ADW_SWIPE_HISTORY_THRESHOLD_MS,
    ADW_SWIPE_PARABOLA_MULTIPLIER,
    ADW_SWIPE_TOUCHPAD_BASE_DISTANCE_H,
    ADW_SWIPE_TOUCHPAD_BASE_DISTANCE_V,
    ADW_SWIPE_VELOCITY_CURVE_THRESHOLD,
    ADW_SWIPE_VELOCITY_THRESHOLD_TOUCH,
    ADW_SWIPE_VELOCITY_THRESHOLD_TOUCHPAD,
    SwipeTracker,
    swipeBounds,
    swipeClosestPointIndex,
    swipeEndProgress,
    swipeNextPointIndex,
    swipePreviousPointIndex,
    swipeProjectedPointIndex,
    swipeSlope,
    swipeVelocityThreshold,
} from './swipe.js';
export type { AdwSwipeEnd, AdwSwipeEndInput, AdwSwipeRange, AdwSwipeSource } from './swipe.js';

// --- Carousel position + paging (Adw.Carousel) ---
export {
    CAROUSEL_SCROLL_TIMEOUT_MS,
    CAROUSEL_SETTLE_EPSILON,
    CarouselState,
    carouselClampPosition,
    carouselClosestSnapPoint,
    carouselNavigateTarget,
    carouselPageAllocation,
    carouselPageAtPosition,
    carouselRange,
    carouselReorderShift,
    carouselSizesFromSnapPoints,
    carouselSnapPoints,
    carouselWheelStep,
} from './carousel.js';
export type {
    CarouselChangeReason,
    CarouselDirection,
    CarouselOrientation,
    CarouselPageAllocation,
    CarouselPageChangedListener,
    CarouselPageMeasurement,
    CarouselRange,
    CarouselReorderShiftInput,
    CarouselScrollOptions,
    CarouselScrollRequest,
    CarouselScrollSource,
    CarouselStateChange,
    CarouselStateListener,
    CarouselStateOptions,
    CarouselWheelInput,
} from './carousel.js';

// --- Preferences group header + dialog search (Adw.PreferencesDialog) ---
export {
    UNTITLED_PAGE_LABEL,
    collectSearchRows,
    countVisiblePages,
    createSearchRowSubtitle,
    defaultCaseFolder,
    derivePreferencesGroupHeader,
    makeComparable,
    rowMatchesQuery,
    searchPreferences,
} from './preferences.js';

// --- Pango markup: the parse, and the text reduction over it ---
export {
    PANGO_MARKUP_TAGS,
    escapeMarkup,
    parseLabelMarkup,
    parsePangoMarkup,
    stripLabelMarkup,
    stripMarkup,
} from './pango-markup.js';
export type { LabelMarkupNode, PangoMarkupNode, PangoMarkupTag } from './pango-markup.js';

export type {
    CaseFolder,
    MakeComparableOptions,
    PreferencesGroupHeaderInput,
    PreferencesGroupHeaderState,
    PreferencesSearchEntry,
    PreferencesSearchGroup,
    PreferencesSearchPage,
    PreferencesSearchResult,
    PreferencesSearchRow,
    SearchPreferencesOptions,
    SearchRowSubtitleInput,
} from './preferences.js';

// --- Clamp / spinner / toolbar-view arithmetic ---
export {
    ADW_CLAMP_DEFAULTS,
    ADW_CLAMP_SIZE_CLASSES,
    ADW_SPINNER_MAX_SIZE,
    ADW_SPINNER_MIN_SIZE,
    ADW_TOOLBAR_BAR_CLASSES,
    ADW_TOOLBAR_VIEW_CLASSES,
    ADW_TOOLBAR_VIEW_DEFAULTS,
    clampAllocate,
    clampChildSize,
    clampSizeFromChild,
    clampThresholds,
    normalizeClampSize,
    parseToolbarStyle,
    resolveSpinnerSize,
    spinnerGeometry,
    toolbarBarStyleClasses,
    toolbarViewAllocate,
    toolbarViewClasses,
    toolbarViewContentForSize,
    toolbarViewMeasure,
} from './chrome.js';
export type {
    AdwClampSizeClass,
    AdwMeasurement,
    AdwToolbarStyle,
    ClampAllocation,
    ClampParams,
    ClampThresholds,
    SpinnerGeometry,
    ToolbarViewAllocateInput,
    ToolbarViewAllocation,
    ToolbarViewClassInput,
    ToolbarViewClasses,
    ToolbarViewContentForSize,
    ToolbarViewContentForSizeInput,
    ToolbarViewMeasureInput,
} from './chrome.js';

// --- Breakpoint bin (pick one, and what the change writes) ---
export { BreakpointBinState } from './breakpoint-bin.js';
export { createBreakpointDriver } from './breakpoint-driver.js';
export type {
    BreakpointDriver,
    BreakpointDriverDefinition,
    BreakpointDriverIo,
    BreakpointDriverSetter,
} from './breakpoint-driver.js';
export type {
    BreakpointDefinition,
    BreakpointSetter,
    BreakpointTransition,
    BreakpointWrite,
} from './breakpoint-bin.js';

// --- Header bar (packing order, the title-widget either/or, title resolution) ---
export {
    headerBarBackTarget,
    headerBarShowsTitleButtons,
    HeaderBarState,
    resolveHeaderBarTitle,
} from './header-bar.js';
export type {
    HeaderBarNavigation,
    HeaderBarRenderState,
    HeaderBarSplitView,
    HeaderBarTitleSources,
} from './header-bar.js';

// --- Scroll edge indicators (GtkScrolledWindow undershoot + overshoot) ---
export {
    ADW_MAX_OVERSHOOT_DISTANCE,
    ADW_OVERSHOOT_SETTLE_MS,
    ADW_UNDERSHOOT_CLASSES,
    ADW_UNDERSHOOT_SIZE,
    accumulateOvershoot,
    isScrolledFromEnd,
    isScrolledFromStart,
    overshootDistance,
    scrollMaxValue,
    scrollUndershootClasses,
} from './scrolling.js';
export type { ScrollAdjustment, ScrollAdjustments } from './scrolling.js';

// --- Popover dismissal + keyboard navigation (GtkPopover surface, shared by
// --- the menu button, drop-down and split button) ---
export {
    POPOVER_ITEM_RADIUS,
    POPOVER_MENU_PADDING,
    POPOVER_PADDING,
    POPOVER_RADIUS,
    PopoverState,
    resolvePopoverKey,
} from './popover.js';
export type {
    PopoverKeyAction,
    PopoverKeyContext,
    PopoverKeyResolution,
    PopoverStateChange,
    PopoverStateListener,
} from './popover.js';

// --- Wrap box (Adw.WrapBox line decision, properties, child order) ---
export {
    ADW_WRAP_BOX_DEFAULT_ALIGN,
    ADW_WRAP_BOX_DEFAULT_JUSTIFY,
    ADW_WRAP_BOX_DEFAULT_JUSTIFY_LAST_LINE,
    ADW_WRAP_BOX_DEFAULT_LENGTH_UNIT,
    ADW_WRAP_BOX_DEFAULT_PACK_DIRECTION,
    ADW_WRAP_BOX_DEFAULT_SPACING,
    ADW_WRAP_BOX_DEFAULT_WRAP_POLICY,
    ADW_WRAP_BOX_JUSTIFY_MODES,
    ADW_WRAP_BOX_NATURAL_LINE_LENGTH_UNSET,
    ADW_WRAP_BOX_PACK_DIRECTIONS,
    ADW_WRAP_POLICIES,
    normalizeNaturalLineLength,
    normalizeWrapBoxAlign,
    normalizeWrapBoxJustify,
    normalizeWrapBoxLengthUnit,
    normalizeWrapBoxPackDirection,
    normalizeWrapBoxSpacing,
    normalizeWrapPolicy,
    resolveWrapBoxChildOrder,
    resolveWrapBoxLine,
    wrapBoxChildFlex,
    wrapBoxFlexStyle,
    wrapBoxLengthToPx,
    wrapBoxLines,
    wrapPolicyFlexShrink,
} from './wrap-box.js';
export type {
    AdwWrapBoxJustify,
    AdwWrapBoxOrientation,
    AdwWrapBoxPackDirection,
    AdwWrapPolicy,
    WrapBoxChildFlex,
    WrapBoxChildOrderOp,
    WrapBoxChildSize,
    WrapBoxFlexInput,
    WrapBoxFlexStyle,
    WrapBoxLineLayout,
} from './wrap-box.js';

// --- Source-code presentation (GtkSourceView's language + scheme, renderer-free) ---
export {
    ADW_SOURCE_6502_DIRECTIVES,
    ADW_SOURCE_6502_LINE_COMMENT,
    ADW_SOURCE_6502_OPCODES,
    ADW_SOURCE_6502_REGISTERS,
    ADW_SOURCE_6502_TOKEN_ROLES,
    ADW_SOURCE_HEX_STRIDE,
    ADW_SOURCE_PALETTE_DARK,
    ADW_SOURCE_PALETTE_LIGHT,
    ADW_SOURCE_SYNTAX_ROLES,
    classifyAsm6502Word,
    formatHexAddress,
    formatLineNumber,
    stripSourceWhitespace,
    tokenizeAsm6502,
} from './source.js';
export type { AdwSourcePalette, AdwSourceSyntaxRole, AdwSourceTokenClass, AdwSourceTokenStream } from './source.js';

// --- The GObject subset (ADR 0096): property store, signals, bindings, registerClass ---
export {
    GObjectObject,
    ListModel,
    META_SYMBOLS,
    ParamFlags,
    ParamSpec,
    Value,
    TYPE_BOOLEAN,
    TYPE_DOUBLE,
    TYPE_INT,
    TYPE_OBJECT,
    gtypeOf,
    TYPE_STRING,
    TYPE_UINT,
    UnsupportedGObjectError,
    BindingFlags,
    bindingFlagsOf,
    bindProperties,
    connectInstance,
    constructRegistered,
    createClosure,
    createGObject,
    disconnectInstance,
    emitInstance,
    gobjectEngineName,
    notifyInstance,
    PURE_JS_ENGINE,
    refuseForeignInterfaces,
    registeredClassOf,
    registerBaseClass,
    STOP_EMISSION,
    usePureJsGObjectEngine,
    type StoppableEmitter,
    UNLOCKED_VFUNCS,
    GIR_TYPE,
} from './gobject.js';
export {
    ApplicationFlags,
    ApplicationInhibitFlags,
    GioApplicationBase,
    GtkApplicationBase,
    withGtkApplication,
    defineWindowApplicationMembers,
    dispatchAccelerator,
    isValidApplicationId,
} from './application.js';
export { CloseRequestState, HandledAccumulator, WindowMemberState, stepDefaultSize } from './window-members.js';
export type {
    CloseOutcome,
    CloseRequestSteps,
    DefaultSizeProperty,
    DefaultSizeStep,
    WindowCommon,
    WindowMemberInit,
    WindowMemberProperty,
} from './window-members.js';
export { AcceleratorMap, ModifierMask, acceleratorName, parseAcceleratorKeyval } from './accelerators.js';
export type { Accelerator } from './accelerators.js';
export type { ApplicationHost, GtkApplicationMembers, GtkApplicationConstructor } from './application.js';
export {
    ActionRegistry,
    SimpleAction,
    actionRegistryOf,
    activateWidgetAction,
    applicationOfWindow,
    findActionGroup,
    insertActionGroup,
    installActionMap,
    linkWindow,
    SimpleActionGroup,
} from './gio-actions.js';
export type { ActionActivateHandler, ActionGroupLike, ActionLike, SimpleActionProps } from './gio-actions.js';
export type {
    Binding,
    BindingFlag,
    BlueprintTemplate,
    BuiltTemplate,
    ClassLike,
    ClassMeta,
    GInterface,
    GObjectConstructor,
    GObjectDoor,
    GObjectInstance,
    GObjectNamespace,
    GType,
    ParamKind,
    RegisterClass,
    RegisteredClass,
    SignalHandler,
    SignalMeta,
    TemplateScope,
} from './gobject.js';
export { registerDefaultTranslate, registeredDefaultTranslate } from './default-translate.js';
export type { DefaultTranslate } from './default-translate.js';
export { parsePluralRule, readMoCatalogue } from './mo-catalogue.js';
export type { MoCatalogue, PluralRule } from './mo-catalogue.js';
export { translatedMenu, translatedTree } from './translate-tree.js';
export { engineForTarget, registerGObjectEngine, registeredEngine, resetRegisteredEngine } from './engine.js';
export type {
    EngineTarget,
    ForeignClassMeta,
    ForeignObjectProperty,
    ForeignProperty,
    ForeignPropertyKind,
    ForeignScalarKind,
    ForeignScalarProperty,
    ForeignSignal,
    GObjectEngine,
} from './engine.js';
export { MAXUINT32, buildFilenamev, getCurrentDir, getSystemDataDirs } from './glib-paths.js';
export { uriEscapeString } from './glib-uri.js';
export { computeLanguageNames, languageNamesFromTags, localeFromLanguageTag } from './glib-language.js';
export { unicharIsalpha } from './glib-unichar.js';
export { GLIB_UNICHAR_UNICODE_VERSION } from './glib-unichar.generated.js';
export { AppLaunchContext as GioAppLaunchContext, createAppInfo, uriPeekScheme } from './gio-app-info.js';
export type { GioAppInfo } from './gio-app-info.js';
export { AccentColor, ColorScheme, StyleManagerBase } from './style-manager.js';
export { RGBA } from './rgba.js';
export type { StyleSource } from './style-manager.js';
export {
    AccessibleProperty,
    AccessibleRole,
    Align,
    ArrowType,
    ContentFit,
    DirectionType,
    GTK_ACCESSIBLE_PROPERTIES,
    GTK_ACCESSIBLE_ROLES,
    GTK_ALIGN,
    GTK_ALIGN_ALIASES,
    GTK_ALIGN_NICKS,
    GTK_CONTENT_FITS,
    GTK_DIRECTION_TYPES,
    GTK_INPUT_PURPOSES,
    GTK_ORIENTATIONS,
    GTK_POLICY_TYPES,
    GTK_PROPAGATION_PHASES,
    GTK_SELECTION_MODES,
    GTK_SIZE_GROUP_MODES,
    GTK_STACK_TRANSITIONS,
    GTK_WRAP_MODES,
    InputPurpose,
    Justification,
    LABEL_NATURAL_WRAP_MODES,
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
export { ADW_RESPONSE_APPEARANCES, ResponseAppearance, ADW_JUSTIFY_MODES, JustifyMode } from './adw-enums.js';
export { SizeGroup } from './size-group.js';
export type { SizeGroupHost, SizeGroupModeNick } from './size-group.js';
export { GtkTextBuffer, TextIter } from './text-buffer.js';
export type { TextSurface } from './text-buffer.js';
export { shortcutObject, takeBuiltObject } from './built-objects.js';
export { SpinnerPaintable } from './spinner-paintable.js';
export { GioNotification, NotificationPriority } from './gio-notification.js';
export type { NotificationAction, NotificationContent, NotificationHost } from './gio-notification.js';
export { defineVerb, deriveMethodVerbs, derivePropertyVerbs } from './property-verbs.js';
