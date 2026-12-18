// Theme for the LayerEditor's popover editor (PopoverEditor/index.jsx and PopoverControls.jsx:
// ColumnSelectControl + its ExistingColumnList of hover columns and their settings card).
// Mounted at theme.mapeditor.popoverEditor by src/plugins/mapeditor/defaultTheme.js.
// v6 (Phase 1B): mapeditor-editor.html, Popup tab (`popup_rt` + `col_settings`).
const FIELD = 'w-full min-w-0 h-8 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseSM text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] outline-none focus:border-[var(--t-ink)]';
export const popoverEditorTheme = {
  // ── PopoverEditor frame + sections ──
  root: 'w-full',
  section: 'py-2.5 border-b border-[var(--t-rule)] last:border-b-0',
  sectionHead: 'flex items-center gap-3 px-4 pt-1 pb-1.5',
  eyebrow: 't-metaXS text-[var(--t-pencil)] flex-1',
  row: 'grid grid-cols-[92px_minmax(0,1fr)] items-center gap-3 px-4 py-1.5',
  rowLabel: 't-metaXS text-[var(--t-pencil)]',
  rowControl: 'min-w-0',
  interactiveFilterWrapper: 'px-4 py-1.5',
  // the "show on" choice (UI.Button segment / segmentOn)
  segWrap: 'inline-flex p-0.5 gap-0.5 rounded-md border border-[var(--t-rule)] bg-[var(--t-well)]',
  // ── ColumnSelectControl ──
  // AddColumnSelectControl renders its label and field as siblings: this grid makes them a label | control row
  addColumnWrapper: 'grid grid-cols-[92px_minmax(0,1fr)] items-center gap-3 px-4 py-1.5',
  bulkActions: 'flex items-center gap-3',
  // ── hover-column rows (ExistingColumnList) ──
  columnRow: 'flex items-center gap-2 px-4 py-1 cursor-grab hover:bg-[var(--t-well)]',
  columnRowOpen: 'flex items-center gap-2 px-4 py-1 cursor-grab bg-[var(--t-well)]',
  gripIcon: 'w-3.5 h-3.5 text-[var(--t-pencil)] flex-none',
  columnName: 'flex-1 min-w-0 t-metaMD text-[var(--t-ink)] truncate',
  columnLabel: 'max-w-[40%] t-proseXS text-[var(--t-graphite)] truncate',
  rowIcon: 'w-3.5 h-3.5',
  // ── the open column's settings card ──
  settingsCard: 'mx-4 my-2 p-3 bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-md flex flex-col gap-2.5',
  settingsTitle: 't-metaXS text-[var(--t-pencil)]',
  settingsGrid: 'grid grid-cols-[86px_minmax(0,1fr)] items-center gap-x-3 gap-y-2',
  settingsLabel: 't-metaXS text-[var(--t-pencil)]',
  settingsSample: 't-proseXS text-[var(--t-graphite)] truncate',
  settingsInput: FIELD.replace('h-8', 'h-7'),
  selectWrap: 'relative w-full min-w-0',
  select: `${FIELD.replace('h-8', 'h-7').replace('px-2.5', 'pl-2.5 pr-7')} appearance-none cursor-pointer hover:border-[var(--t-graphite)] truncate`,
  selectIcon: 'pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--t-pencil)]',
  compactGrid4: 'grid grid-cols-4 gap-1',
  compactGrid2: 'grid grid-cols-2 gap-1',
  compactInput: 'w-full min-w-0 h-6 px-2 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseXS text-right text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] outline-none focus:border-[var(--t-ink)]',
}
