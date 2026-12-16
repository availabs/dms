/**
 * The page shell every design-system page shares: the three scripts in order, and the DMS page shape
 * (Layout > LayoutGroup > section grid > Section) in token-only classes. See spec.js for the data-* markers.
 */
import { GRID } from './spec.js';

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Inline icons, each tagged with its icon-registry name. */
export const ICONS = {
  ChevronDown: '<!-- icon: CaretDown --><svg class="size-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M5.2 7.2a.75.75 0 0 1 1.06 0L10 10.94l3.74-3.74a.75.75 0 1 1 1.06 1.06l-4.27 4.27a.75.75 0 0 1-1.06 0L5.2 8.26a.75.75 0 0 1 0-1.06Z" clip-rule="evenodd"/></svg>',
  ChevronRight: '<!-- icon: CaretRight --><svg class="size-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M7.2 14.8a.75.75 0 0 1 0-1.06L10.94 10 7.2 6.26a.75.75 0 1 1 1.06-1.06l4.27 4.27a.75.75 0 0 1 0 1.06L8.26 14.8a.75.75 0 0 1-1.06 0Z" clip-rule="evenodd"/></svg>',
  Search: '<!-- icon: Search --><svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  Close: '<!-- icon: XMark --><svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  Menu: '<!-- icon: Menu --><svg class="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  Home: '<!-- icon: Home --><svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 11 12 4l9 7v9h-6v-6H9v6H3z"/></svg>',
  Check: '<!-- icon: Check --><svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>',
  Upload: '<!-- icon: Upload --><svg class="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 16V4m0 0-4 4m4-4 4 4M4 16v4h16v-4"/></svg>',
  Trash: '<!-- icon: TrashCan --><svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13"/></svg>',
  Drag: '<!-- icon: Drag --><svg class="size-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg>',
  Moon: '<!-- icon: Moon --><svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/></svg>',
  Pin: '<!-- icon: MapPin --><svg class="size-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7Zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5Z"/></svg>',
};

/**
 * Every page of the scaffold carries this line, and every placeholder (logo, image) a data-wireframe marker: the
 * scaffold is a skeleton of the structure, not a look to recolor. design_check (made_for_brand) fails while any is left.
 */
export const WIREFRAME_BANNER = '<div data-wireframe="banner" class="border-b border-dashed border-line bg-surface-alt px-6 py-2 font-mono text-caption text-ink-muted">'
  + 'WIREFRAME: the structure only, not a look. Redesign this page from DIRECTION.md (its type, color, shapes and signature details), then delete this line.</div>';

/** A grey box standing in for an image the brand has to choose. */
export const imageBox = (cls = 'aspect-video') => `<div data-wireframe="image" class="${cls} grid place-items-center border border-dashed border-ink-muted bg-surface-alt font-mono text-caption text-ink-muted">image</div>`;

/** Shared class strings: one place per role, so a restyle is a find-and-replace. */
export const CLS = {
  card: 'h-full rounded-card border border-line bg-surface p-6 shadow-card',
  h1: 'font-display text-h1',
  h2: 'font-display text-h2',
  h3: 'font-display text-h3',
  eyebrow: 'text-caption uppercase tracking-wide text-ink-muted',
  muted: 'text-ink-muted',
  code: 'font-mono text-small',
  btnPrimary: 'inline-flex items-center gap-2 rounded-control bg-primary px-4 py-2 text-small font-semibold text-on-primary hover:bg-primary-hover',
  btnSecondary: 'inline-flex items-center gap-2 rounded-control border border-line bg-surface px-4 py-2 text-small font-semibold text-ink hover:bg-surface-alt',
  btnPlain: 'inline-flex items-center gap-2 rounded-control px-4 py-2 text-small font-semibold text-primary hover:bg-surface-alt',
  btnDanger: 'inline-flex items-center gap-2 rounded-control bg-danger px-4 py-2 text-small font-semibold text-on-primary',
  input: 'w-full rounded-control border border-line bg-surface px-3 py-2 text-body text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none',
  label: 'block text-small font-semibold text-ink',
  help: 'text-caption text-ink-muted',
  th: 'border-b border-line px-3 py-2 text-left text-small font-semibold text-ink-muted',
  td: 'border-b border-line px-3 py-2 text-small',
  link: 'text-primary underline-offset-2 hover:underline',
};

/** The column span classes for a section of `n` columns out of GRID.size. */
export const span = (n) => (n === GRID.size ? `col-span-${GRID.size}` : `col-span-${GRID.size} md:col-span-${n}`);

/** One Section on the grid: its padding is the gutter, its chrome is the inner box. */
export function section(n, inner, { attrs = '', box = CLS.card } = {}) {
  return `<section data-section data-size="${n}" class="${span(n)} p-3"${attrs ? ` ${attrs}` : ''}>
  <div class="${box}">
${inner}
  </div>
</section>`;
}

/** The `header` LayoutGroup: unboxed, a title band. */
export function headerGroup({ eyebrow, title, lead }) {
  return `<div data-layout-group="header" class="w-full border-b border-line bg-surface">
  <div class="mr-auto w-full max-w-6xl px-8 py-10">
    ${eyebrow ? `<p class="${CLS.eyebrow}">${eyebrow}</p>` : ''}
    <h1 class="mt-1 ${CLS.h1}">${title}</h1>
    ${lead ? `<p class="mt-3 max-w-3xl text-body text-ink-muted">${lead}</p>` : ''}
  </div>
</div>`;
}

/** A `content` LayoutGroup holding sections on the grid; `title` labels the band. */
export function contentGroup(sections, { title, id, tint = false } = {}) {
  return `<div data-layout-group="content" class="w-full py-6${tint ? ' bg-surface-alt' : ''}"${id ? ` id="${id}"` : ''}>
  <div class="mr-auto w-full max-w-6xl px-5">
    ${title ? `<h2 class="px-3 pb-2 ${CLS.h2}">${title}</h2>` : ''}
    <div data-section-grid class="grid grid-cols-${GRID.size} gap-0">
${sections.join('\n')}
    </div>
  </div>
</div>`;
}

/** The `footer` LayoutGroup: ds-nav.js fills in previous / next. */
export function footerGroup() {
  return `<div data-layout-group="footer" class="w-full border-t border-line bg-surface-alt">
  <div class="mr-auto w-full max-w-6xl px-8 py-6">
    <nav data-ds-nav="footer" aria-label="Previous and next page"></nav>
  </div>
</div>`;
}

const logoMark = (name, up) => `<a href="${up}index.html" class="flex items-center gap-2" data-dms="logo">
      <span data-wireframe="logo" class="grid size-8 place-items-center rounded-control border border-dashed border-ink-muted bg-surface-alt font-display text-body text-ink-muted">${esc(String(name).trim().charAt(0).toUpperCase() || 'D')}</span>
      <span class="font-display text-h3 text-ink">${esc(name)}</span>
    </a>`;

/** The TopNav of the design-system pages: the current section's pages (ds-nav.js) and a page counter. */
export function dsTopNav(name, up) {
  return `<header data-dms="topnav" class="sticky top-0 z-20 border-b border-line bg-surface">
  <div class="flex h-16 items-center gap-6 px-6">
    ${logoMark(name, up)}
    <span class="hidden ${CLS.eyebrow} lg:inline">Design system</span>
    <nav data-ds-nav="topnav" aria-label="Pages in this section" class="flex flex-1 items-center gap-1 overflow-x-auto"></nav>
    <span data-ds-nav="counter"></span>
  </div>
</header>`;
}

/** The TopNav of an example page: the product's own navigation (level 1, a level-2 flyout shown open). */
export function productTopNav(name, up, items, active) {
  const links = items.map((t) => (t === active
    ? `<a href="#" data-level="1" data-active class="rounded-control bg-primary/10 px-3 py-2 text-small font-semibold text-primary">${esc(t)}</a>`
    : `<a href="#" data-level="1" class="rounded-control px-3 py-2 text-small text-ink-muted hover:bg-surface-alt hover:text-ink">${esc(t)}</a>`)).join('\n      ');
  return `<header data-dms="topnav" class="sticky top-0 z-20 border-b border-line bg-surface">
  <div class="flex h-16 items-center gap-6 px-6">
    ${logoMark(name, up)}
    <nav aria-label="Site" class="hidden flex-1 items-center gap-1 md:flex">
      ${links}
    </nav>
    <a href="#" class="ml-auto shrink-0 whitespace-nowrap ${CLS.btnPrimary} md:ml-0">Sign in</a>
    <button class="rounded-control p-2 text-ink md:hidden" aria-label="Open menu">${ICONS.Menu}</button>
  </div>
</header>`;
}

/** The SideNav of the design-system pages: every section, the current one open (ds-nav.js). */
export function dsSideNav() {
  return `<aside data-dms="sidenav" class="hidden w-64 shrink-0 border-r border-line bg-surface-alt md:block">
  <nav data-ds-nav="sidenav" aria-label="Design system" class="sticky top-16 space-y-1 p-4"></nav>
</aside>`;
}

/**
 * A whole page. layout: 'app' (TopNav + SideNav), 'default' (TopNav only) or 'bare'. up: '' at the root, '../' in a
 * folder. topnav/sidenav: markup (defaults: the design-system chrome). entry: also loads the bridge (index.html).
 */
export function page({ name, title, up = '../', layout = 'app', topnav, sidenav, body, entry = false }) {
  const top = layout === 'bare' ? '' : (topnav ?? dsTopNav(name, up));
  const side = layout === 'app' ? (sidenav ?? dsSideNav()) : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${esc(name)}</title>
<!-- 1. the brand's tokens (the one @theme block)  2. Tailwind's in-browser compiler, from the site  3. ds-nav.js, last in <body> -->
<script src="${up}tokens.js"></script>
<script src="/_app/_dms/tailwind.js"></script>
${entry ? '<script src="/_app/_dms/bridge.js"></script>\n' : ''}<link rel="stylesheet" href="${up}_shared.css">
</head>
<body class="bg-surface font-body text-body text-ink">
${WIREFRAME_BANNER}
<!-- Layout "${layout}": outerWrapper > wrapper > wrapper2 (TopNav) > wrapper3 (SideNav) > childWrapper (LayoutGroups) -->
<div data-layout="${layout}" class="min-h-screen bg-surface">
<div class="flex min-h-screen flex-col">
<div class="flex flex-1 flex-col">
${top}
<div class="flex flex-1">
${side}
<main class="min-w-0 flex-1">
${body}
${footerGroup()}
</main>
</div>
</div>
</div>
</div>
<script src="${up}ds-nav.js"></script>
</body>
</html>
`;
}
