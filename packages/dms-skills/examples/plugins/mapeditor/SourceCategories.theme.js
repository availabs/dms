// Theme for SourceCategories (category list + editor: CategoryItem, CategoryList, CategoryAdder, Input).
// Mounted at theme.mapeditor.sourceCategories by src/plugins/mapeditor/defaultTheme.js.
// v6 (Phase 1B): the category items are v6 tags (controls.py TAG / TAG_SUB), the field is the v6 FIELD.
// Keys ending in `Icon` name icons in the theme's registry (UI.Icon); `*Style` keys name UI.Button styles.
export const sourceCategoriesTheme = {
  // ── CategoryItem ──
  categoryItem: 'min-w-0 inline-flex items-center gap-1 h-6 px-1.5 rounded t-proseXS my-0.5 mr-1',
  categoryItemLabel: 'min-w-0 truncate flex items-center gap-1',
  removeButtonStyle: 'iconInlineDanger',
  removeIcon: 'XMark',
  removeIconClass: 'size-3',

  // ── Spanner / Plus icons ──
  spannerIcon: 'ChevronRight',
  spannerIconClass: 'size-3 text-[var(--t-pencil)]',
  addButtonStyle: 'iconInline',
  addIcon: 'Plus',
  addIconClass: 'size-3.5',

  // ── CategoryList ──
  categoryList: 'flex flex-col py-1',
  categoryListEditing: 'border-b border-[var(--t-rule)]',
  categoryListHeader: 'flex items-center gap-1',
  categoryListHeaderEditing: '',
  // the top category: a v6 TAG (well); its subcategories: TAG_SUB (outlined)
  topCategoryItem: 'bg-[var(--t-well)] text-[var(--t-ink)]',
  addButtonWrapper: 'flex items-center justify-end ml-auto',
  subcategoryList: 'flex flex-wrap ml-3',
  subCategoryItem: 'border border-[var(--t-rule)] text-[var(--t-graphite)]',

  // ── SourceCategories: editor actions ──
  editorActions: 'flex flex-col gap-2 pt-2',
  stopEditingButtonStyle: 'small',

  // ── Input ──
  input: 'w-full h-8 px-2.5 rounded-md border border-[var(--t-rule-strong)] bg-[var(--t-panel)] t-proseSM text-[var(--t-ink)] placeholder:text-[var(--t-pencil)] outline-none focus:border-[var(--t-ink)]',

  // ── CategoryAdder ──
  adder: 'py-1',
  adderInner: 'flex flex-col gap-1',
  adderInputWrapper: '',
  adderHint: 't-proseXS text-[var(--t-pencil)]',
}
