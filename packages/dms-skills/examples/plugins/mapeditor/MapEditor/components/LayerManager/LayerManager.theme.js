// Theme for the LayerManager pane (index, LayerPanel, DuplicateLayerItem, PluginPanel, PluginSelector, ZoomToFit).
// Design: src/themes/tessera/design_system_v6/pages/mapeditor-editor.html (the left pane).
// Mounted at theme.mapeditor.layerManager by src/plugins/mapeditor/defaultTheme.js.
const MENU_ITEM = 'w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded t-proseSM text-left cursor-pointer';

export const layerManagerTheme = {
  // ── index: the pane (floats over the map, as tall as its content) ──
  panel: 'pointer-events-auto flex flex-col min-h-0 max-h-full bg-[var(--t-paper)] border border-[var(--t-rule)] rounded-lg shadow-[var(--t-shadow-lift)] overflow-hidden',
  tabBar: 'flex-none flex items-end gap-5 px-4 shadow-[inset_0_-1px_0_var(--t-rule)]',
  tabList: 'flex items-end gap-5',
  tab: 'inline-flex items-center h-10 px-1 border-b-2 t-proseSM cursor-pointer transition-colors',
  tabActive: 'border-[var(--t-ink)] text-[var(--t-ink)] font-medium',
  tabInactive: 'border-transparent text-[var(--t-graphite)] hover:text-[var(--t-ink)]',
  tabBarSpacer: 'flex-1',
  addLayer: 'mb-1.5',
  tabPanel: 'flex-initial min-h-0 overflow-y-auto overflow-x-hidden p-2.5',
  pluginFoot: 'flex-none border-t border-[var(--t-rule)]',

  // ── LayerPanel: LayerMenu ──
  layerMenuItem: `${MENU_ITEM} text-[var(--t-ink)] hover:bg-[var(--t-well)]`,
  layerMenuItemIcon: 'size-3.5 text-[var(--t-pencil)] flex-none',
  layerMenuRemove: `${MENU_ITEM} text-[var(--t-brick)] hover:bg-[var(--t-brick-soft)]`,
  layerMenuRemoveIcon: 'size-3.5 flex-none',

  // ── LayerPanel: geometry swatch (drawn in the layer's own paint) ──
  swatch: 'size-5 flex-none',
  heatmapIcon: 'size-4 m-0.5 rounded-full flex-none',

  // ── LayerPanel: LayerRow ──
  layerRow: 'group relative flex items-center gap-2 pl-1 pr-1 py-1.5 rounded-md border cursor-pointer',
  layerRowActive: 'bg-[var(--t-panel)] border-[var(--t-rule-strong)] shadow-[var(--t-shadow-lift)]',
  layerRowInactive: 'border-transparent hover:bg-[var(--t-well)]',
  layerGrip: 'text-[var(--t-pencil)] cursor-grab opacity-0 group-hover:opacity-100 flex-none',
  layerGripIcon: 'size-3.5',
  layerSwatchHidden: 'opacity-40',
  layerText: 'flex-1 min-w-0',
  layerName: 'block t-proseSM text-[var(--t-ink)] truncate',
  layerNameActive: 'font-medium',
  layerNameHidden: 'text-[var(--t-pencil)]',
  layerMeta: 'block t-metaXS text-[var(--t-pencil)] truncate',
  layerMenuIcon: 'size-3.5',

  // ── LayerPanel: layer list ──
  layerList: 'relative flex flex-col gap-0.5',
  layerListEmpty: 'flex flex-col items-center text-center gap-1 px-3 py-6 rounded-md border border-dashed border-[var(--t-rule-strong)]',
  layerListEmptyIcon: 'size-5 text-[var(--t-pencil)]',
  layerListEmptyTitle: 't-proseSM font-medium text-[var(--t-ink)]',
  layerListEmptyText: 't-proseXS text-[var(--t-graphite)]',
  layerListHint: 't-proseXS text-[var(--t-pencil)] px-1 mt-3',

  // ── DuplicateLayerItem / ZoomToFit: layer-menu items ──
  duplicateItem: `${MENU_ITEM} text-[var(--t-ink)] hover:bg-[var(--t-well)]`,
  zoomToFitItemActive: 'bg-[var(--t-well)]',
  zoomToFitItemInactive: 'hover:bg-[var(--t-well)]',
  zoomToFitItem: `${MENU_ITEM} text-[var(--t-ink)]`,
  menuItemIcon: 'size-3.5 text-[var(--t-pencil)] flex-none',

  // ── PluginPanel ──
  pluginPanel: 'flex flex-col gap-2',
  pluginIntro: 't-proseXS text-[var(--t-graphite)] px-1',
  pluginRow: 'flex items-center gap-2 px-3 py-2.5 bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg',
  pluginIcon: 'size-4 text-[var(--t-pencil)] flex-none',
  pluginName: 'flex-1 min-w-0 t-proseSM text-[var(--t-ink)] truncate',

  // ── PluginSelector ──
  pluginSelect: 'w-full h-8 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseSM text-[var(--t-ink)] outline-none focus:border-[var(--t-ink)] cursor-pointer',
}
