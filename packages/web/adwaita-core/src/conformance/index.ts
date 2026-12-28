// @gjsify/adwaita-core/conformance — the cross-renderer spec, as data.
//
// `@gjsify/adwaita-core` holds the behavior; this subpath holds the EXPECTATIONS
// it is judged against, derived row by row from the libadwaita C source. Both
// renderers — `@gjsify/adwaita-web` (Custom Elements) and
// `@gjsify/adwaita-nativescript` (native NS views) — import these tables into
// their own spec suites and drive their real widgets with them, so a renderer
// that re-implements a derivation instead of delegating fails a unit test naming
// the exact input that drifted.
//
// The avatar family is why this exists: the two ports carried near-identical copies of the
// initials + colour derivation, one had drifted to two-letter initials for single-word
// names, and BOTH hashed UTF-16 code units where GLib hashes UTF-8 bytes — so every
// accented name got the wrong colour in both, and nothing was in a position to notice.
//
// EVERY VECTOR CARRIES A `rule`: the C function, selector or edge case that row pins down,
// and why it is a row at all. It is also the test title, so it is what a failure names.
//
// WRITING A VECTOR: CITE THE SELECTOR THAT WINS THE CASCADE. A vector derived from the same
// reading of the source as the implementation cannot catch a MISREADING — it pins the
// misreading down and ships it under the word "conformance". So a `rule` citing CSS must
// name the most SPECIFIC selector that applies to the widget under test, and say when a
// less specific one is beaten. The incident: `SPLIT_BUTTON_DIRECTION_VECTORS` pinned
// `direction="none"` to `open-menu-symbolic`, citing the PLAIN `menubutton arrow` block of
// `_buttons.scss`; further down, inside `splitbutton { … }`,
// `> menubutton > button > arrow.none` re-declares the glyph as `pan-down-symbolic` — four
// element selectors plus a class against two plus a class, so the split button never drew
// the hamburger in GTK. Both renderers drew it anyway and the vector asserted they were
// right. Grep the whole stylesheet for the node you are citing, not just the block you
// found it in first.
//
// Vectors are opt-in via this subpath rather than the package root so shipping
// applications never bundle the test corpus.
//
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

// --- About dialog (Adw.AboutDialog) vectors ---
export {
    ABOUT_DIALOG_CREDITS_LEGAL_VECTORS,
    ABOUT_DIALOG_DETAILS_VECTORS,
    ABOUT_DIALOG_HEADER_VECTORS,
    ABOUT_DIALOG_LABEL_VECTORS,
    ABOUT_DIALOG_SUPPORT_VECTORS,
    ACKNOWLEDGEMENT_SECTIONS_VECTORS,
    CREDITS_SECTIONS_VECTORS,
    CREDIT_PERSON_VECTORS,
    LEGAL_SECTIONS_VECTORS,
    LEGAL_SECTION_VECTORS,
    LICENSE_INFO_VECTORS,
    LICENSE_SETTER_VECTORS,
    LICENSE_SPDX_VECTORS,
    LICENSE_TEXT_VECTORS,
    TRANSLATOR_CREDITS_VECTORS,
} from './about-dialog.js';
export type {
    AboutDialogCreditsLegalVector,
    AboutDialogDetailsVector,
    AboutDialogHeaderVector,
    AboutDialogLabelVector,
    AboutDialogSupportVector,
    AcknowledgementSectionsVector,
    CreditPersonVector,
    CreditsSectionsVector,
    LegalSectionVector,
    LegalSectionsVector,
    LicenseInfoVector,
    LicenseSetterStep,
    LicenseSetterVector,
    LicenseSpdxVector,
    LicenseTextVector,
    TranslatorCreditsVector,
} from './about-dialog.js';

export {
    AVATAR_COLOR_VECTORS,
    AVATAR_FONT_SIZE_VECTORS,
    AVATAR_ICON_SIZE_VECTORS,
    AVATAR_INITIALS_VECTORS,
    AVATAR_MODE_VECTORS,
} from './avatar.js';
export type {
    AvatarColorVector,
    AvatarFontSizeVector,
    AvatarIconSizeVector,
    AvatarInitialsVector,
    AvatarModeVector,
} from './avatar.js';

// --- Action-row family (Adw.ActionRow/SwitchRow/ButtonRow/WindowTitle) vectors ---
export {
    ACTION_ROW_ACTIVATION_VECTORS,
    ACTION_ROW_SUBTITLE_VECTORS,
    BUTTON_ROW_ACTIVATABLE_VECTORS,
    BUTTON_ROW_ICON_VECTORS,
    LABEL_VISIBILITY_VECTORS,
    SWITCH_ROW_NOTIFY_VECTORS,
    WINDOW_TITLE_VECTORS,
} from './action-row.js';
export type {
    ActionRowActivationVector,
    ActionRowSubtitleStep,
    ActionRowSubtitleVector,
    ActionRowStep,
    ButtonRowActivatableVector,
    ButtonRowIconVector,
    LabelVisibilityVector,
    SwitchRowNotifyVector,
    SwitchRowStep,
    WindowTitleStep,
    WindowTitleVector,
} from './action-row.js';

// --- Banner defaults + derivations (Adw.Banner) vectors ---
export {
    BANNER_BUTTON_STYLE_PARSE_VECTORS,
    BANNER_BUTTON_STYLE_VECTORS,
    BANNER_BUTTON_TEXT_VECTORS,
    BANNER_BUTTON_VISIBLE_VECTORS,
    BANNER_DEFAULT_VECTORS,
} from './banner.js';
export type {
    BannerButtonStyleParseVector,
    BannerButtonStyleVector,
    BannerButtonTextVector,
    BannerButtonVisibleVector,
    BannerDefaultVector,
} from './banner.js';

// --- Button content slots + parent-button style class (Adw.ButtonContent) vectors ---
export {
    BUTTON_CONTENT_DEFAULT_VECTORS,
    BUTTON_CONTENT_ELLIPSIZE_VECTORS,
    BUTTON_CONTENT_ICON_VECTORS,
    BUTTON_CONTENT_LABEL_VECTORS,
    BUTTON_CONTENT_STYLE_TARGET_VECTORS,
    BUTTON_CONTENT_TEXT_VECTORS,
} from './button-content.js';
export type {
    ButtonContentDefaultVector,
    ButtonContentEllipsizeVector,
    ButtonContentIconVector,
    ButtonContentLabelVector,
    ButtonContentStyleTargetVector,
    ButtonContentTextVector,
} from './button-content.js';

// --- Button style-class vectors (Gtk.Button + Adwaita style classes) ---
export { BUTTON_STYLE_CLASS_VECTORS } from './button.js';
export type { ButtonStyleClassVector } from './button.js';

// --- Radio-group exclusivity (Adwaita check/radio) vectors ---
export { RADIO_GROUP_VECTORS } from './checks.js';
export { ROW_ACCESSOR_VECTORS, driveRowAccessorVectors } from './row-accessors.js';
export type {
    ComboRowLike,
    RowAccessorSubject,
    RowAccessorVector,
    StringListLike,
    SwitchRowLike,
} from './row-accessors.js';
export type { RadioGroupStep, RadioGroupVector } from './checks.js';
export { CHECK_GROUP_VECTORS, driveCheckGroupVectors } from './check-group.js';
export type { CheckButtonLike, CheckGroupSubject, CheckGroupVector } from './check-group.js';

// --- Row state machines (Adw.ComboRow / Gtk.DropDown selection) vectors ---
export {
    COMBO_CHOOSER_VECTORS,
    COMBO_ITEMS_CHANGED_VECTORS,
    COMBO_SELECTION_VECTORS,
    TOGGLE_ACTIVE_NAME_VECTORS,
} from './rows.js';
export type {
    ComboChooserVector,
    ComboItemsChangedVector,
    ComboSelectionStep,
    ComboSelectionVector,
    ComboSpliceStep,
    ToggleActiveNameVector,
} from './rows.js';

// --- Expander row (Adw.ExpanderRow expanded / enable-expansion coupling) vectors ---
export { EXPANDER_ROW_CONSTRUCT_VECTORS, EXPANDER_ROW_INITIAL, EXPANDER_ROW_VECTORS } from './expander-row.js';
export type {
    ExpanderRowConstructVector,
    ExpanderRowProperty,
    ExpanderRowStep,
    ExpanderRowVector,
} from './expander-row.js';

// --- View stack selection (Adw.ViewStack) vectors ---
export { VIEW_STACK_ICON_NAME_VECTORS, VIEW_STACK_PAGE_VECTORS, VIEW_STACK_VECTORS } from './view-stack.js';
export type {
    ViewStackIconNameVector,
    ViewStackPageDescriptorVector,
    ViewStackVector,
    ViewStackVectorChange,
    ViewStackVectorOp,
    ViewStackVectorPage,
} from './view-stack.js';

// --- Navigation stack (Adw.NavigationView) vectors ---
export {
    NAVIGATION_VIEW_VECTORS,
    collectNavigationState,
    navigationEventLog,
    runNavigationSteps,
} from './navigation-view.js';
export type {
    ExpectedNavigationChange,
    ExpectedPageState,
    NavigationEventRecord,
    NavigationExpectation,
    NavigationPageId,
    NavigationStateCheck,
    NavigationStep,
    NavigationStepOutcome,
    NavigationVector,
    NavigationVectorAdapter,
} from './navigation-view.js';

// --- Sidebar selection + sections (Adw.Sidebar) vectors ---
export {
    SIDEBAR_ACTIVATION_VECTORS,
    SIDEBAR_CLAMP_VECTORS,
    SIDEBAR_FILTER_VECTORS,
    SIDEBAR_ITEMS_CHANGED_VECTORS,
    SIDEBAR_ITEM_FLAG_VECTORS,
    SIDEBAR_MODEL_VECTORS,
    SIDEBAR_MODE_VECTORS,
} from './sidebar.js';
export type {
    SidebarActivationVector,
    SidebarClampVector,
    SidebarFilterVector,
    SidebarItemFlagsVector,
    SidebarItemsChangedVector,
    SidebarModeVector,
    SidebarModelVector,
} from './sidebar.js';

// --- Entry rows (Adw.EntryRow / Adw.PasswordEntryRow) vectors ---
export {
    ENTRY_MAX_LENGTH_VECTORS,
    ENTRY_ROW_ACTIVATION_VECTORS,
    ENTRY_ROW_GUARD_VECTORS,
    ENTRY_ROW_STATE_VECTORS,
    ENTRY_TEXT_LENGTH_VECTORS,
    PASSWORD_ENTRY_ROW_VECTORS,
    PASSWORD_REVEAL_GUARD_VECTORS,
} from './entry-row.js';
export type {
    EntryMaxLengthVector,
    EntryRowActivationVector,
    EntryRowGuardVector,
    EntryRowStateVector,
    EntryRowStep,
    EntryTextLengthVector,
    PasswordEntryRowStep,
    PasswordEntryRowVector,
    PasswordRevealGuardVector,
} from './entry-row.js';

// --- Split views (Adw.NavigationSplitView / Adw.OverlaySplitView) vectors ---
export {
    ADW_LENGTH_UNIT_VECTORS,
    GLIB_CLAMP_VECTORS,
    NATURAL_SIDEBAR_WIDTH_VECTORS,
    NAVIGATION_ACTION_VECTORS,
    NAVIGATION_SPLIT_VIEW_LAYOUT_VECTORS,
    NAVIGATION_STACK_VECTORS,
    OVERLAY_COLLAPSE_VECTORS,
    OVERLAY_SPLIT_VIEW_LAYOUT_VECTORS,
    OVERLAY_SWIPE_AREA_VECTORS,
    OVERLAY_SWIPE_CANCEL_VECTORS,
    OVERLAY_SWIPE_RELEASE_VECTORS,
    OVERLAY_SWIPE_SNAP_POINT_VECTORS,
    OVERLAY_SWIPE_START_VECTORS,
    SIDEBAR_BOUNDS_VECTORS,
    SIDEBAR_WIDTH_VECTORS,
    SPLIT_VIEW_MEASURE_VECTORS,
    TAGS_CONFLICT_VECTORS,
} from './split-view.js';
export type {
    AdwLengthUnitVector,
    GlibClampVector,
    NaturalSidebarWidthVector,
    NavigationActionVector,
    NavigationLayoutVector,
    NavigationStackVector,
    OverlayCollapseVector,
    OverlayLayoutVector,
    OverlaySplitViewSnapshot,
    SidebarBoundsVector,
    SidebarWidthVector,
    SplitViewMeasureVector,
    SwipeAreaVector,
    SwipeCancelVector,
    SwipeReleaseVector,
    SwipeSnapPointVector,
    SwipeStartVector,
    TagsConflictVector,
} from './split-view.js';

// --- Split button (Adw.SplitButton) vectors ---
export {
    MENU_BUTTON_DIRECTION_VECTORS,
    SPLIT_BUTTON_CONTENT_VECTORS,
    SPLIT_BUTTON_DIRECTION_VECTORS,
    SPLIT_BUTTON_DROPDOWN_VECTORS,
    SPLIT_BUTTON_MENU_ACTIVATION_VECTORS,
    SPLIT_BUTTON_ROOT_STATE_VECTORS,
    SPLIT_BUTTON_STYLE_CLASS_VECTORS,
    SPLIT_BUTTON_TOOLTIP_VECTORS,
} from './split-button.js';
export type {
    SplitButtonContentStep,
    SplitButtonContentVector,
    SplitButtonDirectionVector,
    SplitButtonDropdownVector,
    SplitButtonMenuActivationVector,
    SplitButtonRootStateVector,
    SplitButtonStyleClassVector,
    SplitButtonTooltipVector,
} from './split-button.js';

// --- The portable adjustment (Gtk.Adjustment's six numbers — ADR 0047) vectors ---
export { ADJUSTMENT_AUTHORED_VECTORS, ADJUSTMENT_PARSE_VECTORS, ADJUSTMENT_SNAP_VECTORS } from './adjustment.js';
export type { AdjustmentAuthoredVector, AdjustmentParseVector, AdjustmentSnapVector } from './adjustment.js';

// --- The portable list model (item vocabulary + items-changed — ADR 0046) vectors ---
export {
    LIST_ITEMS_CHANGED_VECTORS,
    LIST_MODEL_OWNERSHIP_VECTORS,
    LIST_NORMALIZE_VECTORS,
    LIST_PARSE_VECTORS,
    TAB_PAGES_ITEMS_CHANGED_VECTORS,
    applyListMutation,
    applyListReadback,
    listModelForInput,
    replayTabPagesAsSplices,
} from './list.js';
export type {
    ListItemsChangedVector,
    ListModelOwnershipVector,
    ListNormalizeVector,
    ListParseVector,
    ListReadbackOp,
    TabPagesItemsChangedVector,
} from './list.js';

// --- The view half of that model: selection, columns, sorting (ADR 0089) ---
export { COLUMN_VIEW_SORT_VECTORS, GRID_VIEW_COLUMN_VECTORS, LIST_VIEW_SELECT_VECTORS } from './list-view.js';
export type { ColumnViewSortVector, GridViewColumnVector, ListViewClick, ListViewSelectVector } from './list-view.js';

// --- Gtk.TreeExpander's node arithmetic and shortcut table (ADR 0089) ---
export { TREE_EXPANDER_LAYOUT_VECTORS, TREE_EXPANDER_SHORTCUT_VECTORS } from './tree-expander.js';
export type { TreeExpanderLayoutVector, TreeExpanderShortcutVector } from './tree-expander.js';

// --- Gtk.ListBox / Gtk.FlowBox selection, the child-holding path (ADR 0089) ---
export { BOX_ALL_VECTORS, BOX_ROW_VECTORS, BOX_SELECT_VECTORS } from './box-selection.js';
export type { BoxAllVector, BoxRowVector, BoxSelectVector } from './box-selection.js';

// --- Gtk.Calendar's grid, ISO weeks, clamped navigation and marks (ADR 0089) ---
export {
    CALENDAR_DAYS_VECTORS,
    CALENDAR_MARK_VECTORS,
    CALENDAR_NAVIGATION_VECTORS,
    CALENDAR_SELECT_VECTORS,
    CALENDAR_STEP_VECTORS,
    CALENDAR_WEEK_VECTORS,
} from './calendar.js';
export type {
    CalendarDaysVector,
    CalendarMarkVector,
    CalendarNavigationVector,
    CalendarSelectVector,
    CalendarStepVector,
    CalendarWeekVector,
} from './calendar.js';

// --- The portable menu model (ADR 0042) + the real `Gio.MenuModel` (ADR 0128) vectors ---
export {
    MENU_ATTRIBUTE_VARIANT_VECTORS,
    MENU_CONSTANT_VECTORS,
    MENU_DETAILED_ACTION_VECTORS,
    MENU_FLATTEN_VECTORS,
    MENU_ITEM_STATE_VECTORS,
    MENU_LABEL_TEXT_VECTORS,
    MENU_LINK_VECTORS,
    MENU_MODEL_DIVERGENCE_VECTORS,
    MENU_MODEL_DOOR_VECTORS,
    MENU_MODEL_NOTIFY_VECTORS,
    MENU_MODEL_TYPE_VECTORS,
    MENU_MUTATOR_EMISSION_VECTORS,
    MENU_NORMALIZE_VECTORS,
    MENU_PARSE_VECTORS,
    MENU_REFUSAL_VECTORS,
} from './menu.js';
export type {
    MenuAttributeSet,
    MenuAttributeVariant,
    MenuAttributeVariantVector,
    MenuConstantVector,
    MenuDetailedActionVector,
    MenuDivergenceProbe,
    MenuFlatRowVector,
    MenuFlattenVector,
    MenuItemStateVector,
    MenuLabelTextVector,
    MenuLinkQuery,
    MenuLinkVector,
    MenuModelDivergenceVector,
    MenuModelDoorVector,
    MenuModelHolder,
    MenuModelNotifyVector,
    MenuModelTypeVector,
    MenuModelWrite,
    MenuMutatorCall,
    MenuMutatorEmissionVector,
    MenuNormalizeVector,
    MenuParseVector,
    MenuRefusalVector,
    MenuTypeQuery,
} from './menu.js';

// --- View switcher + bar (Adw.ViewSwitcher / Adw.InlineViewSwitcher) vectors ---
export {
    INLINE_TOGGLE_VECTORS,
    INLINE_TOOLTIP_VECTORS,
    VIEW_SWITCHER_BADGE_VECTORS,
    VIEW_SWITCHER_SIDEBAR_SECTION_VECTORS,
    VIEW_SWITCHER_BAR_REVEAL_VECTORS,
    VIEW_SWITCHER_BAR_VECTORS,
    VIEW_SWITCHER_BUTTON_VECTORS,
    VIEW_SWITCHER_BUTTON_VISIBILITY_VECTORS,
    VIEW_SWITCHER_DRAG_VECTORS,
    VIEW_SWITCHER_ICON_VECTORS,
    VIEW_SWITCHER_MNEMONIC_VECTORS,
    VIEW_SWITCHER_REBUILD_VECTORS,
    VIEW_SWITCHER_SELECTION_VECTORS,
    createViewSwitcherClock,
} from './view-switcher.js';
export type {
    ExpectedInlineToggle,
    ExpectedViewSwitcherButton,
    InlineToggleVector,
    InlineTooltipVector,
    MnemonicVector,
    ViewSwitcherBadgeVector,
    ViewSwitcherSidebarSectionVector,
    ViewSwitcherBarRevealVector,
    ViewSwitcherBarSnapshot,
    ViewSwitcherBarStep,
    ViewSwitcherBarVector,
    ViewSwitcherButtonVector,
    ViewSwitcherButtonVisibilityVector,
    ViewSwitcherClock,
    ViewSwitcherDragStep,
    ViewSwitcherDragVector,
    ViewSwitcherIconVector,
    ViewSwitcherRebuildVector,
    ViewSwitcherSelectionVector,
    ViewSwitcherVectorChange,
    ViewSwitcherVectorOp,
    ViewSwitcherVectorPage,
} from './view-switcher.js';

// --- Tab view (Adw.TabView) vectors ---
export {
    TABS_REVEALED_VECTORS,
    TAB_CLOSE_VISIBLE_VECTORS,
    TAB_DESCENDANT_VECTORS,
    TAB_ICON_STATE_VECTORS,
    TAB_PAGE_DESCRIPTOR_VECTORS,
    TAB_SEARCH_VECTORS,
    TAB_SUCCESSOR_VECTORS,
    TAB_TOOLTIP_VECTORS,
    TAB_VIEW_VECTORS,
    applyTabViewOp,
    seedTabViewPages,
    tabViewClosing,
    tabViewOrder,
} from './tab-view.js';
export type {
    TabCloseVisibleVector,
    TabDescendantVector,
    TabIconStateVector,
    TabPageDescriptorVector,
    TabSearchVector,
    TabSuccessorVector,
    TabTooltipVector,
    TabViewVector,
    TabViewVectorHandler,
    TabViewVectorOp,
    TabViewVectorPage,
    TabViewVectorPagesChange,
    TabViewVectorSelection,
    TabViewVectorTarget,
    TabsRevealedVector,
} from './tab-view.js';

// --- Grid arrow-key vectors (GtkGridView) ---
export { GRID_NAVIGATION_GEOMETRY, GRID_NAVIGATION_VECTORS } from './grid-navigation.js';
export type { GridNavigationVector } from './grid-navigation.js';

// --- Carousel position + paging (Adw.Carousel) vectors ---
export {
    CAROUSEL_CLAMP_VECTORS,
    CAROUSEL_NAVIGATE_VECTORS,
    CAROUSEL_PAGE_ALLOCATION_VECTORS,
    CAROUSEL_PAGE_AT_POSITION_VECTORS,
    CAROUSEL_PAGE_LIST_VECTORS,
    CAROUSEL_PROPERTY_DEFAULT_VECTORS,
    CAROUSEL_RANGE_VECTORS,
    CAROUSEL_REORDER_SHIFT_VECTORS,
    CAROUSEL_REVEAL_VECTORS,
    CAROUSEL_SIZES_FROM_SNAP_POINTS_VECTORS,
    CAROUSEL_SNAP_POINT_VECTORS,
    CAROUSEL_WHEEL_LOCKOUT_VECTORS,
    CAROUSEL_WHEEL_VECTORS,
} from './carousel.js';
export type {
    CarouselClampVector,
    CarouselNavigateVector,
    CarouselPageAllocationVector,
    CarouselPageAtPositionVector,
    CarouselPageListVector,
    CarouselPageOp,
    CarouselPropertyDefaultVector,
    CarouselRangeVector,
    CarouselReorderShiftVector,
    CarouselRevealOp,
    CarouselRevealVector,
    CarouselSizesFromSnapPointsVector,
    CarouselSnapPointVector,
    CarouselStateSnapshot,
    CarouselWheelLockoutStep,
    CarouselWheelLockoutVector,
    CarouselWheelVector,
} from './carousel.js';

// --- Data grid (AdwDataGrid) vectors — derived from OUR widget, not from C ---
export {
    DATA_GRID_CELL_TEXT_VECTORS,
    DATA_GRID_COLUMN_CLASS_VECTORS,
    DATA_GRID_COLUMN_NORMALIZE_VECTORS,
    DATA_GRID_INTERACTIVE_VECTORS,
    DATA_GRID_TRACK_VECTORS,
    DATA_GRID_VARIANT_VECTORS,
} from './data-grid.js';
export type {
    DataGridCellTextVector,
    DataGridColumnClassVector,
    DataGridColumnNormalizeVector,
    DataGridInteractiveVector,
    DataGridTrackVector,
    DataGridVariantVector,
} from './data-grid.js';

// --- Preferences group header + dialog search (Adw.PreferencesDialog) vectors ---
export {
    CASE_FOLD_VECTORS,
    MAKE_COMPARABLE_VECTORS,
    PREFERENCES_GROUP_HEADER_VECTORS,
    PREFERENCES_SEARCH_PAGES,
    PREFERENCES_SEARCH_VECTORS,
    ROW_MATCH_VECTORS,
    SEARCH_CORPUS_VECTORS,
    SEARCH_ROW_SUBTITLE_VECTORS,
    STRIP_MARKUP_VECTORS,
    STRIP_MNEMONIC_VECTORS,
} from './preferences.js';
export type {
    CaseFoldVector,
    MakeComparableVector,
    PreferencesGroupHeaderVector,
    PreferencesSearchExpectation,
    PreferencesSearchVector,
    RowMatchVector,
    SearchCorpusVector,
    SearchRowSubtitleVector,
    StripMarkupVector,
    StripMnemonicVector,
} from './preferences.js';

export {
    CLAMP_ALLOCATE_VECTORS,
    CLAMP_CHILD_SIZE_VECTORS,
    CLAMP_PROPERTY_VECTORS,
    CLAMP_SIZE_FROM_CHILD_VECTORS,
    CLAMP_THRESHOLD_VECTORS,
    SPINNER_GEOMETRY_VECTORS,
    SPINNER_SIZE_VECTORS,
    TOOLBAR_VIEW_ALLOCATE_VECTORS,
    TOOLBAR_VIEW_CLASS_VECTORS,
    TOOLBAR_VIEW_CONTENT_FOR_SIZE_VECTORS,
    TOOLBAR_VIEW_MEASURE_VECTORS,
} from './chrome.js';
export type {
    ClampAllocateVector,
    ClampChildSizeVector,
    ClampPropertyVector,
    ClampSizeFromChildVector,
    ClampThresholdsVector,
    SpinnerGeometryVector,
    SpinnerSizeVector,
    ToolbarViewAllocateVector,
    ToolbarViewClassVector,
    ToolbarViewContentForSizeVector,
    ToolbarViewMeasureVector,
} from './chrome.js';

// --- Bottom-sheet dismissal (Adw.BottomSheet) vectors ---
export {
    BOTTOM_SHEET_BOTTOM_BAR_VECTORS,
    BOTTOM_SHEET_CLOSE_VECTORS,
    BOTTOM_SHEET_OPEN_VECTORS,
    BOTTOM_SHEET_PRESENTATION_VECTORS,
    BOTTOM_SHEET_SWIPE_TRACKER_VECTORS,
    runBottomSheetBottomBarSteps,
    runBottomSheetSteps,
} from './dialog.js';
export type {
    BottomSheetBottomBarAdapter,
    BottomSheetBottomBarStep,
    BottomSheetBottomBarVector,
    BottomSheetCloseVector,
    BottomSheetOpenVector,
    BottomSheetPresentationAdapter,
    BottomSheetPresentationStep,
    BottomSheetPresentationVector,
    BottomSheetSwipeTrackerVector,
} from './dialog.js';

// --- Popover surface + keyboard navigation (GtkPopover) vectors ---
export { POPOVER_KEY_VECTORS, POPOVER_SURFACE_VECTORS } from './popover.js';
export type { PopoverKeyVector, PopoverSurfaceVariant, PopoverSurfaceVector } from './popover.js';

// --- AdwAccentColor palette + standalone-derivation vectors ---
export { ACCENT_COLOR_VECTORS, NEAREST_ACCENT_VECTORS } from './accent.js';
export type { AccentColorVector, NearestAccentVector } from './accent.js';

// --- Desktop-appearance handoff vectors (ADR 0078) ---
export { APPEARANCE_HANDOFF_VECTORS } from './appearance.js';
export type { AppearanceHandoffVector } from './appearance.js';

// --- Adw.ShortcutLabel accelerator grammar + keycap vectors ---
export { formatShortcutLabelNodes, SHORTCUT_LABEL_VECTORS } from './shortcut-label.js';
export type { ShortcutLabelVector } from './shortcut-label.js';

// --- Adw.Spinner animation vectors ---
export {
    SPINNER_ARC_ENVELOPE,
    SPINNER_ARC_PHASE_VECTORS,
    SPINNER_ARC_TOLERANCE,
    SPINNER_CONSTANT_VECTORS,
} from './spinner.js';
export type { SpinnerArcShapeVector, SpinnerConstantVector } from './spinner.js';

// --- Gtk.Box / Gtk.Label property + display-text vectors ---
export { BOX_ORIENTATION_VECTORS, BOX_SPACING_VECTORS } from './box.js';
export type { BoxOrientationVector, BoxSpacingVector } from './box.js';
export {
    LABEL_CHAR_COUNT_VECTORS,
    LABEL_DISPLAY_TEXT_VECTORS,
    LABEL_EFFECTIVE_LINES_VECTORS,
    LABEL_ELLIPSIZE_OVERFLOW_VECTORS,
    LABEL_ELLIPSIZE_VECTORS,
    LABEL_JUSTIFY_VECTORS,
    LABEL_WIDTH_CHARS_EXTENT_VECTORS,
    LABEL_WRAP_MODE_VECTORS,
    LABEL_XALIGN_VECTORS,
    LABEL_YALIGN_ALIGN_ITEMS_VECTORS,
    LABEL_YALIGN_VECTORS,
} from './label.js';
export type {
    LabelCharCountVector,
    LabelDisplayTextVector,
    LabelEffectiveLinesVector,
    LabelEllipsizeOverflowVector,
    LabelEllipsizeVector,
    LabelJustifyVector,
    LabelWidthCharsExtentVector,
    LabelWrapModeVector,
    LabelXalignVector,
    LabelYalignAlignItemsVector,
    LabelYalignVector,
} from './label.js';
export { LABEL_MARKUP_LINK_VECTORS, LABEL_MARKUP_RUN_VECTORS } from './label-markup.js';
export type {
    LabelMarkupLinkExpectation,
    LabelMarkupLinkVector,
    LabelMarkupRunExpectation,
    LabelMarkupRunVector,
} from './label-markup.js';

// --- Wrap box line layout, properties + child order (Adw.WrapBox) vectors ---
export {
    WRAP_BOX_CHILD_ORDER_VECTORS,
    WRAP_BOX_LENGTH_VECTORS,
    WRAP_BOX_LINE_VECTORS,
    WRAP_BOX_NATURAL_LENGTH_VECTORS,
    WRAP_BOX_NOTIFY_PROPERTIES,
    WRAP_BOX_POLICY_VECTORS,
    WRAP_BOX_SPACING_NOTIFY_VECTORS,
    WRAP_BOX_SPACING_VECTORS,
} from './wrap-box.js';
export type {
    WrapBoxChildOrderVector,
    WrapBoxLengthVector,
    WrapBoxLineVector,
    WrapBoxNaturalLengthVector,
    WrapBoxPolicyVector,
    WrapBoxSpacingNotifyVector,
    WrapBoxSpacingVector,
} from './wrap-box.js';

export { BREAKPOINT_PICK_VECTORS, BREAKPOINT_TRANSITION_VECTORS } from './breakpoint-bin.js';
export type { BreakpointPickVector, BreakpointTransitionVector } from './breakpoint-bin.js';

// --- Adw.HeaderBar packing order, title-widget either/or + title-resolution vectors ---
export {
    HEADER_BAR_PACK_VECTORS,
    HEADER_BAR_TITLE_SOURCE_VECTORS,
    HEADER_BAR_TITLE_WIDGET_VECTORS,
} from './header-bar.js';
export type { HeaderBarPackVector, HeaderBarTitleSourceVector, HeaderBarTitleWidgetVector } from './header-bar.js';

// --- The two tag-case rules (`@gjsify/adwaita-core/tags`) ---
export { ATTRIBUTE_OF_VECTORS, HOST_TAG_VECTORS, PROPERTY_OF_VECTORS } from './tags.js';
export type { AttributeOfVector, HostTagVector, PropertyOfVector } from './tags.js';

// --- What a `.blp`'s string lists and dialog responses build into (ADR 0072) ---
export { VALUE_LIST_VECTORS } from './value-lists.js';
export type { ValueListResponse, ValueListVector } from './value-lists.js';

// --- Which vectors an AUTHORED WIDGET TREE reaches (ADR 0051) — no table of its own ---
export {
    SHARED_TREE_BLOCKS_WITHOUT_EXPECTATIONS,
    SHARED_TREE_TABLES,
    authoredNodes,
    authoredTags,
    reachedTables,
    sharedTreeExpectations,
    sharedTreePlacements,
    subjectIndexOf,
    withoutPlacements,
} from './shared-trees.js';
export type {
    SharedTreeExpectation,
    SharedTreeNode,
    SharedTreeObservable,
    SharedTreePlacement,
} from './shared-trees.js';

// --- Which template constructs a renderer builds or refuses (ADR 0093) ---
export {
    CONSTRUCT_KINDS,
    BREAKPOINT_VECTOR_SIZES,
    EXTERN_VECTOR_CLASS,
    CONSTRUCT_VECTORS,
    UnsupportedConstructError,
    assertTreeConstructs,
    constructUsesOf,
    driveConstructVectors,
} from './constructs.js';
export type {
    ConstructCapabilities,
    ConstructCapability,
    ConstructHarness,
    ConstructKind,
    ConstructRenderer,
    ConstructUse,
    ConstructVector,
} from './constructs.js';

// --- The GObject subset: vectors, held on real GJS and on each port (ADR 0096) ---
export { GOBJECT_ROWS, GOBJECT_VECTORS, driveGObjectVectors } from './gobject.js';
export {
    APPLICATION_ROWS,
    APPLICATION_VECTORS,
    driveApplicationVectors,
    unprovenVfuncs,
    unlockedVfuncNames,
} from './application.js';
export type {
    ApplicationLike,
    ApplicationRow,
    ApplicationScene,
    ApplicationSubject,
    ApplicationVector,
    SimpleActionLike,
} from './application.js';
export { GLIB_DESKTOP_VECTORS, driveGLibDesktopVectors } from './glib-desktop.js';
export type { GLibDesktopLike, GLibDesktopSubject, PangoLike } from './glib-desktop.js';
export { GLIB_TIMER_ROWS, GLIB_TIMER_VECTORS, driveGLibTimerVectors } from './glib-timers.js';
export type { GLibTimerRow, GLibTimersLike, GLibTimersSubject, GLibTimerVector } from './glib-timers.js';
export { NOTIFICATION_VECTORS, driveNotificationVectors } from './gio-notification.js';
export type { NotificationSubject, NotificationVector } from './gio-notification.js';
export {
    SPINNER_PAINTABLE_ROWS,
    SPINNER_PAINTABLE_VECTORS,
    driveSpinnerPaintableVectors,
} from './spinner-paintable.js';
export type { PaintableHostLike, SpinnerPaintableSubject, SpinnerPaintableVector } from './spinner-paintable.js';
export { SHORTCUT_ROWS, SHORTCUT_VECTORS, driveShortcutVectors } from './gtk-shortcuts.js';
export type { ShortcutSubject, ShortcutVector, ShortcutsGtkLike } from './gtk-shortcuts.js';
export { GTK_PLATFORM_ROWS, GTK_PLATFORM_VECTORS, driveGtkPlatformVectors } from './gtk-platform.js';
export type { GtkPlatformLike, GtkPlatformRow, GtkPlatformSubject, GtkPlatformVector } from './gtk-platform.js';
export { GTK_CSS_PIXEL_TOLERANCE, GTK_CSS_ROWS, GTK_CSS_VECTORS, driveGtkCssVectors } from './gtk-css.js';
export type {
    GtkCssNode,
    GtkCssReading,
    GtkCssReadingKey,
    GtkCssResult,
    GtkCssRow,
    GtkCssScene,
    GtkCssSheet,
    GtkCssSubject,
    GtkCssVector,
    GtkCssWidget,
} from './gtk-css.js';
export type { GObjectRow, GObjectSubject, GObjectTemplateSource, GObjectVector } from './gobject.js';

export { POPUP_MENU_PLAN_VECTORS, popupMenuOutline } from './popup-menu-plan.js';
export type { PopupMenuPlanVector } from './popup-menu-plan.js';
export { MENU_ACTION_VECTORS, driveMenuActionVectors, registryMenuActionScene } from './menu-actions.js';
export type { MenuActionGroupSpec, MenuActionScene, MenuActionVector } from './menu-actions.js';
export { MENU_TREE_VECTORS } from './menu-tree.js';
export type { MenuTreeVector } from './menu-tree.js';
export { GLIB_PATH_ROWS, GLIB_PATH_VECTORS, driveGLibPathVectors } from './glib-paths.js';
export type { GLibPathRow, GLibPathsLike, GLibPathsSubject, GLibPathVector } from './glib-paths.js';
export { GLIB_URI_ROWS, GLIB_URI_VECTORS, driveGLibUriVectors } from './glib-uri.js';
export type { GLibUriLike, GLibUriRow, GLibUriSubject, GLibUriVector } from './glib-uri.js';
export { GLIB_VARIANT_ROWS, GLIB_VARIANT_VECTORS, driveGLibVariantVectors } from './glib-variant.js';
export type {
    GLibVariantLike,
    GLibVariantRow,
    GLibVariantSubject,
    GLibVariantVector,
    VariantClassLike,
    VariantLike,
} from './glib-variant.js';
export { RGBA_ROWS, RGBA_VECTORS, driveRGBAVectors } from './rgba.js';
export type { GdkRGBALike, RGBALike, RGBARow, RGBASubject, RGBAVector } from './rgba.js';
export { CSS_LENGTH_ROWS, CSS_LENGTH_VECTORS, driveCssLengthVectors } from './css-length.js';
export type { CssLengthRow, CssLengthSubject, CssLengthVector } from './css-length.js';
export { GLIB_UNICHAR_ROWS, GLIB_UNICHAR_VECTORS, driveGLibUnicharVectors } from './glib-unichar.js';
export type { GLibUnicharLike, GLibUnicharRow, GLibUnicharSubject, GLibUnicharVector } from './glib-unichar.js';
export { GIO_APP_INFO_ROWS, GIO_APP_INFO_VECTORS, driveGioAppInfoVectors } from './gio-app-info.js';
export type { GioAppInfoNamespaces, GioAppInfoRow, GioAppInfoSubject, GioAppInfoVector } from './gio-app-info.js';
export { CAROUSEL_DOOR_VECTORS, driveCarouselDoorVectors } from './carousel-doors.js';
export type { CarouselDoorLike, CarouselDoorSubject, CarouselDoorVector } from './carousel-doors.js';
export { PRIEL_DOOR_VECTORS, drivePrielDoorVectors } from './priel.js';
export type { PrielContextBinLike, PrielDoorVector, PrielRefreshViewLike, PrielSubject } from './priel.js';
export {
    ABOUT_DIALOG_DOOR_VECTORS,
    RELEASE_NOTES_VECTORS,
    driveAboutDialogDoorVectors,
    driveReleaseNotesVectors,
} from './about-dialog-doors.js';
export type {
    AboutDialogDoorLabels,
    AboutDialogDoorLike,
    AboutDialogDoorRow,
    AboutDialogDoorSubject,
    AboutDialogDoorVector,
    ReleaseNotesVector,
} from './about-dialog-doors.js';
export { STYLE_MANAGER_ROWS, STYLE_MANAGER_VECTORS, driveStyleManagerVectors } from './style-manager.js';
export type {
    AdwStyleLike,
    StyleManagerLike,
    StyleManagerRow,
    StyleManagerSubject,
    StyleManagerVector,
} from './style-manager.js';
export {
    SIMPLE_ACTION_GROUP_ROWS,
    SIMPLE_ACTION_GROUP_VECTORS,
    driveSimpleActionGroupVectors,
} from './simple-action-group.js';
export type {
    GioActionsLike,
    SimpleActionGroupLike,
    SimpleActionGroupRow,
    SimpleActionGroupSubject,
    SimpleActionGroupVector,
    GioSimpleActionLike,
} from './simple-action-group.js';
export { GDK_CLIPBOARD_ROWS, GDK_CLIPBOARD_VECTORS, driveGdkClipboardVectors } from './gdk-clipboard.js';
export type {
    GdkClipboardNamespaces,
    GdkClipboardRow,
    GdkClipboardSubject,
    GdkClipboardVector,
} from './gdk-clipboard.js';
export {
    FILE_CHOOSER_ROWS,
    FILE_CHOOSER_VECTORS,
    driveFileChooserVectors,
    promisifyFileChooser,
} from './file-chooser.js';
export type {
    FileChooserNamespaces,
    FileChooserRow,
    FileChooserSubject,
    FileChooserVector,
    ScriptedPick,
} from './file-chooser.js';

// --- Gtk.Window close / maximize / focus members, held on real GJS and on each port ---
export { WINDOW_ROWS, WINDOW_VECTORS, driveWindowVectors } from './window-members.js';
export type { WindowCapabilities, WindowRow, WindowSubject, WindowVector } from './window-members.js';

// --- Gtk.Widget map / unmap and get_mapped, held on real GJS and on each port ---
export { WIDGET_MAP_ROWS, WIDGET_MAP_VECTORS, driveWidgetMapVectors } from './widget-map.js';
export type { WidgetMapRow, WidgetMapSubject, WidgetMapVector } from './widget-map.js';

// --- Gio.Resource / Gio.resources_* over bytes glib-compile-resources wrote (ADR 0116 § 3) ---
export {
    GIO_RESOURCE_ROWS,
    GIO_RESOURCE_VECTORS,
    driveGioResourceVectors,
    gioResourceFixtures,
} from './gio-resource.js';
export type {
    GioResourceLike,
    GioResourceNamespace,
    GioResourceRow,
    GioResourceSubject,
    GioResourceVector,
} from './gio-resource.js';

// --- Gtk.IconTheme resource paths: which file answers a name (ADR 0116 § 4) ---
export {
    ICON_FIXTURE_PATH,
    ICON_THEME_RESOURCE_ROWS,
    ICON_THEME_RESOURCE_VECTORS,
    driveIconThemeResourceVectors,
} from './icon-theme-resources.js';
export type {
    IconLookupDirection,
    IconThemeLike,
    IconThemeResourceAnswer,
    IconThemeResourceRow,
    IconThemeResourceSubject,
    IconThemeResourceVector,
} from './icon-theme-resources.js';
export {
    GLIB_LANGUAGE_ROWS,
    GLIB_LANGUAGE_TAG_ROWS,
    GLIB_LANGUAGE_TAG_VECTORS,
    GLIB_LANGUAGE_VECTORS,
    driveGLibLanguageTagVectors,
    driveGLibLanguageVectors,
} from './glib-language.js';
export type {
    GLibLanguageLike,
    GLibLanguageRow,
    GLibLanguageSubject,
    GLibLanguageTagRow,
    GLibLanguageTagSubject,
    GLibLanguageTagVector,
    GLibLanguageVector,
} from './glib-language.js';
export { POLISH_MO, POLISH_MO_BIG_ENDIAN } from './mo-catalogue.js';
export * from './translate-tree.js';
