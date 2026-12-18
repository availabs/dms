// Theme for SourceLayout (SourcesLayout wrapper, Header, DataManagerHeader, Breadcrumbs).
// Mounted at theme.mapeditor.sourceLayout by src/plugins/mapeditor/defaultTheme.js.
// v6 (Phase 1B): on the v6 tokens; the wrapper is transparent so the dialogs' panel shows through.
// Keys ending in `Icon` name icons in the theme's registry (UI.Icon).
export const sourceLayoutTheme = {
  // ── SourcesLayout ──
  container: 'w-full h-full',
  innerConstrained: 'w-full',
  inner: 'h-full flex flex-col',
  breadcrumbsWrapper: '',
  content: 'flex-1 flex flex-col min-w-0',

  // ── Header ──
  header: 'pt-[2px]',
  headerMenu: 'h-full z-50 text-[var(--t-ink)] group',
  headerButton: 'px-2 flex items-center gap-1.5',
  headerTitle: 't-proseSM font-medium text-[var(--t-ink)]',
  headerCaretIcon: 'ChevronDown',
  headerCaret: 'size-4 text-[var(--t-pencil)]',

  // ── DataManagerHeader ──
  dataManagerHeader: 'pt-[2px]',
  dataManagerHeaderMenu: 'h-full text-[var(--t-ink)] group',
  dataManagerHeaderButton: 'px-2 flex items-center gap-1.5',
  dataManagerHeaderTitle: 't-proseSM font-medium text-[var(--t-ink)]',
  dataManagerHeaderCaret: 'size-4 text-[var(--t-pencil)]',

  // ── Breadcrumbs ──
  breadcrumbNav: 'border-b border-[var(--t-rule)] flex',
  breadcrumbListFull: 'w-full',
  breadcrumbListConstrained: 'max-w-screen-xl w-full mx-auto',
  breadcrumbList: 'px-4 py-2 flex items-center gap-2 sm:px-6 lg:px-8',
  breadcrumbItem: 'flex',
  breadcrumbItemInner: 'flex items-center gap-2',
  breadcrumbHomeLink: 'text-[var(--t-pencil)] hover:text-[var(--t-ink)]',
  breadcrumbHomeIcon: 'Database',
  breadcrumbHomeIconClass: 'flex-shrink-0 size-4',
  srOnly: 'sr-only',
  breadcrumbSeparatorIcon: 'ChevronRight',
  breadcrumbSeparator: 'flex-shrink-0 size-3.5 text-[var(--t-rule-strong)]',
  breadcrumbLink: 't-proseSM text-[var(--t-graphite)] hover:text-[var(--t-ink)]',
}
