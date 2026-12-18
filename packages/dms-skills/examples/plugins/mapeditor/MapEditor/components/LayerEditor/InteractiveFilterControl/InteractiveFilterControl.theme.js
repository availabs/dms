// Theme for the LayerEditor's interactive-filter control (InteractiveFilterControl/index.jsx:
// InteractiveFilterControl and InteractiveFilterbuilder).
// Mounted at theme.mapeditor.interactiveFilterControl by src/plugins/mapeditor/defaultTheme.js.
// v6 values (Phase 1B): mapeditor-editor.html "Interactive filters" row (label above, full width) + the ifilter
// popover's label | field row.

const FIELD = 'w-full h-8 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseSM text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] hover:border-[var(--t-graphite)] outline-none focus:border-[var(--t-ink)] transition-colors';

export const interactiveFilterControlTheme = {
  // ── control frame + header (the row's label, above) with its actions ──
  root: 'w-full flex flex-col gap-2',
  header: 'w-full flex items-center justify-between gap-2 t-metaXS text-[var(--t-pencil)]',
  actions: 'flex items-center gap-0.5',
  removeButtonWrapper: 'flex',
  removeIcon: 'w-3.5 h-3.5',
  addButtonWrapper: 'flex',
  addIcon: 'w-3.5 h-3.5',
  // ── filter picker (a v6 select) ──
  selectWrapper: 'relative flex w-full min-w-0 items-center',
  select: `${FIELD} appearance-none pr-7 truncate cursor-pointer`,
  selectCaretIcon: 'pointer-events-none absolute right-2.5 w-3.5 h-3.5 text-[var(--t-pencil)]',
  // ── InteractiveFilterbuilder (filter name: label | field) ──
  builderNameRow: 'grid grid-cols-[92px_minmax(0,1fr)] items-center gap-3 mt-1',
  builderNameLabel: 't-metaXS text-[var(--t-pencil)]',
  builderNameInput: FIELD,
}
