// Theme for the two plugin panels: ExternalPluginPanel (under the LayerManager; also rendered by the page
// pattern's Map section) and InternalPluginPanel (under the LayerEditor).
// Mounted at theme.mapeditor.pluginPanels by src/plugins/mapeditor/defaultTheme.js.
//
// v6 (mapeditor-editor.html, `external_panel` / `internal_panel`): in the editor each panel is a section at the
// FOOT of the pane it sits under, so the frame keys are neutral (no width, background, shadow or max-height of
// their own) — the pane supplies those. The Map section renders the external panel on its own over the map, so it
// gets the `section*` keys: a plain paper card.
export const pluginPanelsTheme = {
  // ── panel frame: in the editor (inside a pane) ──
  outer: 'pointer-events-auto',
  externalPanel: 'flex-none border-t border-[var(--t-rule)] px-4 py-3',
  internalPanel: 'flex-none border-t border-[var(--t-rule)] px-4 py-3',
  // ── panel frame: the page pattern's Map section (ExternalPluginPanel under MapContext) ──
  sectionOuter: 'p-4',
  sectionPanel: 'w-[340px] max-h-[calc(100vh_-_111px)] overflow-y-auto bg-[var(--t-paper)] border border-[var(--t-rule)] rounded-lg shadow-[var(--t-shadow-lift)] pointer-events-auto px-4 py-3',

  // ── eyebrow: "<plugin> · plugin" (one plugin) or "plugins" (with tabs) ──
  eyebrow: 't-metaXS text-[var(--t-pencil)] mb-2',

  // ── plugin tabs: only when there's more than one plugin ──
  tabList: 'flex items-end gap-4 mb-2 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_var(--t-rule)]',
  tab: 'inline-flex flex-none items-center h-7 px-0.5 border-b-2 t-proseXS cursor-pointer transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--t-ink)]',
  tabActive: 'border-[var(--t-ink)] text-[var(--t-ink)] font-medium',
  tabInactive: 'border-transparent text-[var(--t-graphite)] hover:text-[var(--t-ink)]',

  // ── the controls ──
  controls: 'flex flex-col gap-1',
  // one plugin control row: label | control (the wrappers render the two cells)
  externalControlRow: 'grid grid-cols-[92px_minmax(0,1fr)] items-center gap-x-3 min-h-8',
  internalControlRow: 'grid grid-cols-[92px_minmax(0,1fr)] items-center gap-x-3 min-h-8',
}
