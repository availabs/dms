// Theme for the editor bar (SymbologyControl: the open map's name, unsaved state and actions) and the dialogs it
// opens (CreateSymbologyMenu, SaveChangesMenu, SymbologyControlMenu, Map details).
// Design: src/themes/tessera/design_system_v6/pages/mapeditor-editor.html (the 32px bar) + -dialogs.html.
// Mounted at theme.mapeditor.symbologyControl by src/plugins/mapeditor/defaultTheme.js.
const FIELD = 'w-full h-8 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseSM text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] outline-none focus:border-[var(--t-ink)]';
const LABEL = 'block t-metaXS text-[var(--t-pencil)] mb-1.5';
const DIALOG_TITLE = 't-displaySM text-[var(--t-ink)]';
const DIALOG_TEXT = 't-proseSM text-[var(--t-graphite)]';

export const symbologyControlTheme = {
  // ── the editor bar (32px) ──
  bar: 'relative z-30 h-8 flex-none flex items-center gap-1 pl-1.5 pr-1.5 border-b border-[var(--t-rule)] bg-[var(--t-paper)] min-w-0 pointer-events-auto',
  mapsLink: 'inline-flex items-center justify-center size-7 rounded-md text-[var(--t-cobalt)] hover:bg-[var(--t-well)] flex-none',
  mapsIcon: 'size-4',
  separator: 't-metaMD text-[var(--t-pencil)] flex-none',
  nameButton: 'min-w-0 h-7 inline-flex items-center gap-1.5 px-1.5 rounded t-proseSM font-medium text-[var(--t-ink)] hover:bg-[var(--t-well)] cursor-pointer',
  nameText: 'truncate',
  namePlaceholder: 'truncate text-[var(--t-graphite)] font-normal',
  nameIcon: 'size-3 text-[var(--t-pencil)] flex-none',
  unsaved: 'inline-flex items-center gap-1.5 h-[18px] px-1.5 rounded t-metaXS bg-[var(--t-amber-soft)] text-[var(--t-amber)] flex-none',
  unsavedDot: 'size-1.5 rounded-full bg-[var(--t-amber)]',
  viewOnly: 'inline-flex items-center gap-1 h-[18px] px-1.5 rounded t-metaXS bg-[var(--t-well)] text-[var(--t-graphite)] flex-none',
  viewOnlyIcon: 'size-3',
  spacer: 'flex-1',
  divider: 'w-px h-4 bg-[var(--t-rule)] mx-1 flex-none',
  iconLink: 'inline-flex items-center justify-center size-7 rounded-md text-[var(--t-pencil)] hover:text-[var(--t-ink)] hover:bg-[var(--t-well)] flex-none',
  actionIcon: 'size-4',
  menuTrigger: 'inline-flex flex-none',

  // ── save: the split button + its menu ──
  saveGroup: 'inline-flex items-center gap-px flex-none',
  saveMenu: 'w-72 bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg shadow-[var(--t-shadow-drag)]',
  saveMenuHeader: 'flex items-center gap-2 px-3 py-2.5 border-b border-[var(--t-rule)]',
  saveMenuDotUnsaved: 'size-2 rounded-full bg-[var(--t-amber)] flex-none',
  saveMenuDotClean: 'size-2 rounded-full bg-[var(--t-rule-strong)] flex-none',
  saveMenuTitle: 't-proseSM font-medium text-[var(--t-ink)] flex-1',
  saveMenuBody: 'p-3 flex flex-col gap-2.5',
  saveAsRow: 'flex gap-2',
  saveAsInput: `${FIELD} flex-1 min-w-0`,
  discardConfirm: 'flex items-center gap-2 t-proseXS text-[var(--t-brick)]',
  saveChevron: 'size-3',
  thumbnailWarning: 'inline-flex items-center gap-1 h-[18px] px-1.5 rounded t-metaXS bg-[var(--t-brick-soft)] text-[var(--t-brick)] flex-none mr-1',
  thumbnailWarningIcon: 'size-3',
  saveMenuWarning: 'mx-3 mt-3 px-2.5 py-2 rounded-md bg-[var(--t-brick-soft)] t-proseXS text-[var(--t-brick)]',

  // ── Map details dialog ──
  detailsTitle: `${DIALOG_TITLE} truncate text-left`,
  detailsTabs: 'flex items-end gap-5 mt-2 justify-start shadow-[inset_0_-1px_0_var(--t-rule)]',
  detailsTab: 'inline-flex items-center gap-1.5 h-10 px-1 border-b-2 t-proseSM cursor-pointer transition-colors',
  detailsTabActive: 'border-[var(--t-ink)] text-[var(--t-ink)] font-medium',
  detailsTabInactive: 'border-transparent text-[var(--t-graphite)] hover:text-[var(--t-ink)]',
  detailsTabIcon: 'size-3.5',
  detailsBody: 'flex flex-col gap-3 mt-4 text-left',
  fieldLabel: LABEL,
  field: FIELD,
  textarea: 'w-full px-2.5 py-2 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseSM text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] outline-none focus:border-[var(--t-ink)] resize-y min-h-[5rem]',
  detailsNote: 't-proseXS text-[var(--t-pencil)]',
  // categories (MapCategoriesEditor — the datasets category editor's look)
  categoriesBox: 'flex flex-col gap-2 p-2.5 border border-[var(--t-rule)] rounded-md bg-[var(--t-panel)]',
  categoryPath: 'flex flex-wrap items-center gap-1.5',
  categoryTag: 'inline-flex items-center gap-1 h-6 px-1.5 rounded bg-[var(--t-well)] t-proseXS text-[var(--t-ink)]',
  categoryTagSub: 'inline-flex items-center gap-1 h-6 px-1.5 rounded border border-[var(--t-rule)] t-proseXS text-[var(--t-graphite)]',
  categoryTagRemove: 'inline-flex items-center justify-center size-4 rounded-sm text-[var(--t-pencil)] hover:text-[var(--t-brick)] cursor-pointer',
  categoryTagRemoveIcon: 'size-3',
  categorySubInput: 'w-28 h-6 px-1.5 rounded border border-dashed border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseXS text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] outline-none focus:border-[var(--t-ink)]',
  categoryNewInput: 'w-full h-7 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseXS text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] outline-none focus:border-[var(--t-ink)]',
  categoriesEmpty: 't-proseXS text-[var(--t-pencil)]',
  thumbnailFrame: 'relative w-full aspect-[16/10] overflow-hidden rounded-md border border-[var(--t-rule)] bg-[var(--t-well)] mb-1.5',
  thumbnailImage: 'absolute inset-0 w-full h-full object-cover',
  // the default blank image is drawn light: muted in dark mode so it doesn't glare (as on the Maps List)
  thumbnailBlankImage: 'absolute inset-0 w-full h-full object-cover dark:invert dark:opacity-80',
  thumbnailActions: 'flex flex-wrap items-center gap-x-4 gap-y-1 mt-2',
  thumbnailError: 't-proseXS text-[var(--t-brick)] mt-1.5',
  dialogFooter: 'flex justify-end gap-2 mt-5 pt-4 border-t border-[var(--t-rule)]',

  // ── CreateSymbologyMenu: the new-map dialog ──
  createTitle: DIALOG_TITLE,
  createText: `${DIALOG_TEXT} mt-1`,
  createBody: 'mt-4',
  createInput: FIELD,

  // ── SymbologyControlMenu: the delete dialog ──
  deleteHeader: 'flex items-start gap-3',
  deleteIconWrapper: 'size-9 rounded-full bg-[var(--t-brick-soft)] text-[var(--t-brick)] flex items-center justify-center flex-none',
  deleteIcon: 'size-4',
  deleteTitle: DIALOG_TITLE,
  deleteMessage: `${DIALOG_TEXT} mt-1`,
}
