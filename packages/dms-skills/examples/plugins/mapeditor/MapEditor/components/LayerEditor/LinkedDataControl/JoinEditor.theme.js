// Theme for the LayerEditor's Join tab (LinkedDataControl: index, JoinSetup, JoinQueryBuilder).
// Mounted at theme.mapeditor.joinEditor by src/plugins/mapeditor/defaultTheme.js.
// v6 (Phase 1B): mapeditor-editor.html, Join tab (`join_rt` + `JOIN_COLS`) — eyebrowed sections of label | control
// rows, joined-column rows with an aggregate button, the query on a board pane, a match-status chip.
const FIELD = 'w-full min-w-0 h-8 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseSM text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] outline-none focus:border-[var(--t-ink)]';
const SELECT = `${FIELD.replace('px-2.5', 'pl-2.5 pr-7')} appearance-none cursor-pointer hover:border-[var(--t-graphite)] truncate`;
const CARD = 'bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg';
const STATUS = 'inline-flex items-center gap-1.5 min-h-[18px] px-1.5 py-0.5 rounded t-metaXS';
export const joinEditorTheme = {
  // ── LinkedDataControl: tab frame, sections, rows ──
  outer: 'w-full',
  section: 'py-2.5 border-b border-[var(--t-rule)] last:border-b-0',
  sectionHead: 'flex items-center gap-3 px-4 pt-1 pb-1.5',
  eyebrow: 't-metaXS text-[var(--t-pencil)] flex-1',
  sectionActions: 'flex items-center gap-3',
  sectionBody: 'px-4 flex flex-col gap-2',
  row: 'grid grid-cols-[92px_minmax(0,1fr)] items-center gap-3 px-4 py-1.5',
  rowLabel: 't-metaXS text-[var(--t-pencil)]',
  rowControl: 'min-w-0',
  rowHint: 't-proseXS text-[var(--t-pencil)] mt-1',
  switchRow: 'inline-flex items-center gap-2',
  // a two-way choice (UI.Button segment / segmentOn)
  segWrap: 'inline-flex p-0.5 gap-0.5 rounded-md border border-[var(--t-rule)] bg-[var(--t-well)]',
  switchText: 't-proseXS text-[var(--t-graphite)]',
  icon: 'w-3.5 h-3.5',
  iconSm: 'w-3 h-3',

  // ── selects (a native select drawn as a v6 field under a chevron) ──
  selectWrap: 'relative w-full min-w-0',
  select: SELECT,
  selectMono: `${SELECT} font-mono`,
  selectSm: SELECT.replace('h-8', 'h-7'),
  selectIcon: 'pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--t-pencil)]',
  // ── JoinSetup: keys row (two mono selects with an arrow between) ──
  keysGrid: 'grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5',
  keysArrow: 'w-3.5 h-3.5 text-[var(--t-pencil)]',

  // ── JoinQueryBuilder: column picker ──
  picker: 'flex flex-col gap-2',
  pickerSearchWrap: 'relative',
  pickerSearchInput: FIELD.replace('px-2.5', 'pl-2.5 pr-8'),
  pickerToggleWrap: 'absolute right-1.5 top-1/2 -translate-y-1/2 flex',
  caretOpen: 'w-3.5 h-3.5 rotate-180',
  pickerList: 'max-h-40 overflow-y-auto rounded-md border border-[var(--t-rule)] bg-[var(--t-panel)] p-1',
  pickerOption: 'w-full flex items-center px-2 py-1 rounded t-metaMD text-left cursor-pointer',
  pickerOptionSelected: 'bg-[var(--t-well)] text-[var(--t-ink)]',
  pickerOptionIdle: 'text-[var(--t-ink)] hover:bg-[var(--t-well)]',
  pickerEmpty: 'px-2 py-1 t-proseXS text-[var(--t-pencil)]',
  pendingRow: 'flex flex-wrap items-center gap-1',
  pendingChip: 'inline-flex items-center gap-1 h-6 px-1.5 rounded bg-[var(--t-well)] t-metaMD text-[11px] text-[var(--t-ink)]',

  // ── JoinQueryBuilder: joined-column rows (DraggableList item) ──
  columnRow: 'flex items-center gap-2 px-4 py-1',
  columnRowOpen: 'flex items-center gap-2 px-4 py-1 bg-[var(--t-well)]',
  columnDragIcon: 'w-3.5 h-3.5 text-[var(--t-pencil)] flex-none cursor-grab',
  columnTitle: 'flex-1 min-w-0 t-metaMD text-[var(--t-ink)] truncate',
  // the aggregate choice: a native select laid over a small-button face (icon · fn · chevron)
  aggregateWrap: 'relative inline-flex flex-none',
  aggregateFace: 'inline-flex items-center justify-center gap-1.5 h-6 px-2 rounded-md border border-[var(--t-rule)] bg-[var(--t-panel)] t-metaXS text-[var(--t-graphite)] whitespace-nowrap',
  aggregateSelect: 'absolute inset-0 w-full h-full opacity-0 cursor-pointer',
  aggregateIcon: 'w-3 h-3',
  // the open column's settings card
  columnSettings: `${CARD} mx-4 my-2 p-3 grid grid-cols-[86px_minmax(0,1fr)] items-center gap-x-3 gap-y-2`,
  settingLabel: 't-metaXS text-[var(--t-pencil)]',
  settingInput: FIELD.replace('h-8', 'h-7'),

  // ── JoinQueryBuilder: join filters ──
  conditionCard: `${CARD} overflow-hidden`,
  conditionHeader: 'flex items-center gap-2 px-2.5 py-2',
  conditionSummary: 'min-w-0 flex-1',
  conditionTitle: 't-proseSM text-[var(--t-ink)]',
  conditionSubtitle: 't-metaMD text-[11px] text-[var(--t-pencil)] truncate',
  conditionActions: 'flex items-center gap-2 shrink-0',
  conditionBody: 'grid grid-cols-[80px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 border-t border-[var(--t-rule)] p-2.5',
  conditionFieldLabel: 't-metaXS text-[var(--t-pencil)]',
  conditionInput: FIELD.replace('h-8', 'h-7'),
  matchSuffix: 't-proseXS text-[var(--t-pencil)] ml-2',
  addRow: 'flex',

  // ── JoinQueryBuilder: the query (read-only, on a board pane) + status ──
  queryPane: 'mx-4 rounded-md bg-[var(--t-board)] text-[var(--t-chalk)] p-3 t-metaMD text-[11px] leading-relaxed overflow-x-auto whitespace-pre',
  statusRow: 'px-4 py-3',
  statusGo: `${STATUS} bg-[var(--t-go-soft)] text-[var(--t-go)]`,
  statusNeutral: `${STATUS} bg-[var(--t-well)] text-[var(--t-graphite)]`,
}
