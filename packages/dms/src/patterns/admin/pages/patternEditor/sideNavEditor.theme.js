import { userMenuEditorTheme } from './userMenuEditor.theme';

// Pattern Editor → Menus → side nav (sideNavEditor.jsx). Same card, row and
// editor look as the user menu editor next to it, so it starts from that theme
// and adds the keys only this editor has. Overridable per site via
// theme.admin.sideNavEditor. Design: design_system_v6/pages/admin-pattern-side-nav.html.
export const sideNavEditorTheme = {
  ...userMenuEditorTheme,

  // look + depth, under the "shows" choice
  lookRow: 'flex flex-wrap items-center gap-x-6 gap-y-3',
  lookField: 'flex items-center gap-3',
  lookSelect: 'w-56',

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
  // preview: the site's own SideNav / TopNav, drawn with the pattern's theme in the chosen look.
  // The transform makes the frame the containing block for the rail's `fixed` column, so the rail
  // sits in the frame instead of over the editor.
  previewFrameSide: 'relative w-full h-[30rem] overflow-hidden rounded-lg border border-[var(--t-rule)] bg-[var(--t-paper)] [transform:translateZ(0)] max-lg:hidden',
  // the top nav's frame scrolls sideways over its full-size, desktop-width drawing
  previewFrameTop: 'relative w-full overflow-x-auto overflow-y-hidden rounded-lg border border-[var(--t-rule)] bg-[var(--t-paper)]',
  previewTopCanvas: 'relative flex-none [transform:translateZ(0)]',
  previewNarrowNote: 'lg:hidden t-proseXS text-[var(--t-pencil)]',
  previewNote: 't-proseXS text-[var(--t-pencil)]',
  // a widget the preview can't draw (not registered on this site, or it failed): its name
  previewWidget: 'inline-flex items-center gap-1.5 t-metaXS text-[var(--t-graphite)] border border-[var(--t-rule)] rounded-full px-2 py-0.5 m-2',
};
