import { userMenuEditorTheme } from './userMenuEditor.theme';

// Pattern Editor → Menus → side nav (sideNavEditor.jsx). Same card, row and
// editor look as the user menu editor next to it, so it starts from that theme
// and adds the keys only this editor has. Overridable per site via
// theme.admin.sideNavEditor. Design: design_system_v6/pages/admin-pattern-side-nav.html.
export const sideNavEditorTheme = {
  ...userMenuEditorTheme,

  warnNotice: 'flex items-start gap-2 bg-[var(--t-amber-soft)] border border-[var(--t-rule)] rounded-md p-3 t-proseXS text-[var(--t-ink)]',
  warnNoticeIcon: 'size-4 text-[var(--t-amber)] flex-none mt-0.5',
  noticeLink: 'underline underline-offset-2 hover:text-[var(--t-ink)]',

  // rows
  childRowHead: 'flex items-center gap-3 pl-10 pr-4 py-2.5 cursor-pointer',
  childTick: 'w-3 h-px bg-[var(--t-rule-strong)] flex-none -ml-1',
  headingTile: 'size-7 flex-none flex items-center justify-center text-[var(--t-pencil)]',
  headingName: 'block t-metaXS text-[var(--t-graphite)] truncate',
  noIconDot: 'size-1.5 rounded-full bg-[var(--t-rule-strong)]',
  kindNote: 'hidden sm:inline-flex t-metaXS text-[var(--t-pencil)]',
  pageSelect: 'w-full max-w-md',
  pathInput: 'mt-2',
  parentSelect: 'w-full max-w-xs',
  noIcon: 't-metaXS text-[var(--t-pencil)]',

  // primary (read-only page tree)
  treeRow: 'flex items-center gap-3 px-4 py-2',
  treeChildRow: 'flex items-center gap-3 pl-12 pr-4 py-2',
  treeTick: 'w-4 h-px bg-[var(--t-rule-strong)] flex-none',
  notInNav: 'border-t border-[var(--t-rule)] bg-[var(--t-well)] rounded-b-lg px-4 py-3 flex items-start gap-2 t-proseXS text-[var(--t-pencil)]',
  notInNavIcon: 'size-3.5 text-[var(--t-pencil)] flex-none mt-0.5',

  // widgets: the nav's two slots, under the links (or on their own, "widgets only")
  widgetsCard: 'mt-4 bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg',
  widgetsCardSolo: 'bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg',
  slotBlock: 'px-4 py-3 border-b border-[var(--t-rule)] last:border-b-0',
  slotHead: 'flex items-center gap-2 pb-2',
  slotLabel: 't-metaXS text-[var(--t-pencil)]',
  slotAdd: 'w-48',
  slotEmpty: 't-proseXS text-[var(--t-pencil)]',
  slotList: 'flex flex-col gap-1.5',
  widgetRow: 'border border-[var(--t-rule)] rounded-md hover:bg-[var(--t-well)]',
  widgetRowOpen: 'border border-[var(--t-rule)] rounded-md bg-[var(--t-well)]',
  widgetRowHead: 'flex items-center gap-3 px-3 py-2 cursor-pointer',
  widgetEditor: 'px-3 pb-3 pt-1 flex flex-col gap-4',

  // preview: a side nav rail, with the v6 sidenav look (page-view.html)
  previewRail: 'w-60 max-w-full bg-[var(--t-paper)] border border-[var(--t-rule)] rounded-lg flex flex-col overflow-hidden',
  previewRailHead: 'h-12 flex items-center gap-2 px-4 border-b border-[var(--t-rule)] t-proseSM font-medium text-[var(--t-ink)]',
  previewRailHeadIcon: 'size-5 text-[var(--t-cobalt)]',
  previewRailNav: 'py-3 px-3 flex flex-col gap-0.5 min-h-48',
  previewRailEmpty: 't-proseXS text-[var(--t-pencil)] px-2',
  previewRailHeading: 't-metaXS text-[var(--t-pencil)] px-2 pt-3 pb-1',
  previewRailLink: 'flex items-center gap-2.5 px-2 py-1.5 rounded-md t-proseSM text-[var(--t-graphite)]',
  previewRailIcon: 'size-4 flex-none',
  previewRailIconBlank: 'w-4 flex-none',
  previewRailName: 'flex-1 truncate',
  previewRailSub: 'ml-4 border-l border-[var(--t-rule)] my-1',
  previewRailSubLink: 'block pl-4 py-1 t-proseSM text-[var(--t-graphite)] truncate',
  previewNote: 't-proseXS text-[var(--t-pencil)]',
  previewRailFoot: 'min-h-10 flex items-center px-4 py-2 border-t border-[var(--t-rule)]',
  // preview: a widget in a slot (the logo draws as the brand mark + the pattern's name)
  previewLogo: 'inline-flex items-center gap-2 t-proseSM font-medium text-[var(--t-ink)]',
  previewWidget: 'inline-flex items-center gap-1.5 t-metaXS text-[var(--t-graphite)] border border-[var(--t-rule)] rounded-full px-2 py-0.5',
  previewBarEnd: 'flex items-center gap-2 flex-none mr-2',
  previewBarEndRight: 'flex items-center gap-2 flex-none ml-auto',
  // preview: the top nav's bar, with the first link that has sub-links shown open
  previewBar: 'w-full max-w-xl bg-[var(--t-paper)] border border-[var(--t-rule)] rounded-lg',
  previewBarRow: 'min-h-12 flex flex-wrap items-center gap-1 px-3 py-2 border-b border-[var(--t-rule)]',
  previewBarHeading: 'font-mono text-[11px] uppercase tracking-[0.08em] text-[var(--t-pencil)] px-2',
  previewBarLink: 'inline-flex items-center gap-1.5 px-2 py-1 rounded-md t-proseSM text-[var(--t-graphite)]',
  previewBarLinkOpen: 'inline-flex items-center gap-1.5 px-2 py-1 rounded-md t-proseSM bg-[var(--t-well)] text-[var(--t-ink)]',
  previewBarDropWrap: 'p-3',
  previewBarDrop: 'w-48 bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-md shadow-[var(--t-shadow-lift)] p-1',
  previewBarDropLink: 'px-2 py-1.5 rounded t-proseSM text-[var(--t-graphite)]',
};
