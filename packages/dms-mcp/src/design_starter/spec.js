/**
 * The design system's file contract and the markers the starter writes and design_check reads.
 * Task: dms planning/tasks/completed/agent-design-systems-full-method.md ("The design system's files").
 *
 * Markers (HTML attributes; design_check and theme_check read them, so keep them when restyling). The same table is
 * in skills/designing-a-dms-design-system.md §8.0.8 ("Markers").
 *   data-layout="<variant>"           the Layout's outer element (outerWrapper): app, default, bare
 *   data-layout-group="<variant>"     each band's wrapper1: header, content, footer, auth, ...
 *   data-section-grid                 each section grid container (grid grid-cols-<size> gap-0)
 *   data-section data-size="<size>"   each section; class col-span-12 md:col-span-<size> (col-span-12 alone for 12)
 *   data-primitive="<theme key>"      the section showing a primitive in components.html (button, sidenav, dataCard, ...)
 *   data-level="1|2|3"                each item of a TopNav / SideNav demo; data-active on the active ones;
 *   data-active, data-indicator       data-indicator on the expand / submenu icon. Demos never use aria-current:
 *                                     only ds-nav.js marks the current page, aria-current="page", on one link
 *   data-layout-variant="<name>"      a Layout sample in layouts.html; data-group-variant="<name>" a LayoutGroup sample
 *   data-wrapper-table, data-section-width   the two tables layouts.html must carry
 *   data-grid data-grid-size="12" data-grid-spans="12 9 8 6 4 3"   the grid spec in grid.html
 *   data-ds-nav="topnav|sidenav|counter|footer"   slots ds-nav.js fills from its page list
 */

/** Every file a design system must have (pages/ needs at least one .html besides). */
export const CONTRACT_FILES = [
  'index.html',
  'README.md',
  'tokens.js',
  '_shared.css',
  'ds-nav.js',
  'design-system/theme.html',
  'design-system/layouts.html',
  'design-system/grid.html',
  'design-system/components.html',
  'design-system/patterns.html',
];

/** The page list ds-nav.js starts with (its SECTIONS: label, dir, pages [{ f, t }]; a section opens on its first page). */
export const NAV_SECTIONS = [
  { label: 'Overview', dir: '', pages: [{ f: 'index.html', t: 'Overview' }] },
  {
    label: 'Design system', dir: 'design-system', pages: [
      { f: 'theme.html', t: 'Theme: tokens' },
      { f: 'layouts.html', t: 'Layouts: page chrome' },
      { f: 'grid.html', t: 'Grid: section columns' },
      { f: 'components.html', t: 'Components' },
      { f: 'patterns.html', t: 'Patterns' },
    ],
  },
  { label: 'Example pages', dir: 'pages', pages: [{ f: 'home.html', t: 'Home' }] },
];

/**
 * Every primitive components.html must show, by the theme key that skins it (the value data-primitive carries), with
 * its component name. The list is skills/designing-a-dms-design-system.md §7.5's.
 */
export const PRIMITIVES = [
  // navigation
  { key: 'topnav', name: 'TopNav', group: 'Navigation' },
  { key: 'sidenav', name: 'SideNav', group: 'Navigation' },
  { key: 'logo', name: 'Logo', group: 'Navigation' },
  { key: 'navigableMenu', name: 'NavigableMenu', group: 'Navigation' },
  // forms and actions
  { key: 'button', name: 'Button', group: 'Forms' },
  { key: 'input', name: 'Input', group: 'Forms' },
  { key: 'textarea', name: 'Textarea', group: 'Forms' },
  { key: 'multiselect', name: 'MultiSelect and Select', group: 'Forms' },
  { key: 'buttonSelect', name: 'ButtonSelect', group: 'Forms' },
  { key: 'switch', name: 'Switch', group: 'Forms' },
  { key: 'tabs', name: 'Tabs', group: 'Forms' },
  { key: 'field', name: 'FieldSet', group: 'Forms' },
  { key: 'fieldLabel', name: 'FieldLabel', group: 'Forms' },
  { key: 'label', name: 'Label', group: 'Forms' },
  // overlays
  { key: 'dialog', name: 'Dialog', group: 'Overlays' },
  { key: 'modal', name: 'Modal', group: 'Overlays' },
  { key: 'drawer', name: 'Drawer', group: 'Overlays' },
  { key: 'deleteModal', name: 'DeleteModal', group: 'Overlays' },
  // containers and atoms
  { key: 'dataCard', name: 'Card', group: 'Containers' },
  { key: 'pill', name: 'Pill', group: 'Containers' },
  { key: 'icon', name: 'Icon', group: 'Containers' },
  { key: 'table', name: 'Table and Pagination', group: 'Containers' },
  { key: 'attribution', name: 'Attribution', group: 'Containers' },
  // rich content and data
  { key: 'lexical', name: 'Rich text (Lexical)', group: 'Rich content' },
  { key: 'avlGraph', name: 'Graph', group: 'Rich content' },
  { key: 'map', name: 'Map', group: 'Rich content' },
  { key: 'filters', name: 'Filters', group: 'Rich content' },
];

/** Primitives the starter also shows (marked the same way) that design_check doesn't require. */
export const EXTRA_PRIMITIVES = [
  { key: 'nestable', name: 'DraggableNav' },
  { key: 'fileInput', name: 'FileInput' },
  { key: 'colorPicker', name: 'ColorPicker' },
  { key: 'themeToggle', name: 'ThemeToggle' },
];

/** The section grid the starter documents in grid.html and uses on every page. */
export const GRID = { size: 12, spans: [12, 9, 8, 6, 4, 3] };

/** The scripts every page loads, in this order (tokens.js and ds-nav.js by relative path). */
export const SCRIPT_ORDER = ['tokens.js', '/_app/_dms/tailwind.js', 'ds-nav.js'];
