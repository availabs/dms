// Theme for the Map View page (route view/:id — MapEditor/MapViewer.jsx and components/MapView/): the 32px bar, the
// layers panel, the share and about popovers, embed mode. Design: design_system_v6/pages/mapeditor-view.html.
// Mounted at theme.mapeditor.mapView by src/plugins/mapeditor/defaultTheme.js.
// Task: planning/shared/tasks/current/mapeditor-map-view-and-maps-list-pages.md (Phase 1).
const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--t-ink)]';
const CARD = 'bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg';
const FLOAT = `${CARD} shadow-[var(--t-shadow-lift)]`;
const POPOVER = `${CARD} shadow-[var(--t-shadow-drag)]`;
const EYEBROW = 't-metaXS text-[var(--t-pencil)]';
const BTN = `inline-flex items-center justify-center gap-1.5 rounded-md border whitespace-nowrap cursor-pointer transition-colors ${FOCUS}`;
// the bar's compact text buttons (share, edit): 28px, matching the editor bar's 28px icon buttons
const BTN_SM = `${BTN} h-7 px-2.5 t-proseXS border-[var(--t-rule)] bg-[var(--t-panel)] text-[var(--t-ink)] hover:border-[var(--t-rule-strong)] flex-none`;
// a button floating on the map (layers · N)
const MAP_PILL = `h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-[var(--t-panel)] border border-[var(--t-rule)] shadow-[var(--t-shadow-lift)] t-proseXS text-[var(--t-ink)] hover:border-[var(--t-rule-strong)] cursor-pointer ${FOCUS}`;
const MAP_BTN = `w-8 h-8 inline-flex items-center justify-center text-[var(--t-graphite)] hover:text-[var(--t-ink)] hover:bg-[var(--t-well)] cursor-pointer ${FOCUS}`;
const PILL = 'inline-flex items-center gap-1 h-6 px-1.5 rounded t-proseXS';
const FIELD = 'h-8 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] text-[var(--t-ink)] outline-none focus:border-[var(--t-ink)]';

export const mapViewTheme = {
  // ── the page (MapViewer.jsx) ──
  // inside the site Layout: the width beside the side nav, the full viewport height (as the editor's surface)
  surface: 'w-full h-svh flex flex-col bg-[var(--t-well)]',
  // ?embed=1: no Layout, the whole frame
  surfaceEmbed: 'w-full h-dvh flex flex-col bg-[var(--t-well)]',
  canvas: 'relative flex-1 min-h-0 overflow-hidden',
  attribution: 'absolute bottom-1.5 right-3 t-metaXS text-[var(--t-pencil)] normal-case pointer-events-none',

  // ── the bar (32px, the editor bar's twin: SymbologyControl.theme.js `bar`) ──
  bar: 'relative z-30 h-8 flex-none flex items-center gap-1 pl-1.5 pr-1.5 border-b border-[var(--t-rule)] bg-[var(--t-paper)] min-w-0',
  mapsLink: `inline-flex items-center justify-center size-7 rounded-md text-[var(--t-cobalt)] hover:bg-[var(--t-well)] flex-none ${FOCUS}`,
  mapsIcon: 'size-4',
  separator: 't-metaMD text-[var(--t-pencil)] flex-none',
  name: 'min-w-0 truncate px-1.5 t-proseSM font-medium text-[var(--t-ink)]',
  barCategories: 'hidden lg:flex items-center gap-1 ml-1',
  spacer: 'flex-1',
  updated: 'hidden md:inline t-metaXS text-[var(--t-pencil)] flex-none mr-1',
  barIcon: 'size-4',
  barButton: BTN_SM,
  barButtonIcon: 'size-3',
  barButtonLabel: 'hidden sm:inline',

  // ── category pills (bar: 20px; About: 24px) ──
  categoryPill: `${PILL} bg-[var(--t-well)] text-[var(--t-ink)]`,
  categoryPillSub: `${PILL} border border-[var(--t-rule)] text-[var(--t-graphite)]`,
  categoryPillBar: `${PILL} !h-5 bg-[var(--t-well)] text-[var(--t-ink)]`,
  categoryPillSubBar: `${PILL} !h-5 border border-[var(--t-rule)] text-[var(--t-graphite)]`,
  categoryDot: 'size-1.5 rounded-full',
  // a category's dot colour, hashed from its name (datasets utils/categoryColors catColor), as the editor's pickers
  categorySwatches: ['#0A46D8', '#B97516', '#1F8A4C', '#CA3214', '#50545C', '#6B4FBB', '#0F7C8C', '#9C3B6E'],

  // ── About this map (popover from the bar's info button) ──
  about: `w-80 max-w-[calc(100vw-2rem)] ${FLOAT} p-4`,
  aboutTitle: 't-proseSM font-medium text-[var(--t-ink)]',
  aboutText: 't-proseSM text-[var(--t-graphite)] mt-1',
  aboutCategories: 'flex flex-wrap gap-1.5 mt-3',
  aboutMeta: 'mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1',
  aboutLabel: EYEBROW,
  aboutValue: 't-proseXS text-[var(--t-ink)] min-w-0',
  aboutSource: 'block truncate',

  // ── Share this map (popover from the bar's share button) ──
  share: `w-80 max-w-[calc(100vw-2rem)] ${POPOVER}`,
  shareHeader: 'px-3 py-2.5 border-b border-[var(--t-rule)] flex items-center gap-2',
  shareTitle: 't-proseSM font-medium text-[var(--t-ink)] flex-1',
  shareClose: 'size-3.5',
  shareBody: 'p-3 flex flex-col gap-3',
  fieldLabel: 'block t-metaXS text-[var(--t-pencil)] mb-1.5',
  linkRow: 'flex gap-2',
  linkField: `${FIELD} flex-1 min-w-0 t-metaMD`,
  copyIcon: 'size-3.5',
  copyIconSmall: 'size-3',
  // the switch keeps its width beside the two-line label (it was squeezed to a sliver)
  keepView: 'mt-2 flex items-center gap-2 t-proseXS text-[var(--t-graphite)] cursor-pointer [&>*:first-child]:shrink-0',
  embedCode: 'rounded-md bg-[var(--t-board)] text-[var(--t-chalk)] p-2.5 t-metaMD text-[11px] leading-relaxed break-all select-all',
  embedCopy: 'mt-1.5',
  audience: 'flex items-start gap-2 p-2.5 rounded-md bg-[var(--t-well)]',
  audienceIcon: 'size-4 text-[var(--t-graphite)] flex-none mt-0.5',
  audienceText: 't-proseXS text-[var(--t-graphite)] flex-1',
  audienceStrong: 'font-semibold text-[var(--t-ink)]',
  manageAccess: `text-[var(--t-ink)] underline underline-offset-2 ${FOCUS} rounded-sm`,

  // ── the layers panel: floats over the map at content height (md and up) ──
  panel: `absolute top-3 left-3 z-10 w-72 max-h-[calc(100%-1.5rem)] hidden md:flex flex-col ${FLOAT} overflow-hidden`,
  panelHeader: 'flex-none flex items-center gap-2 px-3 py-2 border-b border-[var(--t-rule)]',
  panelHeaderIcon: 'size-4 text-[var(--t-pencil)]',
  panelTitle: 't-proseSM font-medium text-[var(--t-ink)] flex-1',
  panelCount: 't-metaXS text-[var(--t-pencil)]',
  panelChevron: 'size-3.5',
  panelList: 'min-h-0 overflow-y-auto divide-y divide-[var(--t-rule)]',
  panelEmpty: 'px-3 py-3 t-proseXS text-[var(--t-pencil)]',
  // collapsed: one button in the panel's corner
  collapsed: `absolute top-3 left-3 z-10 hidden md:inline-flex ${MAP_PILL}`,
  collapsedIcon: 'size-3.5',
  collapsedChevron: 'size-3 text-[var(--t-pencil)]',
  // below md the panel is a bottom sheet, opened from a button in the map's corner
  sheetButton: `md:hidden absolute bottom-8 left-3 z-10 ${MAP_PILL}`,
  sheet: 'md:hidden absolute inset-x-0 bottom-0 z-20 max-h-[60%] flex flex-col bg-[var(--t-panel)] border-t border-[var(--t-rule)] rounded-t-xl shadow-[var(--t-shadow-drag)]',
  sheetHandle: `flex-none w-full flex justify-center pt-2 cursor-pointer ${FOCUS}`,
  sheetHandleBar: 'w-10 h-1 rounded-full bg-[var(--t-rule-strong)]',
  sheetHeader: 'flex-none flex items-center px-3 pt-2 pb-1',
  sheetTitle: 't-proseSM font-medium text-[var(--t-ink)] flex-1',
  sheetList: 'min-h-0 overflow-y-auto divide-y divide-[var(--t-rule)]',

  // ── a layer row: swatch, name over source, switch; a visible layer's legend and controls below ──
  layer: 'px-3 py-2.5',
  layerHead: 'flex items-center gap-2',
  layerText: 'flex-1 min-w-0',
  layerName: 'block t-proseSM text-[var(--t-ink)] truncate',
  layerNameOff: 'block t-proseSM text-[var(--t-pencil)] truncate',
  layerSource: 'block t-metaMD text-[11px] text-[var(--t-pencil)] truncate',
  layerError: 'block t-metaXS text-[var(--t-brick)]',
  layerErrorNote: 't-proseXS text-[var(--t-graphite)] mt-1.5 pl-7',
  layerRetryIcon: 'size-3.5',
  layerBody: 'mt-2 pl-7 flex flex-col gap-2 empty:hidden',
  // the geometry swatch (fill / line / circle / heatmap), drawn in the layer's colour; pencil when it has none
  swatch: 'size-5 flex-none text-[var(--t-pencil)]',
  swatchHeatFrom: 'text-[var(--t-brick)]',

  // ── legends (ported from MapViewerLegend: categories, steps, ramp, circles) ──
  legendList: 'max-h-60 overflow-y-auto',
  legendRow: 'flex items-center gap-2 py-0.5',
  legendSquare: 'size-3 rounded-sm flex-none opacity-75',
  legendCircle: 'size-2.5 rounded-full flex-none border',
  legendLine: 'w-3 h-1 rounded-full flex-none',
  legendLabel: 't-proseXS text-[var(--t-ink)] flex-1 min-w-0 truncate',
  ramp: 'flex h-2 rounded-full overflow-hidden',
  rampStep: 'flex-1',
  rampLabels: 'flex justify-between gap-1 mt-1',
  rampLabel: 't-metaMD text-[10px] text-[var(--t-graphite)] min-w-0 truncate',
  circles: 'flex items-end gap-3',
  circleItem: 'flex flex-col items-center gap-1',
  circleSmall: 'size-2 rounded-full bg-[var(--t-graphite)] opacity-60',
  circleLarge: 'size-5 rounded-full bg-[var(--t-graphite)] opacity-60',
  circleColumn: 't-metaXS text-[var(--t-pencil)] mt-1',
  legendLoading: 't-proseXS text-[var(--t-pencil)]',

  // ── a layer's viewer controls: interactive filter (in the row below md), filter group, view group, dynamic filters ──
  control: 'flex flex-col gap-1',
  controlLabel: EYEBROW,
  controlSelect: `w-full ${FIELD} !h-7 px-2 t-proseXS cursor-pointer`,
  controlInRow: 'md:hidden flex flex-col gap-1',
  dynamicTrigger: `w-full flex items-center justify-between gap-2 h-7 px-2 rounded-md border border-[var(--t-rule)] bg-[var(--t-panel)] t-proseXS text-[var(--t-ink)] hover:border-[var(--t-rule-strong)] cursor-pointer ${FOCUS}`,
  dynamicTriggerText: 'truncate',
  dynamicTriggerCount: 't-metaXS text-[var(--t-pencil)]',
  dynamicChevron: 'size-3 text-[var(--t-pencil)] flex-none',
  dynamicMenu: `w-56 max-h-64 overflow-y-auto p-1 ${POPOVER}`,
  dynamicOption: 'flex items-center gap-2 px-2 py-1 rounded t-proseXS text-[var(--t-ink)] hover:bg-[var(--t-well)] cursor-pointer',
  dynamicCheckbox: 'accent-[var(--t-ink)] flex-none',
  dynamicOptionText: 'truncate',
  dynamicEmpty: 'px-2 py-1 t-proseXS text-[var(--t-pencil)]',

  // ── on the map: the interactive filters (md and up), as segmented switches across the top ──
  filters: 'absolute top-3 left-1/2 -translate-x-1/2 z-10 hidden md:flex flex-col items-center gap-2 max-w-[calc(100%-38rem)] min-w-0',
  filter: 'flex items-center gap-2 bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg shadow-[var(--t-shadow-lift)] pl-3 pr-1 py-1 max-w-full',
  filterLabel: `${EYEBROW} truncate`,
  segments: 'inline-flex p-0.5 gap-0.5 rounded-md border border-[var(--t-rule)] bg-[var(--t-well)] max-w-full overflow-x-auto',

  // ── zoom in / out / fit (top right) ──
  zoom: 'absolute top-3 right-3 z-10 flex flex-col bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg shadow-[var(--t-shadow-lift)] overflow-hidden',
  zoomButton: MAP_BTN,
  zoomButtonRule: `${MAP_BTN} border-t border-[var(--t-rule)]`,
  zoomIcon: 'size-4',

  // ── loading ──
  skeleton: `absolute top-3 left-3 z-10 w-56 ${CARD} p-3 hidden md:flex flex-col gap-2`,
  skeletonLine: 'block h-3 rounded bg-[var(--t-well)] animate-pulse',
  loadingNote: 'absolute bottom-3 left-3 z-10 t-metaXS text-[var(--t-pencil)] pointer-events-none max-md:hidden',

  // ── embed (?embed=1): the map's name in the corner, opening the full Map View ──
  embedLink: `absolute bottom-2 left-2 z-10 inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[var(--t-panel)] border border-[var(--t-rule)] t-metaXS text-[var(--t-ink)] normal-case hover:border-[var(--t-rule-strong)] max-md:hidden ${FOCUS}`,
  embedLinkIcon: 'size-3.5 text-[var(--t-cobalt)]',
  embedLinkArrow: 'size-3 text-[var(--t-pencil)]',

  // ── states: not found, no View ──
  stateSurface: 'w-full h-svh flex items-center justify-center p-6 bg-[var(--t-well)]',
  stateCard: `${CARD} p-5 max-w-sm text-center`,
  stateIcon: 'size-6 text-[var(--t-pencil)] mx-auto',
  stateTitle: 't-proseSM font-medium text-[var(--t-ink)] mt-2',
  stateText: 't-proseXS text-[var(--t-graphite)] mt-1',
  statePrimary: `${BTN} mt-3 h-8 px-3.5 t-proseSM font-medium border-[var(--t-ink)] bg-[var(--t-ink)] text-[var(--t-paper)] hover:bg-[var(--t-graphite)] hover:border-[var(--t-graphite)]`,
  stateAction: `${BTN} mt-3 h-8 px-3 t-proseSM border-[var(--t-rule)] bg-[var(--t-panel)] text-[var(--t-ink)] hover:border-[var(--t-rule-strong)]`,
}
