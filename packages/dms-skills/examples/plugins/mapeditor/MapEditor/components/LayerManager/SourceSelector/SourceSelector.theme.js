// Theme for the SourceSelector ("Add a layer" button + dialog) and its SourceList (the source list pane).
// Mounted at theme.mapeditor.sourceSelector by src/plugins/mapeditor/defaultTheme.js.
// v6 (Phase 3, 2026-12-02): src/themes/tessera/design_system_v6/pages/mapeditor-editor-dialogs.html, the "add a layer"
// overlay (generator scripts/mapeditor_editor_dialogs.py: add_dialog, src_row, type_badge, kind_pick). Two panes: the
// map-ready sources on the left, the picked source (source · version · draw as · cancel / add layer) on the right.
// Keys ending in `Icon` name icons in the theme's registry (UI.Icon); `*IconClass` keys size them.
// Buttons are UI.Button named styles, the dialog is a UI.Modal named style; the `*Style` keys hold those names.

// the field label above a control (controls.py FIELD_LABEL / UI.FieldLabel 'default')
const FIELD_LABEL = 'block t-metaXS text-[var(--t-pencil)] mb-1.5';

export const sourceSelectorTheme = {
  // ── index: the add-layer toggle on the LayerManager tab row ──
  container: 'relative flex items-center',
  addButtonStyle: 'iconRow',
  addIcon: 'Plus',
  closeIcon: 'XMark',
  addButtonIconClass: 'size-4',

  // ── index: the dialog (add_dialog). The library has no ~900px (max-w-4xl) Modal style; 'settings' is the
  // max-w-3xl panel with p-6, so `dialog` pulls the content out to the panel's edges (-m-6) and the header and
  // panes pad themselves, as drawn. ──
  modalStyle: 'settings',
  dialog: '-m-6 flex flex-col text-left',
  modalHeader: 'flex items-center gap-2 px-5 py-3.5 border-b border-[var(--t-rule)]',
  modalTitle: 't-displaySM text-[var(--t-ink)] flex-1',
  modalCloseStyle: 'iconRow',
  modalCloseIconClass: 'size-4',
  // the list | picked-source panes: stacked below md, side by side (1fr | 300px) from md
  panes: 'grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_300px]',
  listPane: 'p-4 md:border-r border-[var(--t-rule)] min-w-0',
  pickPane: 'p-4 flex flex-col gap-4 bg-[var(--t-paper)] border-t md:border-t-0 border-[var(--t-rule)] rounded-b-lg md:rounded-b-none md:rounded-br-lg',

  // ── index: the picked source pane ──
  fieldLabel: FIELD_LABEL,
  pickedName: 't-proseSM font-medium text-[var(--t-ink)]',
  pickedMeta: 't-metaXS text-[var(--t-pencil)] mt-0.5',
  pickedEmpty: 't-proseXS text-[var(--t-pencil)]',
  // version: a native <select> drawn as the v6 select (controls.py SELECT_T), the same face as the LayerEditor's
  versionSelectRow: 'relative flex w-full min-w-0 items-center',
  versionSelect: 'w-full h-8 px-2.5 pr-7 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseSM text-[var(--t-ink)] appearance-none truncate cursor-pointer hover:border-[var(--t-graphite)] outline-none focus:border-[var(--t-ink)] disabled:bg-[var(--t-well)] disabled:text-[var(--t-pencil)] disabled:cursor-not-allowed transition-colors',
  versionCaretIcon: 'ChevronDown',
  versionCaretIconClass: 'pointer-events-none absolute right-2.5 size-3.5 text-[var(--t-pencil)]',
  // the authoritative view's mark in its option text (authority.js), as drawn: "v3 · sep 2025 ★"
  authoritativeMark: '★',
  noTileLayersMessage: 'flex items-center gap-1.5 t-proseXS text-[var(--t-brick)] mt-1.5',
  noTileLayersIcon: 'Alert',
  noTileLayersIconClass: 'size-3.5 flex-none',
  // "draw as": circles or heat map, for a view whose tiles are points (kind_pick)
  layerTypePicks: 'flex flex-col gap-2',
  layerTypePickStyle: 'optionCard',
  layerTypePickOnStyle: 'optionCardOn',
  layerTypePickText: 'min-w-0',
  layerTypePickLabel: 'block t-proseSM font-medium text-[var(--t-ink)]',
  layerTypePickDesc: 'block t-proseXS text-[var(--t-graphite)]',
  layerTypeNote: 't-proseXS text-[var(--t-pencil)] mt-1.5',
  // the geometry swatch beside each kind (mapeditor_common.py kind_swatch): decorative svg art, not icons
  kindSwatch: 'size-6 flex-none',
  kindSwatchDot: 'fill-[var(--t-brick)]',
  kindSwatchHeatCenter: '[stop-color:var(--t-brick)]',
  kindSwatchHeatEdge: '[stop-color:var(--t-amber)] [stop-opacity:0]',
  pickSpacer: 'flex-1',
  pickActions: 'flex gap-2 justify-end',
  cancelButtonStyle: 'action',
  addLayerButtonStyle: 'primary',
  addLayerIcon: 'Plus',
  addLayerIconClass: 'size-3.5',

  // ── SourceList: toolbar ──
  searchBar: 'flex flex-wrap items-center gap-2',
  searchField: 'relative flex-1 min-w-[180px]',
  searchIcon: 'Search',
  searchIconClass: 'size-3.5 text-[var(--t-pencil)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none z-10',
  searchInputStyle: 'search',
  sortSegments: 'inline-flex p-0.5 gap-0.5 rounded-md border border-[var(--t-rule)] bg-[var(--t-well)]',
  sortSegmentStyle: 'segment',
  sortSegmentOnStyle: 'segmentOn',
  countLine: 't-metaXS text-[var(--t-pencil)] mt-3 mb-1.5 px-1',

  // ── SourceList: the list ──
  categorySwatches: ['#0A46D8', '#B97516', '#1F8A4C', '#CA3214', '#50545C', '#6B4FBB', '#0F7C8C', '#9C3B6E'],
  sourcesColumn: 'min-w-0 flex flex-col gap-0.5 max-h-[380px] overflow-y-auto overflow-x-hidden',
  // loading + empty states (dialogs mockup state reference)
  loadingRows: 'flex flex-col gap-3 p-3',
  loadingRow: 'flex flex-col gap-1.5',
  loadingBarWide: 'h-3 w-56 max-w-full rounded bg-[var(--t-well)] animate-pulse',
  loadingBarNarrow: 'h-2 w-24 rounded bg-[var(--t-well)] animate-pulse',
  loadingText: 't-metaXS text-[var(--t-pencil)]',
  emptyState: 'flex flex-col items-center justify-center text-center gap-1 py-10 px-6',
  emptyIcon: 'Search',
  emptyIconClass: 'size-5 text-[var(--t-pencil)]',
  emptyTitle: 't-proseSM font-medium text-[var(--t-ink)]',
  emptyText: 't-proseXS text-[var(--t-graphite)]',

  // ── SourceList: a source row (src_row); the picked row is outlined ──
  sourceCard: 'w-full text-left flex items-start gap-3 px-3 py-2.5 rounded-md border cursor-pointer transition-colors',
  sourceCardInactive: 'border-transparent hover:bg-[var(--t-well)]',
  sourceCardActive: 'bg-[var(--t-panel)] border-[var(--t-ink)] shadow-[var(--t-shadow-lift)]',
  sourceMain: 'flex-1 min-w-0',
  sourceName: 'block t-proseSM text-[var(--t-ink)] truncate',
  sourceNameActive: 'block t-proseSM font-medium text-[var(--t-ink)] truncate',
  sourceMeta: 'flex flex-wrap items-center gap-x-3 gap-y-1 mt-1',
  // the kind badge (type_badge): GIS · CSV · Internal
  typeBadge: 'inline-flex items-center gap-1 t-metaXS text-[var(--t-graphite)] border border-[var(--t-rule)] rounded px-1.5 py-0.5',
  typeBadgeIconClass: 'size-3',
  typeIconGis: 'Map',
  typeIconCsv: 'Columns',
  typeIconOther: 'Database',
  // the geometry (point / polygon / line), when the source's views are known
  geometry: 't-metaXS text-[var(--t-pencil)]',
  // category pills, compact (cat_pills compact=True): a swatch dot + the top category; a sub category in a box
  categoryChip: 'inline-flex items-center gap-1.5 t-proseXS text-[var(--t-graphite)]',
  categoryChipDot: 'size-1.5 rounded-full shrink-0',
  subCategoryChip: 'inline-flex items-center gap-1 h-6 px-1.5 rounded border border-[var(--t-rule)] t-proseXS text-[var(--t-graphite)]',
  sourceAside: 'flex-none flex flex-col items-end gap-1',
  sourceDate: 't-metaXS text-[var(--t-pencil)] whitespace-nowrap',
  onMapMarker: 'inline-flex items-center gap-1 t-metaXS text-[var(--t-go)] whitespace-nowrap',
  onMapIcon: 'CircleCheck',
  onMapIconClass: 'size-3.5',
  onMapLabel: 'on map',
}
