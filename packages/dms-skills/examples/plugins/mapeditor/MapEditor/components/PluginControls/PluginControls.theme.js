// Theme for the map plugins' control widgets (PluginControls.jsx) and the rows that wrap them
// (PluginControlWrappers.jsx). Shared by the editor's plugin panels and the page pattern's Map section.
// Mounted at theme.mapeditor.pluginControls by src/plugins/mapeditor/defaultTheme.js.
//
// v6 (mapeditor-editor.html `internal_panel`, controls.py FIELD / SELECT_T / TAG / RADIO): a label | control row,
// the label an inline field label, the control a 32px field. Popover controls open the editor's popover card.
const FIELD = 'w-full h-8 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseSM text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] hover:border-[var(--t-graphite)] outline-none focus:border-[var(--t-ink)] transition-colors'

export const pluginControlsTheme = {
  // ── PluginControlWrappers: StyledControl (the cell a row's controls sit in; the field draws itself) ──
  styledControl: 'flex w-full min-w-0 items-center gap-2',

  // ── PluginControlWrappers: PopoverControl trigger (SELECT_T: a field that opens the popover) ──
  popoverTrigger: 'w-full min-w-0 h-8 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseSM text-[var(--t-ink)] flex items-center gap-2 text-left cursor-pointer hover:border-[var(--t-graphite)] transition-colors',
  popoverTriggerValues: 'flex flex-1 min-w-0 items-center gap-1',
  popoverTriggerSwatch: 'size-4 flex-none rounded-sm border border-[var(--t-rule-strong)]',
  popoverTriggerValue: 'truncate',
  popoverTriggerValueText: 't-metaMD',
  popoverTriggerSeparator: 'text-[var(--t-pencil)]',
  popoverTriggerCaretWrapper: 'flex flex-none items-center',
  popoverTriggerCaret: 'w-3.5 h-3.5 text-[var(--t-pencil)]',

  // ── PluginControlWrappers: PopoverControl panel (the editor's style popover) ──
  popoverPanel: 'w-72 bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg shadow-[var(--t-shadow-drag)]',
  popoverHeader: 'flex items-center gap-2 px-3 py-2 border-b border-[var(--t-rule)]',
  popoverTitle: 'flex-1 min-w-0 truncate t-proseSM font-medium text-[var(--t-ink)]',
  popoverCloseIcon: 'w-3.5 h-3.5',
  popoverBody: 'relative p-3 flex flex-col gap-3',

  // ── PluginControlWrappers: inline / popover / full-width rows (cells of the panel's label | control grid) ──
  inlineLabel: 't-metaXS text-[var(--t-pencil)] min-w-0 break-words',
  popoverLabel: 't-metaXS text-[var(--t-pencil)] min-w-0 break-words',
  controlCell: 'min-w-0 flex items-center',
  fullWidthCell: 'col-span-2 min-w-0 flex items-center',

  // ── PluginControls: shared field layout ──
  fieldLabel: 'flex w-full min-w-0',
  fieldRow: 'flex w-full min-w-0 items-center',
  fieldColumn: 'flex flex-col w-full min-w-0 gap-1.5',

  // ── PluginControls: SelectControl / InputControl / RadioControl ──
  select: `${FIELD} cursor-pointer capitalize`,
  input: FIELD,
  radioRow: 'flex w-full min-w-0 flex-wrap items-center gap-x-4 gap-y-1 min-h-8',
  radioOption: 'inline-flex items-center gap-1.5',
  radioLabel: 't-proseSM text-[var(--t-ink)] cursor-pointer',
  radioInput: 'size-4 accent-[var(--t-ink)] cursor-pointer',

  // ── PluginControls: MultiSelectControl (chosen values as v6 tags) ──
  multiSelectTokens: 'flex flex-wrap gap-1',
  multiSelectToken: 'inline-flex items-center gap-1 h-6 pl-1.5 pr-1 rounded bg-[var(--t-well)] t-proseXS text-[var(--t-ink)]',
  multiSelectTokenRemove: 'inline-flex items-center justify-center size-4 rounded-sm text-[var(--t-pencil)] hover:text-[var(--t-ink)] cursor-pointer',
  multiSelectTokenRemoveIcon: 'w-3 h-3',
  multiSelectSelect: `${FIELD} cursor-pointer capitalize`,

  // ── PluginControls: ToggleControl (the library Switch) ──
  toggleRow: 'flex items-center min-h-8',
}
