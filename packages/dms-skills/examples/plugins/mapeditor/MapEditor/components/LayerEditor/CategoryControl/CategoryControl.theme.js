// Theme for the LayerEditor's category control (CategoryControl/index.jsx) — the body of the Categories popover.
// Mounted at theme.mapeditor.categoryControl by src/plugins/mapeditor/defaultTheme.js.
// v6 values (Phase 1B): mapeditor-editor.html cat_pop + the category rows of the Style tab (cat_rows).

const FIELD = 'w-full h-8 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseSM text-[var(--t-ink)] hover:border-[var(--t-graphite)] outline-none focus:border-[var(--t-ink)] transition-colors';
const SELECT = `${FIELD} appearance-none pr-7 truncate cursor-pointer`;
const LABEL = 't-metaXS text-[var(--t-pencil)]';
const SWATCH_BUTTON = 'flex-none w-5 h-5 rounded border p-0.5 bg-[var(--t-panel)] cursor-pointer transition-colors';

export const categoryControlTheme = {
  // ── control frame ──
  root: 'w-full flex flex-col gap-2',
  // ── custom colour picker for the active category ──
  customColorLabel: 'flex items-center gap-2 p-2 rounded-md bg-[var(--t-well)]',
  customColorInputWrapper: 'flex items-center',
  customColorInput: 'flex-none w-7 h-7 p-0.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] cursor-pointer hover:border-[var(--t-graphite)] [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none [&::-webkit-color-swatch]:rounded-sm [&::-moz-color-swatch]:border-none [&::-moz-color-swatch]:rounded-sm',
  customColorText: 'min-w-0 t-proseXS text-[var(--t-graphite)]',
  // ── "Showing" / "Show Other" option rows (label | control) ──
  optionRow: 'grid grid-cols-[92px_minmax(0,1fr)] items-center gap-3',
  optionLabel: LABEL,
  numCategoriesSelectWrapper: 'relative flex min-w-0 items-center',
  numCategoriesSelect: SELECT,
  selectCaretIcon: 'pointer-events-none absolute right-2.5 w-3.5 h-3.5 text-[var(--t-pencil)]',
  showOtherSwitchWrapper: 'flex items-center h-8',
  // ── category list (draggable rows + the "Other" row) ──
  categoryList: 'w-full max-h-[250px] overflow-auto -mx-1 px-1',
  categoryRow: 'group/row w-full flex items-center gap-2 py-1 rounded hover:bg-[var(--t-well)]',
  otherRow: 'w-full flex items-center gap-2 py-1',
  dragHandle: 'flex-none flex items-center text-[var(--t-pencil)] cursor-grab',
  dragHandleIcon: 'w-3.5 h-3.5',
  // the "Other" row has no handle; this keeps its swatch in line with the rows above
  dragHandleSpacer: 'flex-none w-3.5',
  // the swatch is a button that opens the custom colour picker; ink border while it's the one being edited
  swatchCell: `${SWATCH_BUTTON} border-[var(--t-rule-strong)] hover:border-[var(--t-graphite)]`,
  swatchCellOn: `${SWATCH_BUTTON} border-[var(--t-ink)]`,
  otherSwatchCell: 'flex-none w-5 h-5 rounded border border-[var(--t-rule-strong)] p-0.5 bg-[var(--t-panel)]',
  swatch: 'block w-full h-full rounded-sm',
  categoryLabel: 'flex-1 min-w-0 truncate t-proseSM text-[var(--t-ink)]',
  otherLabel: 'flex-1 min-w-0 truncate t-proseSM italic text-[var(--t-graphite)]',
  removeIcon: 'w-3.5 h-3.5',
  // ── "Add Column" picker (label | select) ──
  addColumnRow: 'grid grid-cols-[92px_minmax(0,1fr)] items-center gap-3 pt-2 mt-1 border-t border-[var(--t-rule)]',
  addColumnTitle: LABEL,
  addColumnControlWrapper: 'min-w-0 flex items-center',
  addColumnLabel: 'flex w-full min-w-0',
  addColumnSelectWrapper: 'relative flex w-full min-w-0 items-center',
  addColumnSelect: SELECT,
}
