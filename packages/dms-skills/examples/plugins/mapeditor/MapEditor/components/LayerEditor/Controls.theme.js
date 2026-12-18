// Theme for the LayerEditor's control rows (Controls.jsx, ControlWrappers.jsx).
// Mounted at theme.mapeditor.controls by src/plugins/mapeditor/defaultTheme.js.
// v6 values (Phase 1B): mapeditor-editor.html Style tab + state reference (scripts/mapeditor_editor.py row(),
// select(), slider(), swatch(), popover()); recipes from scripts/controls.py (FIELD, SELECT_T, FIELD_LABEL_INLINE,
// FIELD_COMPACT, MARKER) in var() form.

// the v6 field (controls.py FIELD / UI.Input 'default')
const FIELD = 'w-full h-8 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseSM text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] hover:border-[var(--t-graphite)] outline-none focus:border-[var(--t-ink)] disabled:bg-[var(--t-well)] disabled:text-[var(--t-pencil)] disabled:cursor-not-allowed transition-colors';
// a native <select> drawn as the v6 select (controls.py SELECT_T): no native arrow, room for the ChevronDown icon
const SELECT = `${FIELD} appearance-none pr-7 truncate cursor-pointer`;
// the eyebrow label beside a control (controls.py FIELD_LABEL_INLINE)
const LABEL = 't-metaXS text-[var(--t-pencil)]';
// a 24px right-aligned value field (controls.py FIELD_COMPACT / UI.Input 'compact')
const COMPACT = 'w-full h-6 px-2 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseXS text-right tabular-nums text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] hover:border-[var(--t-graphite)] outline-none focus:border-[var(--t-ink)] disabled:bg-[var(--t-well)] disabled:text-[var(--t-pencil)] disabled:border-[var(--t-rule)] disabled:cursor-not-allowed';
// a label | control grid row (mapeditor_editor.py row())
const GRID_ROW = 'grid grid-cols-[92px_minmax(0,1fr)] items-center gap-3';

export const controlsTheme = {
  // ── ControlWrappers: StyledControl ── a neutral layout box (each control carries its own field look)
  styledControl: 'flex w-full min-w-0 items-center gap-2',

  // ── ControlWrappers: Simple / Popover wrappers — one label | control row; the row pads itself (row() px-4) ──
  wrapperRow: `${GRID_ROW} w-full px-4 py-1.5`,
  wrapperLabel: `${LABEL} min-w-0 break-words`,
  wrapperControls: 'min-w-0 flex items-center',
  // FullWidth (Interactive Filters): the control draws its own label line above
  wrapperFullWidth: 'w-full min-w-0 px-4 py-2',

  // ── ControlWrappers: PopoverControl trigger — field-like (the v6 select look) ──
  popoverTrigger: 'w-full min-w-0 h-8 px-2.5 inline-flex items-center gap-2 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] text-left cursor-pointer hover:border-[var(--t-graphite)] transition-colors',
  popoverValues: 'flex-1 min-w-0 flex items-center gap-1.5 overflow-hidden',
  popoverColorSwatch: 'flex-none w-3.5 h-3.5 rounded-sm border border-[var(--t-rule-strong)]',
  popoverValue: 'min-w-0 truncate t-proseSM text-[var(--t-ink)]',
  popoverValueText: '',
  popoverSeparator: 't-proseXS text-[var(--t-pencil)]',
  popoverCaretWrapper: 'flex-none flex items-center',
  popoverCaretIcon: 'w-3.5 h-3.5 text-[var(--t-pencil)]',

  // ── ControlWrappers: PopoverControl panel — a panel card (mapeditor_editor.py popover()) ──
  popoverPanel: 'w-72 max-h-[80vh] overflow-auto bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg shadow-[var(--t-shadow-drag)]',
  popoverHeader: 'sticky top-0 z-10 flex items-center gap-2 px-3 py-2 border-b border-[var(--t-rule)] bg-[var(--t-panel)]',
  popoverTitle: 'flex-1 min-w-0 truncate t-proseSM font-medium text-[var(--t-ink)]',
  popoverCloseIcon: 'w-3.5 h-3.5',
  popoverBody: 'relative p-3 flex flex-wrap items-center gap-x-2 gap-y-3',

  // ── Controls: ControlMenu (palette dropdown panel) ──
  menuPanel: 'w-[240px] max-h-[400px] overflow-auto p-2 flex flex-col gap-1 bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg shadow-[var(--t-shadow-drag)] z-20',

  // ── Controls: select fields (SelectType, Select, SelectViewColumn, AddColumnSelect, Heatmap column/bins) ──
  selectLabel: 'flex w-full min-w-0',
  selectRow: 'relative flex w-full min-w-0 items-center',
  select: SELECT,
  selectCompact: SELECT,
  selectCaretIcon: 'pointer-events-none absolute right-2.5 w-3.5 h-3.5 text-[var(--t-pencil)]',

  // ── Controls: ColorControl (native colour input as the v6 swatch button) + HexColor ──
  colorInput: 'flex-none w-7 h-7 p-0.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] cursor-pointer hover:border-[var(--t-graphite)] [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none [&::-webkit-color-swatch]:rounded-sm [&::-moz-color-swatch]:border-none [&::-moz-color-swatch]:rounded-sm',
  hexInput: 'w-24 h-7 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-metaMD text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] hover:border-[var(--t-graphite)] outline-none focus:border-[var(--t-ink)]',

  // ── Controls: RangeControl — the fine v6 slider (2px track, graphite fill, small ink handle on a paper ring) ──
  // the fill width comes in as the --range-fill custom property (data-driven style)
  rangeRow: 'flex w-full min-w-0 items-center gap-2.5 h-5',
  rangeSliderWrapper: 'flex-1 min-w-0 flex items-center',
  rangeSlider: 'w-full h-0.5 rounded-full appearance-none cursor-pointer bg-[linear-gradient(to_right,var(--t-graphite)_var(--range-fill,0%),var(--t-rule-strong)_var(--range-fill,0%))] focus:outline-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:size-2.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[var(--t-ink)] [&::-webkit-slider-thumb]:ring-2 [&::-webkit-slider-thumb]:ring-[var(--t-paper)] [&::-webkit-slider-thumb]:shadow-[var(--t-shadow-lift)] [&::-moz-range-thumb]:size-2.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-[var(--t-paper)] [&::-moz-range-thumb]:bg-[var(--t-ink)] focus-visible:[&::-webkit-slider-thumb]:outline-2 focus-visible:[&::-webkit-slider-thumb]:outline-[var(--t-ink)]',
  rangeValueWrapper: 'flex-none',
  rangeValueInput: 'w-12 bg-transparent text-right t-metaMD text-[11px] tabular-nums text-[var(--t-graphite)] outline-none',

  // ── Controls: SimpleControl ──
  simpleLabel: 'flex w-full min-w-0',
  simpleRow: 'flex w-full min-w-0 items-center',
  simpleInput: FIELD,

  // ── Controls: ToggleControl ──
  toggleRow: 'flex items-center h-8',

  // ── Controls: palette pickers (ColorRange, CategoricalColor, HeatmapColor) — thin ramps ──
  paletteControl: 'flex w-full min-w-0 items-center',
  paletteButton: 'group flex w-full min-w-0 items-center gap-2 h-8 cursor-pointer',
  paletteButtonSwatches: 'flex-1 min-w-0 flex h-3 rounded overflow-hidden ring-1 ring-[var(--t-rule)] group-hover:ring-[var(--t-rule-strong)]',
  paletteCaretWrapper: 'flex-none flex items-center',
  paletteCaretIcon: 'w-3.5 h-3.5 text-[var(--t-pencil)] group-hover:text-[var(--t-ink)]',
  paletteGroupHeader: 'px-1 pt-1.5 pb-0.5 first:pt-0',
  paletteGroupHeaderLabel: `${LABEL} uppercase`,
  // ramp swatch: ColorRange / HeatmapColor button + ColorMenuItem
  paletteRampSwatch: 'flex-1 h-full',
  // categorical swatch: CategoricalColor button + menu items
  paletteCategoricalSwatch: 'flex-1 h-full',

  // ── Controls: palette menu item (ColorMenuItem, CategoricalColor menu rows); the chosen one has an ink outline ──
  paletteMenuItem: 'flex px-1 py-0.5',
  paletteMenuItemOn: 'flex px-1 py-0.5',
  paletteMenuItemSpacer: 'hidden',
  paletteMenuItemSwatches: 'flex-1 flex h-3 rounded overflow-hidden cursor-pointer hover:outline hover:outline-1 hover:outline-offset-1 hover:outline-[var(--t-rule-strong)]',
  paletteMenuItemSwatchesOn: 'flex-1 flex h-3 rounded overflow-hidden cursor-pointer outline outline-2 outline-offset-1 outline-[var(--t-ink)]',

  // ── Controls: labelled field rows (CircleControl, ChoroplethControl) ──
  fieldRow: `${GRID_ROW} w-full`,
  fieldRowLast: `${GRID_ROW} w-full`,
  fieldLabel: LABEL,
  fieldInputWrapper: 'relative flex min-w-0 items-center',
  fieldSelect: SELECT,
  textInput: FIELD,
  breakInput: COMPACT,

  // ── Controls: CircleControl ──
  circleControl: 'w-full flex flex-col gap-2',
  circleCurveLabel: LABEL,
  circleCurveSelectWrapper: 'relative flex min-w-0 items-center',
  circleCurveSelect: SELECT,

  // ── Controls: ChoroplethControl (the Scale popover body) ──
  choroplethControl: 'w-full flex flex-col gap-2',
  switchWrapper: 'flex items-center h-8',
  breaksList: 'flex flex-col gap-1',
  breaksLabel: `${LABEL} mb-0.5`,
  legendList: 'w-full max-h-[300px] overflow-auto flex flex-col',
  loadingRow: 'flex w-full items-center justify-center gap-2 py-2 t-proseXS text-[var(--t-graphite)]',
  // a themed spinner (was Font Awesome fa-spinner)
  loadingSpinner: 'inline-block size-4 rounded-full border-2 border-[var(--t-rule-strong)] border-t-[var(--t-ink)] animate-spin',
  rangesLabel: `${LABEL} pt-1 pb-0.5`,
  legendRow: 'w-full flex items-center gap-2 py-0.5',
  legendRowNoData: 'w-full flex items-center gap-2 py-0.5',
  legendSwatchCell: 'flex-none flex items-center',
  legendSwatch: 'w-3 h-3 rounded-sm',
  legendRangeCell: 'flex-1 min-w-0 flex items-center justify-between gap-1 t-metaMD text-[11px] tabular-nums text-[var(--t-ink)]',
  legendRangeText: 'min-w-0 truncate text-center flex-1',
  legendArrowCell: 'flex-none w-5 flex items-center justify-center',
  legendArrowIcon: 'w-3 h-3',
  legendNoDataLabel: 'flex-1 min-w-0 truncate t-proseXS italic text-[var(--t-graphite)]',

  // ── Controls: AddColumnSelectControl (label | select; the parent lays them out and pads) ──
  addColumnLabel: `${LABEL} w-[92px] flex-none`,
  addColumnField: 'flex-1 min-w-0 flex items-center',
}
