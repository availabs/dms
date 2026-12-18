// Theme for the LayerEditor pane (LayerEditor/index.jsx) and its Style tab's frame (StyleEditor.jsx).
// Design: src/themes/tessera/design_system_v6/pages/mapeditor-editor.html (the right pane).
// Mounted at theme.mapeditor.layerEditor by src/plugins/mapeditor/defaultTheme.js.
export const layerEditorTheme = {
  // ── index.jsx: the pane (floats over the map, as tall as its content) ──
  panel: 'pointer-events-auto flex flex-col min-h-0 max-h-full bg-[var(--t-paper)] border border-[var(--t-rule)] rounded-lg shadow-[var(--t-shadow-lift)] overflow-hidden',
  header: 'flex-none flex items-start gap-2.5 px-4 pt-3 pb-2 border-b border-[var(--t-rule)]',
  headerSwatch: 'mt-0.5 flex-none',
  nameWrapper: 'flex-1 min-w-0',
  nameInput: 'w-full bg-transparent t-proseSM font-medium text-[var(--t-ink)] outline-none border-b border-transparent hover:border-[var(--t-rule)] focus:border-[var(--t-ink)] placeholder:text-[var(--t-pencil)]',
  sourceLine: 'block t-metaMD text-[11px] text-[var(--t-pencil)] truncate mt-0.5',
  menuIcon: 'size-3.5',
  closeIcon: 'size-3.5',

  // ── index.jsx: "Layer is controlled by Plugin" notice ──
  pluginNotice: 'm-4 flex flex-col items-center text-center gap-1 px-4 py-8 rounded-md border border-dashed border-[var(--t-rule-strong)]',
  pluginNoticeTitle: 't-proseSM font-medium text-[var(--t-ink)]',
  pluginNoticeBody: 't-proseXS text-[var(--t-graphite)]',

  // ── index.jsx: the tabs and their panels (scroll inside the pane) ──
  tabsWrapper: 'flex-initial min-h-0 overflow-y-auto',
  pluginFoot: 'flex-none border-t border-[var(--t-rule)]',

  // ── StyleEditor ──
  styleEditor: 'py-2',
  styleEditorInteractive: 'mt-2 py-1 border border-[var(--t-rule)] rounded-md bg-[var(--t-panel)]',
  styleEditorTitle: 'px-4 pt-1 pb-1.5 t-metaXS text-[var(--t-pencil)]',
  styleEditorRow: 'flex flex-wrap',
}
