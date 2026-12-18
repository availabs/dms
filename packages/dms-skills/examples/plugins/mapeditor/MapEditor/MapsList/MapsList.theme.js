// Theme for the Maps List page (route "" — MapEditor/MapsList/): toolbar, category rail, map cards / list / table,
// states. Design: design_system_v6/pages/mapeditor-maps.html (full width, collapsed nav).
// Mounted at theme.mapeditor.mapsList by src/plugins/mapeditor/defaultTheme.js.
// Task: planning/shared/tasks/current/mapeditor-map-view-and-maps-list-pages.md (Phase 2).
//
// `categorySwatches` is the palette top-level categories hash into (rail dots, card pills), the same one the editor's
// map picker and the datasets catalog use, so a category keeps its colour everywhere. Keys ending in `Icon` name
// icons in the v6 registry (mapeditor-icons.html 01).
const PAD = 'px-6 lg:px-8';
const FIELD = 'w-full h-8 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseSM text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] outline-none focus:border-[var(--t-ink)]';
const LIFT = 'transition-[transform,border-color,box-shadow] duration-150 ease-out hover:-translate-y-px hover:border-[var(--t-rule-strong)] hover:shadow-[var(--t-shadow-lift)]';
const TAG = 'inline-flex items-center gap-1 h-6 px-1.5 rounded bg-[var(--t-well)] t-proseXS text-[var(--t-ink)] hover:bg-[var(--t-rule)]';
const TAG_SUB = 'inline-flex items-center gap-1 h-6 px-1.5 rounded border border-[var(--t-rule)] t-proseXS text-[var(--t-graphite)] hover:text-[var(--t-ink)] hover:border-[var(--t-rule-strong)]';
const RAIL_ROW = 'flex items-center gap-2 px-2 py-1.5 rounded-md t-proseSM';
const SKELETON = 'rounded bg-[var(--t-well)] animate-pulse';
const DIALOG_TITLE = 't-displaySM text-[var(--t-ink)]';
const DIALOG_TEXT = 't-proseSM text-[var(--t-graphite)]';

export const mapsListTheme = {
  categorySwatches: ['#0A46D8', '#B97516', '#1F8A4C', '#CA3214', '#50545C', '#6B4FBB', '#0F7C8C', '#9C3B6E'],
  // cards rendered per page (task D5: no pagination UI; more on scroll or "show more")
  pageSize: 60,

  // ── page ──
  page: 'w-full min-h-svh flex flex-col bg-[var(--t-paper)]',
  topBar: 'h-14 flex-none border-b border-[var(--t-rule)] flex items-center gap-2 px-5 lg:px-8 min-w-0',
  topBarLink: 'inline-flex items-center gap-1.5 t-metaMD text-[var(--t-ink)]',
  topBarIcon: 'size-4 text-[var(--t-cobalt)]',

  // ── header band: count + toolbar ──
  header: 'w-full border-b border-[var(--t-rule)]',
  headerInner: `w-full ${PAD} py-3`,
  count: 't-metaSM text-[var(--t-pencil)]',
  toolbar: 'flex flex-wrap items-center gap-2 mt-3',
  search: 'flex-1 min-w-[220px] flex items-center gap-2 bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-md px-3 h-8 focus-within:border-[var(--t-ink)]',
  searchIcon: 'size-3.5 text-[var(--t-pencil)] flex-none',
  searchInput: 'flex-1 min-w-0 bg-transparent t-proseSM text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] outline-none',
  viewSwitcher: 'inline-flex items-center gap-0.5 border border-[var(--t-rule)] bg-[var(--t-panel)] rounded-md p-0.5',
  toolIcon: 'size-4',
  toolbarDivider: 'w-px h-6 bg-[var(--t-rule)] mx-1',
  // the sort menu (UI.Popup under the sort button)
  sortMenu: 'w-56 bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg shadow-[var(--t-shadow-drag)] p-1',
  sortMenuLabel: 'px-2.5 pt-1.5 pb-1 t-metaXS text-[var(--t-pencil)]',
  sortCheck: 'size-3.5 ml-auto text-[var(--t-ink)]',
  sortCheckSpace: 'size-3.5 ml-auto',
  // a line under the toolbar while a duplicate runs, or when it fails
  notice: 't-proseXS text-[var(--t-graphite)] mt-2',
  noticeError: 't-proseXS text-[var(--t-brick)] mt-2',

  // ── content: rail + results ──
  content: 'w-full flex-1',
  contentInner: `w-full ${PAD} py-6`,
  body: 'flex gap-6',
  results: 'flex-1 min-w-0',

  // ── category rail (224px) ──
  rail: 'hidden md:flex w-56 flex-none flex-col gap-0.5 sticky top-4 self-start',
  railItem: `${RAIL_ROW} text-[var(--t-graphite)] hover:text-[var(--t-ink)] hover:bg-[var(--t-well)]`,
  railItemActive: `${RAIL_ROW} bg-[var(--t-well)] text-[var(--t-ink)] font-medium`,
  railItemItalic: 'italic',
  railText: 'flex-1 min-w-0 truncate',
  railCount: 't-metaXS text-[var(--t-pencil)] tabular-nums not-italic',
  railCountActive: 't-metaXS text-[var(--t-ink)] tabular-nums not-italic',
  railDot: 'w-2 h-2 rounded-full flex-none',
  railDotEmpty: 'w-2 h-2 rounded-full flex-none border border-[var(--t-rule-strong)]',
  railSubList: 'ml-3 my-1 border-l border-[var(--t-rule)]',
  railSubItem: 'block pl-4 py-1 t-proseXS text-[var(--t-graphite)] hover:text-[var(--t-ink)]',
  railSubItemActive: 'block -ml-px pl-4 py-1 border-l-2 border-[var(--t-ink)] t-proseXS font-medium text-[var(--t-ink)]',
  // the pattern's hidden categories (task D4), authors only, at the end of the rail
  railHiddenGroup: 'mt-3 pt-2 border-t border-dashed border-[var(--t-rule-strong)]',
  railHiddenLabel: 't-metaXS text-[var(--t-pencil)] px-2 pb-1',
  railHiddenItem: `${RAIL_ROW} text-[var(--t-pencil)] hover:text-[var(--t-ink)] hover:bg-[var(--t-well)]`,
  railHiddenIcon: 'EyeOff',
  railHiddenIconClass: 'size-3.5 flex-none',

  // ── grid / list / table ──
  grid: 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-4 content-start',
  list: 'flex flex-col gap-3',

  // map card (grid)
  card: `group flex flex-col bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg overflow-hidden ${LIFT}`,
  cardThumbLink: 'block border-b border-[var(--t-rule)]',
  thumb: 'relative w-full aspect-[16/10] overflow-hidden bg-[var(--t-well)]',
  thumbImage: 'absolute inset-0 w-full h-full object-cover',
  // the default blank image is drawn in the light palette; dark mode turns it to a dark sheet
  thumbBlankImage: 'absolute inset-0 w-full h-full object-cover dark:invert dark:opacity-80',
  cardBody: 'flex-1 flex flex-col p-4',
  pills: 'flex flex-wrap items-center gap-1.5 mb-2',
  pill: TAG,
  pillSub: TAG_SUB,
  pillDot: 'w-1.5 h-1.5 rounded-full',
  cardTitle: 't-displaySM text-[var(--t-ink)] hover:text-[var(--t-cobalt)]',
  cardDescription: 't-proseSM text-[var(--t-graphite)] mt-1 line-clamp-2',
  cardNoDescription: 't-proseSM text-[var(--t-pencil)] italic mt-1',
  cardSpacer: 'flex-1',
  cardMetaRow: 'flex items-center gap-2 mt-3',
  cardMeta: 't-metaXS text-[var(--t-pencil)] flex-1 truncate',
  cardActions: 'flex items-center gap-3 mt-3 pt-3 border-t border-[var(--t-rule)]',
  viewLink: 't-metaXS text-[var(--t-cobalt)] hover:text-[var(--t-cobalt-deep)]',
  editLink: 'inline-flex items-center gap-1 t-metaXS text-[var(--t-graphite)] hover:text-[var(--t-ink)]',
  editIcon: 'size-3',
  actionsSpacer: 'flex-1',
  menuIcon: 'size-3.5',

  // access chip (who has View on the map)
  accessChip: 'inline-flex items-center gap-1 h-[18px] px-1.5 rounded border border-[var(--t-rule)] t-metaXS text-[var(--t-graphite)] flex-none',
  accessIcon: 'size-3',

  // the card menu (UI.Popup)
  menu: 'w-52 bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg shadow-[var(--t-shadow-drag)] p-1',
  menuItemIcon: 'size-3.5 text-[var(--t-pencil)]',
  menuItemIconDanger: 'size-3.5',

  // list row
  row: `group flex items-stretch gap-4 bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg overflow-hidden ${LIFT}`,
  rowThumbLink: 'block w-36 sm:w-48 flex-none border-r border-[var(--t-rule)]',
  rowThumb: 'relative w-full h-full min-h-[96px] overflow-hidden bg-[var(--t-well)]',
  rowMain: 'flex-1 min-w-0 py-3 pr-4',
  rowPills: 'flex flex-wrap items-center gap-1.5 mb-1.5',
  rowDescription: 't-proseSM text-[var(--t-graphite)] mt-0.5 line-clamp-1',
  rowMetaRow: 'flex flex-wrap items-center gap-2 mt-2',
  rowMeta: 't-metaXS text-[var(--t-pencil)]',
  rowAside: 'hidden sm:flex flex-col items-end justify-center gap-2 pr-4 flex-none',
  rowEditLink: 't-metaXS text-[var(--t-graphite)] hover:text-[var(--t-ink)]',

  // table
  tableWrap: 'bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg overflow-hidden',
  tableScroll: 'overflow-x-auto',
  table: 'w-full min-w-[36rem] text-left border-collapse',
  thead: 'bg-[var(--t-well)]',
  th: 'px-4 py-2 t-metaXS font-medium text-[var(--t-pencil)] whitespace-nowrap border-b border-[var(--t-rule)]',
  tr: 'hover:bg-[var(--t-paper)] transition-colors',
  td: 'px-4 py-2.5 t-proseSM text-[var(--t-ink)] border-b border-[var(--t-rule)]',
  tdThumb: 'px-4 py-2.5 border-b border-[var(--t-rule)] w-24',
  tdMono: 'px-4 py-2.5 t-metaMD text-[var(--t-graphite)] border-b border-[var(--t-rule)]',
  tdDate: 'px-4 py-2.5 t-proseSM text-[var(--t-graphite)] whitespace-nowrap border-b border-[var(--t-rule)]',
  tableThumb: 'relative w-16 aspect-[16/10] overflow-hidden rounded border border-[var(--t-rule)] bg-[var(--t-well)]',
  tableName: 'font-medium text-[var(--t-ink)] hover:text-[var(--t-cobalt)]',
  tableCats: 'flex flex-wrap items-center gap-x-3 gap-y-1',
  tableCat: 'inline-flex items-center gap-1.5 t-proseXS text-[var(--t-graphite)] hover:text-[var(--t-ink)]',

  // lazy pages (task D5)
  more: 'flex flex-col items-center gap-2 mt-6',
  moreText: 't-metaXS text-[var(--t-pencil)]',
  moreSentinel: 'h-px w-full',

  // ── states ──
  // loading: skeleton cards
  skeletonCard: 'bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg overflow-hidden',
  skeletonThumb: 'aspect-[16/10] bg-[var(--t-well)] animate-pulse',
  skeletonBody: 'p-4 flex flex-col gap-2',
  skeletonLines: [`h-3 w-20 ${SKELETON}`, `h-4 w-48 ${SKELETON}`, `h-3 w-full ${SKELETON}`, `h-3 w-2/3 ${SKELETON}`],
  skeletonCount: 6,
  // no maps yet / no search results
  empty: 'flex flex-col items-center text-center border border-dashed border-[var(--t-rule-strong)] rounded-lg px-6 py-12',
  emptyIcon: 'size-6 text-[var(--t-pencil)]',
  emptyTitle: 't-displaySM text-[var(--t-ink)] mt-3',
  emptyText: 't-proseSM text-[var(--t-graphite)] mt-1 max-w-[60ch]',
  emptyTextNarrow: 't-proseSM text-[var(--t-graphite)] mt-1 max-w-[44ch]',
  emptyLink: 'text-[var(--t-cobalt)] underline underline-offset-2',
  emptyAction: 'mt-4',

  // ── dialogs (UI.Modal: its panel centres text; these read left, as the mockup's delete box does) ──
  dialog: 'text-left',
  dialogTitle: DIALOG_TITLE,
  dialogText: `${DIALOG_TEXT} mt-1`,
  dialogBody: 'mt-4 text-left',
  dialogFooter: 'flex justify-end gap-2 mt-5',
  dialogError: 't-proseXS text-[var(--t-brick)] mt-3 text-left',
  fieldLabel: 'block t-metaXS text-[var(--t-pencil)] mb-1.5',
  field: FIELD,
  // delete
  deleteHeader: 'flex items-start gap-3 text-left',
  deleteIconWrap: 'size-9 rounded-full bg-[var(--t-brick-soft)] text-[var(--t-brick)] flex items-center justify-center flex-none',
  deleteIcon: 'size-4',
  // settings: hidden categories
  settingsList: 'flex flex-wrap gap-1.5',
  settingsEmpty: 't-proseXS text-[var(--t-pencil)]',
  settingsNote: 't-proseXS text-[var(--t-pencil)] mt-3',
  settingsChipIcon: 'size-3',
}
