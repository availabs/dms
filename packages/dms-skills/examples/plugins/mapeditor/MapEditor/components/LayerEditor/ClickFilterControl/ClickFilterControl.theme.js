// Theme for the LayerEditor's layer click-filter control (ClickFilterControl/index.jsx).
// Mounted at theme.mapeditor.clickFilterControl by src/plugins/mapeditor/defaultTheme.js.
// v6 values (Phase 1B): a section with an eyebrow, checkbox rows (ink when on), mapping cards as panel cards,
// v6 fields (scripts/controls.py FIELD, FIELD_LABEL).

const FIELD = 'w-full h-8 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseSM text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] hover:border-[var(--t-graphite)] outline-none focus:border-[var(--t-ink)] transition-colors';

export const clickFilterControlTheme = {
  // ── FieldShell (the box around an input/select): the fields draw their own border now ──
  fieldShell: 'relative w-full',
  fieldShellFlush: 'flex items-center',
  // ── control frame + enable toggle ──
  root: 'mx-4 mt-3 pt-3 border-t border-[var(--t-rule)]',
  title: 'w-full t-metaXS text-[var(--t-pencil)]',
  toggleRow: 'mt-2 flex items-center justify-between gap-3',
  toggleLabel: 't-proseSM text-[var(--t-ink)]',
  // a native checkbox drawn in ink when on
  checkbox: 'flex-none size-4 rounded-sm accent-[var(--t-ink)] cursor-pointer',
  // ── mapping list + one mapping card ──
  mappingList: 'mt-3 flex flex-col gap-3',
  mappingCard: 'p-3 rounded-lg border border-[var(--t-rule)] bg-[var(--t-panel)]',
  mappingHeader: 'mb-3 flex items-center justify-between gap-2',
  mappingTitle: 't-proseSM font-medium text-[var(--t-ink)]',
  // ── mapping fields (variable input, field select) ──
  fieldBlock: 'mt-3',
  fieldLabel: 'block mb-1.5 t-metaXS text-[var(--t-pencil)]',
  fieldInputLabel: 'flex w-full',
  fieldInput: FIELD,
  fieldSelectWrapper: 'relative flex w-full items-center',
  fieldSelect: `${FIELD} appearance-none pr-7 truncate cursor-pointer`,
  selectCaretIcon: 'pointer-events-none absolute right-2.5 w-3.5 h-3.5 text-[var(--t-pencil)]',
  duplicateWarning: 'mt-1 t-proseXS text-[var(--t-brick)]',
  // ── "Redirect on click" row ──
  redirectRow: 'mt-3 flex items-center justify-between gap-3',
  redirectLabel: 't-proseSM text-[var(--t-ink)]',
  // ── "Add filter variable" (UI.Button linkProse) ──
  addIcon: 'w-3.5 h-3.5',
}
