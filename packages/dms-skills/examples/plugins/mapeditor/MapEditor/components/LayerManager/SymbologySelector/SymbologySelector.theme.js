// Theme for the SymbologySelector ("Open a map" modal) and its SymbologiesList picker.
// Mounted at theme.mapeditor.symbologySelector by src/plugins/mapeditor/defaultTheme.js.
// v6 (Phase 1B): src/themes/tessera/design_system_v6/pages/mapeditor-editor-dialogs.html, the "open a map" picker
// (generator scripts/mapeditor_editor_dialogs.py: open_picker, map_pick_row; with the map's thumbnail, or the default blank image).
// Keys ending in `Icon` name icons in the theme's registry (UI.Icon); `*IconClass` keys size them.
// Buttons are UI.Button named styles; the `*Style` keys hold those names.
export const symbologySelectorTheme = {
  // ── index: modal header (the panel itself is UI.Modal 'wide') ──
  modalHeader: 'flex items-center gap-2 pb-3 border-b border-[var(--t-rule)]',
  modalTitle: 't-displaySM text-[var(--t-ink)] flex-1',
  modalCloseStyle: 'iconRow',
  modalCloseIcon: 'XMark',
  modalCloseIconClass: 'size-4',
  listWrapper: 'w-full',

  // ── index: modal footer ──
  footer: 'flex flex-wrap items-center gap-2 pt-3 mt-3 border-t border-[var(--t-rule)]',
  footerSpacer: 'flex-1',
  deleteButtonStyle: 'danger',
  cancelButtonStyle: 'action',
  openButtonStyle: 'primary',

  // ── SymbologiesList: toolbar ──
  searchBar: 'flex flex-wrap items-center gap-2 pt-4',
  searchField: 'relative flex-1 min-w-[180px]',
  searchIcon: 'Search',
  searchIconClass: 'size-3.5 text-[var(--t-pencil)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none z-10',
  searchInputStyle: 'search',
  sortSegments: 'inline-flex p-0.5 gap-0.5 rounded-md border border-[var(--t-rule)] bg-[var(--t-well)]',
  sortSegmentStyle: 'segment',
  sortSegmentOnStyle: 'segmentOn',
  sortAscLabel: 'A–Z',
  sortDescLabel: 'Z–A',
  actionButtonStyle: 'iconTool',
  listAllIcon: 'Filter',
  listKeyIcon: 'ListBullet',
  actionIconClass: 'size-4',
  countLine: 't-metaXS text-[var(--t-pencil)] mt-3 mb-1.5 px-1',

  // ── SymbologiesList: category rail (the datasets catalog rail) ──
  categorySwatches: ['#0A46D8', '#B97516', '#1F8A4C', '#CA3214', '#50545C', '#6B4FBB', '#0F7C8C', '#9C3B6E'],
  body: 'grid grid-cols-1 md:grid-cols-[220px_1fr] gap-4',
  // no categories to list (and, in the map picker, no map selected): the list takes the full width
  bodyNoRail: 'grid grid-cols-1',
  categoryColumn: 'hidden md:flex flex-col gap-0.5 max-h-[60dvh] overflow-y-auto pr-1',
  categoryRow: 'w-full flex items-center gap-2 px-2 py-1.5 rounded-md t-proseSM text-left cursor-pointer',
  categoryRowActive: 'font-medium bg-[var(--t-well)] text-[var(--t-ink)]',
  categoryRowInactive: 'text-[var(--t-graphite)] hover:text-[var(--t-ink)] hover:bg-[var(--t-well)]',
  categoryDot: 'size-2 rounded-full shrink-0',
  categoryName: 'flex-1 min-w-0 truncate',
  categoryCount: 'ml-auto shrink-0 t-metaXS tabular-nums text-[var(--t-pencil)]',
  // the selected map's own categories (SourceCategories editor) sit above the rail, set off by a rule
  categoryEditor: 'pb-2 mb-2 border-b border-[var(--t-rule)]',

  // ── SymbologiesList: maps column ──
  symbologiesColumn: 'min-w-0 flex flex-col gap-0.5 max-h-[60dvh] overflow-y-auto overflow-x-hidden pr-1',
  emptyState: 'flex flex-col items-center justify-center text-center gap-1 py-10 px-6',
  emptyIcon: 'Map',
  emptyIconClass: 'size-5 text-[var(--t-pencil)]',
  emptyTitle: 't-proseSM font-medium text-[var(--t-ink)]',
  emptyText: 't-proseXS text-[var(--t-graphite)]',

  // ── SymbologiesList: a map row (map_pick_row) ──
  symbologyThumb: 'relative w-16 flex-none aspect-[16/10] overflow-hidden rounded border border-[var(--t-rule)] bg-[var(--t-well)] self-center',
  symbologyThumbImage: 'absolute inset-0 w-full h-full object-cover',
  symbologyThumbBlankImage: 'absolute inset-0 w-full h-full object-cover dark:invert dark:opacity-80',
  symbologyCard: 'w-full text-left flex items-start gap-3 px-3 py-2.5 rounded-md border cursor-pointer',
  symbologyCardActive: 'border-[var(--t-ink)] bg-[var(--t-panel)] shadow-[var(--t-shadow-lift)]',
  symbologyCardInactive: 'border-transparent hover:bg-[var(--t-well)]',
  symbologyMain: 'flex-1 min-w-0',
  symbologyName: 'block t-proseSM text-[var(--t-ink)] truncate',
  symbologyNameActive: 'block t-proseSM font-medium text-[var(--t-ink)] truncate',
  symbologyMeta: 'flex flex-wrap items-center gap-x-3 gap-y-1 mt-1',
  symbologyLayerCount: 't-metaXS text-[var(--t-pencil)]',
  // category pills, compact (cat_pills compact=True): a swatch dot + the top category; a sub category plain
  categoryChip: 'inline-flex items-center gap-1.5 t-proseXS cursor-pointer',
  categoryChipDefault: 'text-[var(--t-graphite)] hover:text-[var(--t-ink)]',
  categoryChipActive: 'font-medium text-[var(--t-ink)]',
  categoryChipDot: 'size-1.5 rounded-full shrink-0',
  subCategoryChip: 'inline-flex items-center h-5 px-1.5 rounded border border-[var(--t-rule)] t-proseXS cursor-pointer',
  symbologyDescription: 'block t-proseXS text-[var(--t-graphite)] mt-1 line-clamp-2',
  symbologyAside: 'flex-none flex items-center',
  // the map open in the editor now
  currentMarker: 'inline-flex items-center h-[18px] px-1.5 rounded border border-[var(--t-rule)] t-metaXS text-[var(--t-graphite)]',
  currentMarkerLabel: 'open',
}
