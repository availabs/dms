// Theme for the map editor's shell (MapEditor/index.jsx) and the map's
// hover card (components/SymbologyViewLayer.jsx, HoverComp — its frame comes from the library map theme,
// `useMapTheme().hover.*`; these are the editor's own additions on top).
// Mounted at theme.mapeditor.editor by src/plugins/mapeditor/defaultTheme.js.
export const editorTheme = {
  // ── MapEditor/index.jsx: the surface (bar + map) and the panes floating over the map ──
  // (design: mapeditor-editor.html — panes only as tall as their content, capped at the map's height; the right
  // pane stops 4.5rem short of the bottom so the map's own controls in the bottom-right corner stay reachable)
  // inside the site Layout: the width beside the side nav, the full viewport height (the Layout's wrappers set only a
  // min-height, so the surface keeps its own)
  surface: 'w-full h-svh flex flex-col bg-[var(--t-well)]',
  mapArea: 'relative flex-1 min-h-0',
  columnsOverlay: 'absolute inset-3 flex items-start gap-3 pointer-events-none',
  leftColumn: 'w-72 max-h-full flex flex-col min-h-0',
  columnsSpacer: 'flex-1',
  rightColumn: 'w-[360px] max-h-[calc(100%-3.75rem)] flex flex-col min-h-0',
  // someone without Edit on the map: a card over the map instead of the panes
  noEditOverlay: 'absolute top-3 left-3 pointer-events-none',
  noEditCard: 'pointer-events-auto w-80 p-4 bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg shadow-[var(--t-shadow-lift)]',
  noEditTitle: 't-proseSM font-medium text-[var(--t-ink)]',
  noEditText: 't-proseXS text-[var(--t-graphite)] mt-1',
  noEditLink: 'inline-flex items-center h-8 px-3 mt-3 rounded-md border border-[var(--t-rule)] bg-[var(--t-panel)] t-proseSM text-[var(--t-ink)] hover:border-[var(--t-rule-strong)]',

  // (the view route, MapViewer.jsx, takes its classes from components/MapView/MapView.theme.js)

  // ── SymbologyViewLayer.jsx: HoverComp ──
  // The !-classes stand in for what were inline styles, so they still win over the map theme's hover classes.
  hoverPanel: '!w-[300px] !min-w-[300px] !max-w-[300px]',
  // 2 = HOVER_GRID_COLUMNS in SymbologyViewLayer.jsx; change both together.
  hoverGrid: 'grid gap-1 !grid-cols-[repeat(2,minmax(0,1fr))] !auto-rows-[minmax(0,auto)]',
  hoverRow: '!grid w-full items-start gap-x-3 !grid-cols-[minmax(0,1fr)_minmax(0,auto)]',
  hoverLabel: '!block !min-w-0 !flex-none truncate',
  hoverValue: '!block !min-w-0 !flex-none whitespace-nowrap',
  hoverPaddingReset: '!p-0',
  hoverTitleCase: 'capitalize',
  // a hover column's justify setting → layout classes (header / value)
  hoverJustifyLayout: {
    left: 'justify-start text-left',
    right: 'justify-end text-right',
    center: 'justify-center text-center',
    full: { header: 'justify-start text-left', value: 'justify-end text-right' },
  },
  // a hover column's header case setting → classes
  hoverCase: {
    '': '',
    capitalize: 'capitalize',
    uppercase: 'uppercase',
    lowercase: 'lowercase',
  },
}
