// Theme for the LayerEditor's Filter tab (FilterEditor: index, FilterControls, DynamicFilterBuilder).
// Mounted at theme.mapeditor.filterEditor by src/plugins/mapeditor/defaultTheme.js.
// v6 (Phase 1B): mapeditor-editor.html, Filter tab (`filter_rt`) — eyebrowed sections, filter cards with value tags.
const FIELD = 'w-full min-w-0 h-8 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseSM text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] outline-none focus:border-[var(--t-ink)]';
const CARD = 'bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg';
export const filterEditorTheme = {
  // ── FilterEditor: tab frame + sections ──
  outer: 'w-full',
  section: 'py-2.5 border-b border-[var(--t-rule)] last:border-b-0',
  sectionHead: 'flex items-center gap-2 px-4 pt-1 pb-1.5',
  eyebrow: 't-metaXS text-[var(--t-pencil)] flex-1',
  sectionBody: 'px-4 flex flex-col gap-2',
  row: 'grid grid-cols-[92px_minmax(0,1fr)] items-center gap-3 px-4 py-1.5',
  rowLabel: 't-metaXS text-[var(--t-pencil)]',
  rowControl: 'min-w-0',
  interactiveWrap: 'px-4 py-2.5 border-b border-[var(--t-rule)]',
  // the match-mode choice (UI.Button segment / segmentOn)
  segWrap: 'inline-flex p-0.5 gap-0.5 rounded-md border border-[var(--t-rule)] bg-[var(--t-well)]',
  existingListWrap: 'w-full',
  addFilterWrap: 'flex',
  clickFilterWrap: 'border-b border-[var(--t-rule)]',

  // ── FilterControls: ExistingFilterList (one card per filtered column) ──
  filterList: 'flex flex-col gap-2',
  filterRow: `${CARD} p-2.5 cursor-pointer hover:border-[var(--t-rule-strong)]`,
  filterRowActive: 'border-[var(--t-ink)] hover:border-[var(--t-ink)]',
  filterHead: 'flex items-center gap-2 min-w-0',
  filterColumn: 'flex-1 min-w-0 t-metaMD text-[var(--t-ink)] truncate',
  filterOperator: 't-metaMD text-[11px] text-[var(--t-pencil)]',
  filterValues: 'flex flex-wrap items-center gap-1 mt-2',
  filterTag: 'inline-flex items-center gap-1 h-6 px-1.5 rounded bg-[var(--t-well)] t-proseXS text-[var(--t-ink)] max-w-full',
  filterTagText: 'truncate',
  filterEmptyValue: 't-proseXS text-[var(--t-pencil)]',
  iconSm: 'w-3 h-3',
  icon: 'w-3.5 h-3.5',

  // ── FilterControls: FilterBuilder ──
  builder: `${CARD} mx-4 mt-2 py-1.5`,
  builderRow: 'grid grid-cols-[80px_minmax(0,1fr)] items-center gap-3 px-3 py-1',
  builderLabel: 't-metaXS text-[var(--t-pencil)]',
  builderValue: 't-metaMD text-[var(--t-ink)] truncate',
  builderControl: 'min-w-0',
  // AddColumnSelectControl renders its label and field as siblings: this grid makes them a label | control row
  addColumnRow: 'grid grid-cols-[92px_minmax(0,1fr)] items-center gap-3 px-4 py-1.5',
  searchInput: FIELD,

  // ── FilterControls: EqualityFilterValueList ──
  valuesList: 'mx-4 mt-1 max-h-60 overflow-y-auto rounded-md border border-[var(--t-rule)] bg-[var(--t-panel)] p-1',
  valuesLoading: 'mx-4 px-3 py-2 flex items-center gap-2 t-proseXS text-[var(--t-pencil)]',
  valuesLoadingIcon: 'inline-block size-3.5 rounded-full border-2 border-[var(--t-cobalt)] border-t-transparent animate-spin',
  valueOption: 'w-full flex items-center gap-2 px-2 py-1 rounded t-proseSM text-[var(--t-ink)] hover:bg-[var(--t-well)] cursor-pointer',
  valueOptionSelected: 'bg-[var(--t-well)]',
  valueCheck: 'inline-flex items-center justify-center size-4 flex-none rounded-sm border border-[var(--t-rule-strong)] bg-[var(--t-panel)]',
  valueCheckOn: 'inline-flex items-center justify-center size-4 flex-none rounded-sm border border-[var(--t-ink)] bg-[var(--t-ink)] text-[var(--t-paper)]',
  valueCheckIcon: 'w-3 h-3',
  valueOptionLabel: 'truncate t-proseXS',

  // ── DynamicFilterBuilder ──
  dynamicOuter: 'w-full',
  dynamicList: 'px-4 mt-1',

  // ── DynamicFilterBuilder: ExistingColumnList (one compact card per dynamic filter) ──
  dynamicCard: `${CARD} mb-2 p-2.5 flex flex-col gap-2`,
  dynamicHead: 'flex items-center gap-2 min-w-0',
  dynamicGrip: 'w-3.5 h-3.5 text-[var(--t-pencil)] flex-none cursor-grab',
  dynamicColumn: 'flex-1 min-w-0 t-metaMD text-[var(--t-ink)] truncate',
  dynamicRow: 'grid grid-cols-[80px_minmax(0,1fr)] items-center gap-2',
  dynamicLabel: 't-metaXS text-[var(--t-pencil)]',
  dynamicInput: FIELD.replace('h-8', 'h-7'),
  dynamicSwitchRow: 'flex items-center gap-2',
}
