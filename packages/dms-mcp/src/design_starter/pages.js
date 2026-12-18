/** The pages of a new design system other than components.html (./components.js). */
import { CLS, ICONS, esc, page, section, headerGroup, contentGroup, productTopNav, imageBox } from './chrome.js';
import { GRID, NAV_SECTIONS } from './spec.js';

const SWATCHES = [
  ['primary', 'bg-primary', 'the main action color'], ['primary-hover', 'bg-primary-hover', 'primary, hovered or pressed'],
  ['on-primary', 'bg-on-primary', 'text on primary and status colors'], ['accent', 'bg-accent', 'labels, highlights'],
  ['surface', 'bg-surface', 'the page background'], ['surface-alt', 'bg-surface-alt', 'bands, table heads, side nav'],
  ['ink', 'bg-ink', 'body text'], ['ink-muted', 'bg-ink-muted', 'secondary text'], ['line', 'bg-line', 'borders and rules'],
  ['success', 'bg-success', 'status: done'], ['warning', 'bg-warning', 'status: needs a look'], ['danger', 'bg-danger', 'status: destructive'],
];
const TYPE = [
  ['display', 'font-display text-display', 'Hero titles'], ['h1', 'font-display text-h1', 'Page titles'],
  ['h2', 'font-display text-h2', 'Section titles'], ['h3', 'font-display text-h3', 'Card titles'],
  ['body', 'font-body text-body', 'Paragraphs and controls'], ['small', 'font-body text-small', 'Table cells, nav items, buttons'],
  ['caption', 'font-body text-caption uppercase tracking-wide', 'Eyebrows and labels'], ['mono', 'font-mono text-small', 'Figures and code'],
];
const SPACING = [1, 2, 3, 4, 6, 8, 12, 16];
const WIDTH = { 1: 'w-1', 2: 'w-2', 3: 'w-3', 4: 'w-4', 6: 'w-6', 8: 'w-8', 12: 'w-12', 16: 'w-16' };

const table = (head, rows, attrs = '') => `<div class="overflow-x-auto"${attrs ? ` ${attrs}` : ''}>
<table class="w-full border-collapse">
  <thead class="bg-surface-alt"><tr>${head.map((h) => `<th class="${CLS.th}">${h}</th>`).join('')}</tr></thead>
  <tbody>
${rows.map((r) => `    <tr>${r.map((c) => `<td class="${CLS.td}">${c}</td>`).join('')}</tr>`).join('\n')}
  </tbody>
</table>
</div>`;
const code = (s) => `<code class="${CLS.code}">${esc(s)}</code>`;

// ---- index.html ------------------------------------------------------------------------------------------------

export function indexHtml(name) {
  const cards = NAV_SECTIONS.filter((s) => s.dir).flatMap((s) => s.pages.map((p) => section(4, `
    <p class="${CLS.eyebrow}">${esc(s.label)}</p>
    <h3 class="mt-1 ${CLS.h3}"><a class="${CLS.link}" href="${s.dir}/${p.f}">${esc(p.t)}</a></h3>
    <p class="mt-2 text-small text-ink-muted">${esc(DESCRIBE[`${s.dir}/${p.f}`] || '')}</p>`)));
  return page({
    name, title: 'Overview', up: '', layout: 'app', entry: true,
    body: [
      headerGroup({ eyebrow: 'Design system', title: esc(name), lead: 'One line on the brand: who it is for and how it should feel. Replace this with the brief.' }),
      contentGroup([section(8, `
    <h2 class="${CLS.h2}">The brand</h2>
    <p class="mt-3">Three or four sentences from the brief: the audience, the tone, what the site has to do. Every page here is
    shaped like a real DMS page (a Layout, its LayoutGroups, sections on the column grid), so what you see is what the
    theme will produce.</p>`), section(4, `
    <h2 class="${CLS.h2}">Read in order</h2>
    <ol class="mt-3 list-decimal space-y-1 pl-5 text-small">
      <li><a class="${CLS.link}" href="design-system/theme.html">Theme: tokens</a></li>
      <li><a class="${CLS.link}" href="design-system/layouts.html">Layouts</a></li>
      <li><a class="${CLS.link}" href="design-system/grid.html">Grid</a></li>
      <li><a class="${CLS.link}" href="design-system/components.html">Components</a></li>
      <li><a class="${CLS.link}" href="design-system/patterns.html">Patterns</a></li>
      <li><a class="${CLS.link}" href="pages/home.html">Example: home</a></li>
    </ol>`)]),
      contentGroup(cards, { title: 'Every page' }),
    ].join('\n'),
  });
}

const DESCRIBE = {
  'design-system/theme.html': 'Colors, type, spacing, radius, shadow and icons: the tokens everything else uses.',
  'design-system/layouts.html': 'Layout and LayoutGroup variants, the wrapper classes, regular and full-width sections.',
  'design-system/grid.html': 'The column grid every section sits on, and the spans authors pick from.',
  'design-system/components.html': 'Every UI primitive, in the brand.',
  'design-system/patterns.html': 'Primitives composed: empty, loading and error states, forms, data sections, sign-in.',
  'pages/home.html': 'An example page the theme is for, built only from the pieces above.',
};

// ---- design-system/theme.html ----------------------------------------------------------------------------------

export function themeHtml(name) {
  const swatches = SWATCHES.map(([n, c, role]) => `    <div class="overflow-hidden rounded-card border border-line">
      <div class="h-16 ${c}"></div>
      <div class="space-y-1 p-3"><code class="${CLS.code}">--color-${n}</code><p class="text-caption text-ink-muted">${code(c)} · ${role}</p></div>
    </div>`).join('\n');
  const type = TYPE.map(([n, c, use]) => `    <div class="grid grid-cols-12 items-baseline gap-4 border-b border-line py-4">
      <div class="col-span-12 md:col-span-3"><code class="${CLS.code}">${n}</code><p class="text-caption text-ink-muted">${use}</p></div>
      <p class="col-span-12 md:col-span-9 ${c}">The quick brown fox</p>
    </div>`).join('\n');
  const spacing = SPACING.map((n) => `    <div class="flex items-center gap-4"><code class="w-16 ${CLS.code} text-ink-muted">${n}</code><div class="h-3 ${WIDTH[n]} rounded-control bg-primary"></div><span class="text-caption text-ink-muted">p-${n} · gap-${n} · m-${n}</span></div>`).join('\n');
  const icons = Object.entries(ICONS).map(([n, svg]) => `    <div class="flex flex-col items-center gap-2 rounded-control border border-line p-3 text-ink">${svg}<code class="text-caption text-ink-muted">${n}</code></div>`).join('\n');
  return page({
    name, title: 'Theme: tokens',
    body: [
      headerGroup({ eyebrow: 'Design system · 1', title: 'Theme: tokens', lead: 'The brand\'s vocabulary before it is composed into anything. Every class on every other page uses these names. The values live in tokens.js, in one @theme block.' }),
      contentGroup([section(12, `
    <h3 class="${CLS.h3}">Colors</h3>
    <div class="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
${swatches}
    </div>`)], { title: 'Color' }),
      contentGroup([section(12, `
    <h3 class="${CLS.h3}">Type scale</h3>
    <p class="mt-1 text-small text-ink-muted">Every text style on every page is one of these, plus modifiers (color, italic, uppercase, tracking). A new size earns a token here first.</p>
    <div class="mt-2">
${type}
    </div>`), section(6, `
    <h3 class="${CLS.h3}">Pairings</h3>
    <p class="mt-3 font-display text-h3">Display: headings and titles</p>
    <p class="mt-2 font-body text-body">Body: paragraphs, controls and navigation. It carries most of the page and must read well at the body size.</p>
    <p class="mt-2 font-mono text-small">Mono: 1,284 · 42.7% · code</p>`), section(6, `
    <h3 class="${CLS.h3}">Text colors</h3>
    <p class="mt-3 text-ink">Ink: body text</p>
    <p class="text-ink-muted">Ink muted: secondary text</p>
    <p class="text-primary">Primary: links and actions</p>
    <p class="text-accent">Accent: highlights</p>
    <p class="text-danger">Danger: errors</p>`)], { title: 'Type' }),
      contentGroup([section(6, `
    <h3 class="${CLS.h3}">Spacing</h3>
    <p class="mt-1 text-small text-ink-muted">One unit, --spacing; every p-*, m-*, gap-* is a multiple of it.</p>
    <div class="mt-4 space-y-2">
${spacing}
    </div>`), section(6, `
    <h3 class="${CLS.h3}">Radius and shadow</h3>
    <div class="mt-4 grid grid-cols-2 gap-4">
      <div class="rounded-control border border-line bg-surface-alt p-4 text-small">${code('rounded-control')}<p class="text-caption text-ink-muted">buttons, inputs, nav items</p></div>
      <div class="rounded-card border border-line bg-surface-alt p-4 text-small">${code('rounded-card')}<p class="text-caption text-ink-muted">cards, panels, dialogs</p></div>
      <div class="col-span-2 rounded-card bg-surface p-4 text-small shadow-card">${code('shadow-card')}<p class="text-caption text-ink-muted">raised surfaces</p></div>
    </div>`)], { title: 'Space and shape' }),
      contentGroup([section(12, `
    <h3 class="${CLS.h3}">Icons</h3>
    <p class="mt-1 text-small text-ink-muted">The icon names are the API: each sample carries its registry name. Shown at 16 and 20 px in the ink color.</p>
    <div class="mt-4 grid grid-cols-3 gap-3 md:grid-cols-6">
${icons}
    </div>`)], { title: 'Icons' }),
    ].join('\n'),
  });
}

// ---- design-system/layouts.html --------------------------------------------------------------------------------

const miniLayout = (variant, { top, side, note }) => section(4, `
    <p class="${CLS.eyebrow}">Layout</p>
    <h3 class="${CLS.h3}">${variant}</h3>
    <div data-layout-variant="${variant}" class="mt-4 overflow-hidden rounded-control border border-line bg-surface-alt">
      ${top ? '<div class="h-6 border-b border-line bg-surface"></div>' : ''}
      <div class="flex h-32">
        ${side ? '<div class="w-12 border-r border-line bg-surface"></div>' : ''}
        <div class="flex-1 space-y-2 p-3"><div class="h-4 rounded-control bg-line"></div><div class="h-12 rounded-control bg-surface"></div></div>
      </div>
    </div>
    <p class="mt-3 text-small text-ink-muted">${note}</p>`);

const groupSample = (variant, { box, wrapper1, wrapper2, note }) => section(6, `
    <p class="${CLS.eyebrow}">LayoutGroup</p>
    <h3 class="${CLS.h3}">${variant}</h3>
    <div data-group-variant="${variant}" class="mt-4 rounded-control border border-line bg-surface-alt p-3">
      <div class="${box}">
        <div class="h-3 w-1/3 rounded-control bg-line"></div>
        <div class="mt-2 h-3 w-2/3 rounded-control bg-line"></div>
      </div>
    </div>
    <p class="mt-3 text-small text-ink-muted">${note}</p>
    <p class="mt-2 text-caption text-ink-muted">wrapper1 ${code(wrapper1)}<br>wrapper2 ${code(wrapper2)}</p>`);

export const GROUP_VARIANTS = [
  ['header', { box: 'p-2', wrapper1: 'w-full border-b border-line bg-surface', wrapper2: 'mr-auto in-data-[dms-sidenav=none]:ml-auto w-full max-w-6xl px-8 py-10', align: 'beside the side nav; centred without one · cap', note: 'Unboxed: no shadow or radius; sits on the page background. Page titles, heroes.' }],
  ['content', { box: 'rounded-card border border-line bg-surface p-4 shadow-card', wrapper1: 'w-full py-6', wrapper2: 'mr-auto in-data-[dms-sidenav=none]:ml-auto w-full max-w-6xl px-5', align: 'beside the side nav; centred without one · cap', note: 'The page body. Sections carry their own boxed chrome on the grid.' }],
  ['auth', { box: 'mx-auto max-w-xs rounded-card border border-line bg-surface p-4 shadow-card', wrapper1: 'flex w-full flex-1 bg-surface-alt p-6', wrapper2: 'mx-auto flex w-full max-w-md flex-col justify-center', align: 'centred (intentional)', note: 'Sign-in and sign-up: one boxed column, centred. The only centred band.' }],
  ['footer', { box: 'border-t border-line p-2', wrapper1: 'w-full border-t border-line bg-surface-alt', wrapper2: 'mr-auto in-data-[dms-sidenav=none]:ml-auto w-full max-w-6xl px-8 py-6', align: 'beside the side nav; centred without one · cap', note: 'The bottom band: flat, quieter contrast.' }],
];

export function layoutsHtml(name) {
  return page({
    name, title: 'Layouts: page chrome',
    body: [
      headerGroup({ eyebrow: 'Design system · 2', title: 'Layouts: page chrome', lead: 'The structural layer: which Layout a page uses and how its LayoutGroups stack. Site → Layout → LayoutGroup → Section → component.' }),
      contentGroup([section(12, `
    <h3 class="${CLS.h3}">The hierarchy</h3>
    <div class="mt-4 space-y-2 text-small">
      <div class="rounded-control border border-line p-3"><span class="font-semibold">Layout</span> <span class="text-ink-muted">outerWrapper › wrapper › wrapper2 (TopNav) › wrapper3 (SideNav) › childWrapper</span>
        <div class="mt-2 rounded-control border border-line p-3"><span class="font-semibold">LayoutGroup</span> <span class="text-ink-muted">wrapper1 › wrapper2 › wrapper3</span>
          <div class="mt-2 grid grid-cols-12 gap-2 rounded-control border border-line p-3">
            <div class="col-span-8 rounded-control bg-surface-alt p-2"><span class="font-semibold">Section</span> · span 8</div>
            <div class="col-span-4 rounded-control bg-surface-alt p-2"><span class="font-semibold">Section</span> · span 4</div>
          </div>
        </div>
      </div>
    </div>`)], { title: 'Structure' }),
      contentGroup([
        miniLayout('default', { top: true, side: false, note: 'Public pages: TopNav, no SideNav, a generous content area.' }),
        miniLayout('app', { top: true, side: true, note: 'Product and documentation pages: TopNav and SideNav. These design pages use it.' }),
        miniLayout('bare', { top: false, side: false, note: 'Sign-in, embeds, print: no navs, content fills the window.' }),
      ], { title: 'Layout variants' }),
      contentGroup(GROUP_VARIANTS.map(([v, o]) => groupSample(v, o)), { title: 'LayoutGroup variants' }),
      contentGroup([section(12, `
    <h3 class="${CLS.h3}">LayoutGroup wrapper classes</h3>
    <p class="mt-1 text-small text-ink-muted">The class strings the theme's layoutGroup styles will carry. Product bands use mr-auto so they hug the side nav, and in-data-[dms-sidenav=none]:ml-auto so they centre when a layout has none (the page marks its root data-dms-sidenav). Auth always centres with mx-auto.</p>
    <div class="mt-4">
${table(['Variant', 'wrapper1', 'wrapper2', 'Alignment'], GROUP_VARIANTS.map(([v, o]) => [code(v), code(o.wrapper1), code(o.wrapper2), o.align]), 'data-wrapper-table')}
    </div>`), section(12, `
    <h3 class="${CLS.h3}">Section width: regular and full-width groups</h3>
    <p class="mt-1 text-small text-ink-muted">Inside a LayoutGroup the section grid takes sectionArray.layouts.centered, or layouts.fullwidth when the author sets the group's Full Width to show.</p>
    <div class="mt-4">
${table(['group.full_width', 'Class applied', 'Result'], [
    [code("'off' (default)"), code('layouts.centered: mr-auto in-data-[dms-sidenav=none]:ml-auto max-w-6xl'), 'Sections capped at the brand width, beside the side nav (centred with none)'],
    [code("'show'"), code("layouts.fullwidth: ''"), 'Sections fill the band: maps, wide tables'],
  ], 'data-section-width')}
    </div>`), section(12, `
    <h3 class="${CLS.h3}">Which variant where</h3>
    <div class="mt-4">
${table(['Page', 'Layout', 'LayoutGroups'], [
    ['Home, landing pages', code('default'), 'header, content, footer'],
    ['Documentation, product pages', code('app'), 'header, content…, footer'],
    ['Sign in, sign up', code('bare'), 'auth'],
  ])}
    </div>`)], { title: 'Reference' }),
    ].join('\n'),
  });
}

// ---- design-system/grid.html -----------------------------------------------------------------------------------

export function gridHtml(name) {
  const ruler = Array.from({ length: GRID.size }, (_, i) => `<div class="col-span-1 rounded-control border border-dashed border-line bg-surface-alt py-2 text-center font-mono text-caption text-ink-muted">${i + 1}</div>`).join('');
  const rows = [[12], [9, 3], [8, 4], [6, 6], [4, 4, 4], [3, 6, 3]];
  const demo = rows.map((r) => r.map((n) => section(n, `
    <p class="font-mono text-caption text-ink-muted">${code(n === GRID.size ? `col-span-${n}` : `md:col-span-${n}`)}</p>
    <p class="mt-1 font-display text-h3">${n} of ${GRID.size}</p>`, { box: 'h-full rounded-card border border-line bg-surface-alt p-4' })).join('\n')).join('\n');
  return page({
    name, title: 'Grid: section columns',
    body: [
      headerGroup({ eyebrow: 'Design system · 3', title: 'Grid: section columns', lead: 'The column grid every section sits on inside a LayoutGroup (the page pattern\'s sectionArray). Every section on every page takes one of these spans.' }),
      contentGroup([section(12, `
    <h3 class="${CLS.h3}">The grid</h3>
    <div class="mt-4" data-grid data-grid-size="${GRID.size}" data-grid-spans="${GRID.spans.join(' ')}">
${table(['Setting', 'Value', 'Theme key'], [
    ['gridSize', code(String(GRID.size)), code('pages.sectionArray.styles[0].gridSize')],
    ['container', code(`w-full grid grid-cols-${GRID.size} gap-0`), code('…container')],
    ['sizes', GRID.spans.map((n) => code(String(n))).join(' '), code('…sizes')],
    ['defaultSize', code(String(GRID.size)), code('…defaultSize')],
    ['centered', code('mr-auto in-data-[dms-sidenav=none]:ml-auto max-w-6xl'), code('…layouts.centered')],
    ['sectionPadding', code('p-3'), code('…sectionPadding')],
    ['gutter', 'section padding (gap-0); the border, radius and background sit on the inner box', code('…defaultPaddingStep')],
  ])}
    </div>
    <p class="mt-4 text-small text-ink-muted">To change the grid, change data-grid-size and data-grid-spans above together with every page: design_check reads them.</p>`)], { title: 'Spec' }),
      contentGroup([section(12, `
    <h3 class="${CLS.h3}">Column ruler</h3>
    <div class="mt-4 grid grid-cols-${GRID.size} gap-1">${ruler}</div>`)], { title: 'Ruler' }),
      contentGroup([demo], { title: 'Spans' }),
      contentGroup([section(12, `
    <h3 class="${CLS.h3}">Picking spans</h3>
    <ul class="mt-3 list-disc space-y-1 pl-5 text-small">
      <li>Default to the full row (${GRID.size}).</li>
      <li>Prefer 6 + 6 or 4 + 4 + 4 over asymmetric splits unless the content asks for one (8 + 4 for text beside a side panel).</li>
      <li>On narrow screens every section takes the full row.</li>
    </ul>`)], { title: 'Rules' }),
    ].join('\n'),
  });
}

// ---- design-system/patterns.html -------------------------------------------------------------------------------

export function patternsHtml(name) {
  return page({
    name, title: 'Patterns',
    body: [
      headerGroup({ eyebrow: 'Design system · 5', title: 'Patterns', lead: 'Primitives composed: the moments where themed pieces have to look right together.' }),
      contentGroup([
        section(4, `
    <h3 class="${CLS.h3}">Empty state</h3>
    <div class="mt-4 flex flex-col items-center gap-3 rounded-card border border-dashed border-line p-8 text-center">
      <span class="text-ink-muted">${ICONS.Search}</span>
      <p class="font-semibold">No results yet</p>
      <p class="text-small text-ink-muted">Nothing matches these filters.</p>
      <button class="${CLS.btnSecondary}">Clear filters</button>
    </div>`),
        section(4, `
    <h3 class="${CLS.h3}">Loading state</h3>
    <div class="mt-4 space-y-3 rounded-card border border-line p-6" aria-busy="true">
      <div class="h-4 w-1/2 animate-pulse rounded-control bg-surface-alt"></div>
      <div class="h-4 w-full animate-pulse rounded-control bg-surface-alt"></div>
      <div class="h-4 w-5/6 animate-pulse rounded-control bg-surface-alt"></div>
      <div class="h-24 w-full animate-pulse rounded-control bg-surface-alt"></div>
    </div>`),
        section(4, `
    <h3 class="${CLS.h3}">Error state</h3>
    <div class="mt-4 space-y-3 rounded-card border border-danger bg-surface p-6">
      <p class="font-semibold text-danger">Couldn't load the data</p>
      <p class="text-small text-ink-muted">The server didn't answer. Your filters are kept.</p>
      <button class="${CLS.btnPrimary}">Try again</button>
    </div>`),
      ], { title: 'States' }),
      contentGroup([section(12, `
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div><p class="${CLS.eyebrow}">Data section</p><h3 class="${CLS.h3}">Records this week</h3></div>
      <div class="flex flex-wrap gap-2">
        <label class="relative"><span class="sr-only">Search</span><span class="absolute left-3 top-2.5 text-ink-muted">${ICONS.Search}</span><input class="${CLS.input} pl-9" placeholder="Search records"></label>
        <button class="${CLS.btnSecondary}">Status: all ${ICONS.ChevronDown}</button>
      </div>
    </div>
    <div class="mt-4">
${table(['Record', 'Owner', 'Status', 'Value'], [
    ['#1042', 'Person A', '<span class="rounded-full bg-success px-2 py-0.5 text-caption text-on-primary">Done</span>', '<span class="font-mono">84.00</span>'],
    ['#1041', 'Person B', '<span class="rounded-full bg-warning px-2 py-0.5 text-caption text-on-primary">Pending</span>', '<span class="font-mono">12.50</span>'],
    ['#1040', 'Person C', '<span class="rounded-full bg-surface-alt px-2 py-0.5 text-caption text-ink">Draft</span>', '<span class="font-mono">230.00</span>'],
  ])}
    </div>
    <div class="mt-4 flex items-center justify-between text-small text-ink-muted"><span>1–3 of 48</span><span class="flex gap-1"><button class="${CLS.btnSecondary}">Previous</button><button class="${CLS.btnSecondary}">Next</button></span></div>`)], { title: 'Data section with filters' }),
      contentGroup([4, 4, 4].map((n, i) => section(n, `
    ${imageBox()}
    <p class="mt-4 ${CLS.eyebrow}">Card ${i + 1}</p>
    <h3 class="mt-1 ${CLS.h3}">${['Card title one', 'Card title two', 'Card title three'][i]}</h3>
    <p class="mt-2 text-small text-ink-muted">A short summary of what the card links to.</p>
    <a class="mt-3 inline-block text-small ${CLS.link}" href="#">Read more</a>`)), { title: 'Card grid' }),
      contentGroup([section(6, `
    <h3 class="${CLS.h3}">Form layout</h3>
    <form class="mt-4 space-y-4">
      <div class="space-y-1"><label class="${CLS.label}" for="pf_name">Name</label><input id="pf_name" class="${CLS.input}" value="Person A"></div>
      <div class="space-y-1"><label class="${CLS.label}" for="pf_email">Email</label><input id="pf_email" class="${CLS.input} border-danger" value="person@"><p class="text-caption text-danger">Enter a whole email address.</p></div>
      <div class="flex items-center justify-between"><span class="${CLS.label}">Send me updates</span><span class="flex h-6 w-11 items-center rounded-full bg-primary p-0.5"><span class="ml-auto size-5 rounded-full bg-surface"></span></span></div>
      <div class="flex justify-end gap-2"><button type="button" class="${CLS.btnSecondary}">Cancel</button><button type="button" class="${CLS.btnPrimary}">Save</button></div>
    </form>`), section(6, `
    <h3 class="${CLS.h3}">Sign in (auth group)</h3>
    <div class="mt-4 flex justify-center rounded-card bg-surface-alt p-6">
      <div class="w-full max-w-sm space-y-4 rounded-card border border-line bg-surface p-6 shadow-card">
        <p class="font-display text-h3">Sign in</p>
        <div class="space-y-1"><label class="${CLS.label}" for="pa_email">Email</label><input id="pa_email" class="${CLS.input}" placeholder="you@example.com"></div>
        <div class="space-y-1"><label class="${CLS.label}" for="pa_pw">Password</label><input id="pa_pw" type="password" class="${CLS.input}" value="secret"></div>
        <button type="button" class="${CLS.btnPrimary} w-full justify-center">Sign in</button>
        <p class="text-center text-small text-ink-muted">No account? <a class="${CLS.link}" href="#">Sign up</a></p>
      </div>
    </div>`)], { title: 'Forms' }),
      contentGroup([section(12, `
    <h3 class="${CLS.h3}">Section toolbar (edit mode)</h3>
    <div class="relative mt-4 rounded-card border-2 border-dashed border-line p-6">
      <div class="absolute -top-4 right-4 flex items-center gap-1 rounded-control border border-line bg-surface p-1 shadow-card">
        <button class="rounded-control p-1.5 text-ink-muted hover:bg-surface-alt" aria-label="Move">${ICONS.Drag}</button>
        <button class="rounded-control px-2 py-1 text-small hover:bg-surface-alt">Edit</button>
        <button class="rounded-control p-1.5 text-danger hover:bg-surface-alt" aria-label="Delete">${ICONS.Trash}</button>
      </div>
      <p class="${CLS.eyebrow}">Section title</p>
      <p class="mt-2 text-ink-muted">The section an author is editing: hover shows the outline, the menu sits on its top edge.</p>
    </div>`)], { title: 'Editing chrome' }),
    ].join('\n'),
  });
}

// ---- pages/home.html -------------------------------------------------------------------------------------------

export function homeHtml(name) {
  return page({
    name, title: 'Home', layout: 'default',
    topnav: productTopNav(name, '../', ['Home', 'Section', 'Section', 'Contact'], 'Home'),
    body: [
      `<div data-layout-group="header" class="w-full border-b border-line bg-surface-alt">
  <div class="mr-auto w-full max-w-6xl px-5 py-10">
    <div data-section-grid class="grid grid-cols-${GRID.size} gap-0">
${section(8, `
    <p class="${CLS.eyebrow}">Welcome</p>
    <h1 class="mt-2 font-display text-display">${esc(name)}</h1>
    <p class="mt-4 max-w-2xl text-body text-ink-muted">The one sentence that says what this place is and why a visitor should care. Replace it with the brief's words.</p>
    <div class="mt-6 flex flex-wrap gap-3"><a href="#" class="${CLS.btnPrimary}">Primary action</a><a href="#" class="${CLS.btnSecondary}">Secondary action</a></div>`, { box: 'h-full p-2' })}
${section(4, `
    ${imageBox('aspect-square')}`, { box: 'h-full p-2' })}
    </div>
  </div>
</div>`,
      contentGroup(['Feature one', 'Feature two', 'Feature three'].map((t, i) => section(4, `
    <p class="${CLS.eyebrow}">Label ${i + 1}</p>
    <h3 class="mt-1 ${CLS.h3}">${t}</h3>
    <p class="mt-2 text-small text-ink-muted">One or two sentences about this feature. Replace it with the brief's words.</p>`))),
      contentGroup([section(8, `
    <h2 class="${CLS.h2}">Section title</h2>
    <p class="mt-3">A few paragraphs of real copy go here: where the brand comes from, what it makes, who makes it. This section is
    Lexical rich text in DMS, so it uses only the type tokens.</p>
    <p class="mt-3">Links look like <a class="${CLS.link}" href="#">this</a>, and lists like:</p>
    <ul class="mt-2 list-disc space-y-1 pl-5"><li>One clear point</li><li>Another clear point</li></ul>`), section(4, `
    <h3 class="${CLS.h3}">Side panel</h3>
    <p class="mt-2 text-small text-ink-muted">A short call to action.</p>
    <div class="mt-4 space-y-2"><label class="${CLS.label}" for="home_email">Email</label><input id="home_email" class="${CLS.input}" placeholder="you@example.com"><button class="${CLS.btnPrimary} w-full justify-center">Submit</button></div>`)]),
    ].join('\n'),
  });
}
