// Theme for the LayerEditor's legend editor (LegendEditor.jsx: LegendEditorContainer, LegendEditor,
// and the per-layer-type legend symbols).
// Mounted at theme.mapeditor.legendEditor by src/plugins/mapeditor/defaultTheme.js.
// v6 (Phase 1B): mapeditor-editor.html, Legend tab (`legend_rt`) — eyebrowed sections of label | control rows.
export const legendEditorTheme = {
  // ── legend symbols (typeSymbols: fill / circle / line) ──
  symbolFillWrapper: 'pr-2',
  symbolFill: 'w-4 h-4 rounded-sm',
  symbolCircleWrapper: 'pl-0.5 pr-2',
  symbolCircle: 'w-3 h-3 rounded-full',
  symbolLineWrapper: 'pr-2',
  symbolLine: 'w-4 h-1',
  // ── LegendEditorContainer ──
  containerInner: 'pb-2',
  interactiveFilterWrapper: 'px-4 py-2.5 border-b border-[var(--t-rule)]',
  // ── sections (eyebrow + rows) ──
  root: 'w-full',
  empty: 'px-4 py-6 t-proseSM text-[var(--t-pencil)]',
  section: 'py-2.5 border-b border-[var(--t-rule)] last:border-b-0',
  sectionHead: 'flex items-center gap-2 px-4 pt-1 pb-1.5',
  eyebrow: 't-metaXS text-[var(--t-pencil)] flex-1',
  row: 'grid grid-cols-[92px_minmax(0,1fr)] items-center gap-3 px-4 py-1.5',
  rowLabel: 't-metaXS text-[var(--t-pencil)]',
  rowControl: 'min-w-0',
  // ── the legend-type choice (UI.Button segment / segmentOn) ──
  segWrap: 'inline-flex p-0.5 gap-0.5 rounded-md border border-[var(--t-rule)] bg-[var(--t-well)]',
  // ── label rows (swatch + label field) ──
  labelRow: 'flex items-center gap-2 px-4 py-1',
  labelSwatch: 'w-3 h-3 rounded-sm flex-none border border-[var(--t-rule)]',
  labelInput: 'w-full min-w-0 h-7 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseXS text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] outline-none focus:border-[var(--t-ink)]',
  // ── preview card ──
  previewWrap: 'px-4',
  previewCard: 'bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg p-3',
  previewVertical: 'flex flex-col gap-0.5',
  previewVerticalItem: 'flex items-center gap-2 py-0.5 min-w-0',
  previewSwatch: 'w-3 h-3 rounded-sm flex-none',
  previewLabel: 't-proseXS text-[var(--t-ink)] truncate',
  previewHorizontal: 'flex w-full',
  previewHorizontalItem: 'flex-1 min-w-0 flex flex-col gap-1',
  previewHorizontalLabel: 't-proseXS text-[var(--t-ink)] truncate pr-1',
  previewHorizontalSwatch: 'h-3',
}
