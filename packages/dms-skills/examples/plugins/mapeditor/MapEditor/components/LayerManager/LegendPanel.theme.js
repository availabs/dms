// Theme for the map editor's legend panel (LayerManager/LegendPanel.jsx): the LayerManager's Legend tab.
// Mounted at theme.mapeditor.legendPanel by src/plugins/mapeditor/defaultTheme.js.
// The library's map legend theme (useMapLegendTheme → legendTheme.*) still supplies the shared row / label /
// control-button classes; the component sets them on wrapper elements, so these v6 keys draw the card, the type
// and the icons on the elements inside them.
//
// v6 (mapeditor-editor.html Legend tab; mapeditor_common.py legend_block / ramp): one compact panel card per
// visible layer, a 12.5px medium title, category rows (square swatch + label), choropleth ramps (a thin rounded
// bar + mono 10px labels), a heatmap density gradient; the row controls are borderless icon buttons.
export const legendPanelTheme = {
  // ── VisibilityButton (also on the Layers tab's rows) ──
  visibilitySlot: 'inline-flex',
  visibilityIcon: 'w-3.5 h-3.5',

  // ── HeatmapLegendSymbol ──
  heatmapSwatch: 'size-3 rounded-full',

  // ── LegendSymbol ──
  circleSwatch: 'size-3 rounded-full border',
  lineSwatch: 'w-4 h-1 rounded-full',
  fillSwatch: 'size-3 rounded-sm',

  // ── CategoryLegend / StepLegend: one swatch + label row per class ──
  categoryList: 'w-full max-h-[250px] overflow-y-auto overflow-x-hidden scrollbar-sm mt-1.5',
  stepList: 'w-full max-h-[250px] overflow-y-auto overflow-x-hidden scrollbar-sm mt-1.5',
  legendItem: 'w-full min-w-0 flex items-center border-0',
  // legendTheme.label sits on a wrapper; this is the text inside it
  legendItemText: 't-proseXS text-[var(--t-ink)] truncate text-left',

  // ── loading state (CircleLegend / StepLegend / HorizontalLegend) ──
  loadingWrapper: 'w-full mt-1.5',
  loadingText: 'inline-flex items-center gap-2 t-proseXS text-[var(--t-graphite)]',
  loadingSpinner: 'inline-block size-3.5 rounded-full border-2 border-[var(--t-rule-strong)] border-t-[var(--t-ink)] animate-spin',

  // ── CircleLegend: radius range → value range ──
  circleLegend: 'w-full mt-1.5 flex flex-col gap-1',
  circleLegendScale: 'w-full flex flex-col gap-0.5',
  circleLegendRow: 'flex w-full justify-between t-metaMD text-[10px] text-[var(--t-graphite)] tabular-nums',
  circleLegendArrowWrap: 'flex items-center gap-1 text-[var(--t-pencil)]',
  circleLegendRule: 'flex-1 h-px bg-[var(--t-rule-strong)]',
  circleLegendArrow: 'w-3 h-3 flex-none',
  circleLegendColumn: 't-metaMD text-[11px] text-[var(--t-pencil)] truncate',

  // ── HorizontalLegend: the ramp (thin rounded bar, mono 10px labels under it) ──
  ramp: 'w-full mt-1.5',
  rampBar: 'flex h-2 w-full rounded-full overflow-hidden',
  rampSegment: 'flex-1 h-full',
  rampLabels: 'flex w-full mt-1',
  rampLabel: 'flex-1 min-w-0 truncate t-metaMD text-[10px] text-[var(--t-graphite)] first:text-left last:text-right text-center',

  // ── HorizontalHeatmapLegend: density gradient, labels under it ──
  hHeatmap: 'w-full',
  hHeatmapBar: 'w-full h-2 rounded-full',
  hHeatmapLabels: 'flex justify-between mt-1',
  hHeatmapLabel: 't-metaMD text-[10px] text-[var(--t-graphite)]',

  // ── VerticalHeatmapLegend ──
  vHeatmap: 'h-[100px] flex gap-2',
  vHeatmapBar: 'w-2 h-[100px] rounded-full',
  vHeatmapLabels: 'flex flex-col flex-1 relative t-metaMD text-[10px] text-[var(--t-graphite)]',
  vHeatmapLabelLow: 'whitespace-nowrap flex-1',
  vHeatmapLabelHigh: 'whitespace-nowrap',

  // ── LegendRow: title line + controls ──
  title: 'flex items-center gap-1 w-full min-w-0 cursor-pointer',
  titleSymbol: 'flex flex-1 min-w-0 items-center',
  titleText: 'flex-1 min-w-0 t-proseXS font-medium text-[var(--t-ink)] line-clamp-2 break-words',
  controls: 'relative flex flex-none items-center -mr-1.5',
  // info + move up / down: shown on hover or keyboard focus, laid over the end of the title (no reflow)
  controlsHover: 'absolute right-full inset-y-0 hidden group-hover:flex group-focus-within:flex items-center bg-[var(--t-panel)]',
  controlSlot: 'inline-flex items-center',
  controlIcon: 'w-3.5 h-3.5',

  // ── LegendRow: group selectors (interactive / filter group / view group) ──
  groupLabelCentered: 'items-center',
  groupRow: 'flex w-full items-center gap-2 mt-2',
  groupRowLabel: 't-metaXS text-[var(--t-pencil)] flex-none max-w-[40%] truncate',
  groupSelect: 'w-full h-7 px-2 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseXS text-[var(--t-ink)] outline-none hover:border-[var(--t-graphite)] focus:border-[var(--t-ink)] cursor-pointer',

  // ── LegendRow: row shell (legendTheme.row / rowHover / rowActive sit on the outer element; the card is inside) ──
  row: 'group rounded-lg',
  card: 'bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg p-3',
  cardActive: 'bg-[var(--t-panel)] border border-[var(--t-ink)] rounded-lg p-3',
  rowHeader: 'w-full flex justify-between items-center',
  rowHeaderInteractive: '',
  rowBody: 'flex flex-col w-full min-w-0',
  heatmapWrapper: 'w-full mt-1.5',

  // ── LegendPanel ──
  panel: 'flex flex-col gap-2',
  intro: 't-proseXS text-[var(--t-graphite)] px-1 mb-1',

  // ── DynamicFilter ──
  dynamicFilters: 'flex mt-2 flex-col gap-1',
  dynamicFiltersTitle: 't-metaXS text-[var(--t-pencil)]',
  dynamicFilterRow: 'w-full',
  dynamicFilterButton: 'flex w-full h-7 px-2 rounded-md items-center justify-between gap-2 border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseXS text-[var(--t-ink)] cursor-pointer hover:border-[var(--t-graphite)]',
  dynamicFilterCaret: 'w-3.5 h-3.5 text-[var(--t-pencil)]',
}
