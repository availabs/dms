// Theme for the LayerEditor's filter-group control (FilterGroupControl/index.jsx and
// ColumnSelectControl.jsx: ColumnSelectControl + its ExistingColumnList) — the body of the Filter group popover.
// Mounted at theme.mapeditor.filterGroupControl by src/plugins/mapeditor/defaultTheme.js.
// v6 values (Phase 1B): mapeditor-editor.html fgroup popover — a label | field row, then a bordered list of
// column rows (drag handle, Star for the default + a "default" marker, the name, XMark to remove).

const FIELD = 'w-full h-8 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseSM text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] hover:border-[var(--t-graphite)] outline-none focus:border-[var(--t-ink)] transition-colors';

export const filterGroupControlTheme = {
  // ── FilterGroupControl frame + group name ──
  root: 'w-full flex flex-col gap-3 max-h-[calc(80vh_-_220px)] overflow-auto',
  nameRow: 'grid grid-cols-[92px_minmax(0,1fr)] items-center gap-3',
  nameLabel: 't-metaXS text-[var(--t-pencil)]',
  nameInput: FIELD,
  // ── ColumnSelectControl ──
  columnSelect: 'w-full flex flex-col gap-3',
  addColumnWrapper: 'flex w-full min-w-0 items-center gap-3',
  bulkActions: 'flex w-full flex-wrap items-center gap-2',
  // ── column rows (ExistingColumnList): a bordered list, rule between rows. UI.DndList wraps each row in its own
  // div, so the rule goes between those wrappers; the list hides when it has no rows ──
  columnList: 'border border-[var(--t-rule)] rounded-md bg-[var(--t-panel)] [&>div>div+div]:border-t [&>div>div+div]:border-[var(--t-rule)] [&:not(:has(>div>div))]:hidden',
  columnRow: 'w-full flex items-center gap-1.5 px-2 py-1',
  dragHandle: 'flex-none flex items-center text-[var(--t-pencil)] cursor-grab',
  dragHandleIcon: 'w-3.5 h-3.5',
  legendStarIconActive: 'w-3.5 h-3.5 fill-current',
  legendStarIcon: 'w-3.5 h-3.5',
  columnNameCell: 'flex-1 min-w-0',
  columnNameInput: 'w-full h-7 px-1.5 rounded border border-transparent bg-transparent t-metaMD text-[var(--t-ink)] hover:border-[var(--t-rule-strong)] outline-none focus:border-[var(--t-ink)] focus:bg-[var(--t-panel)]',
  defaultMarker: 'flex-none inline-flex items-center h-[18px] px-1.5 rounded border border-[var(--t-rule)] t-metaXS text-[var(--t-graphite)]',
  removeIcon: 'w-3.5 h-3.5',
}
