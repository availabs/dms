// Theme for the LayerEditor's view-group control (ViewGroupControl/index.jsx: ViewGroupControl and
// its ExistingColumnList of selected views) — the body of the View group popover.
// Mounted at theme.mapeditor.viewGroupControl by src/plugins/mapeditor/defaultTheme.js.
// v6 values (Phase 1B): mapeditor-editor.html vgroup popover — a bordered list of version rows with a
// "default" marker on the default one (Star sets it), a drag handle and XMark to remove.

const FIELD = 'w-full h-8 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseSM text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] hover:border-[var(--t-graphite)] outline-none focus:border-[var(--t-ink)] transition-colors';

export const viewGroupControlTheme = {
  // ── control frame + group name ──
  root: 'w-full flex flex-col gap-3 max-h-[calc(80vh_-_220px)] overflow-auto',
  nameRow: 'grid grid-cols-[92px_minmax(0,1fr)] items-center gap-3',
  nameLabel: 't-metaXS text-[var(--t-pencil)]',
  nameInput: FIELD,
  addViewWrapper: 'flex w-full min-w-0 items-center gap-3',
  // ── selected-view rows (ExistingColumnList): a bordered list, rule between UI.DndList's row wrappers ──
  viewList: 'border border-[var(--t-rule)] rounded-md bg-[var(--t-panel)] [&>div>div+div]:border-t [&>div>div+div]:border-[var(--t-rule)] [&:not(:has(>div>div))]:hidden',
  viewRow: 'w-full flex items-center gap-1.5 px-2 py-1.5',
  dragHandle: 'flex-none flex items-center text-[var(--t-pencil)] cursor-grab',
  dragHandleIcon: 'w-3.5 h-3.5',
  starIconActive: 'w-3.5 h-3.5 fill-current',
  starIcon: 'w-3.5 h-3.5',
  viewNameCell: 'flex-1 min-w-0',
  viewName: 'truncate t-proseSM text-[var(--t-ink)]',
  defaultMarker: 'flex-none inline-flex items-center h-[18px] px-1.5 rounded border border-[var(--t-rule)] t-metaXS text-[var(--t-graphite)]',
  removeIcon: 'w-3.5 h-3.5',
}
