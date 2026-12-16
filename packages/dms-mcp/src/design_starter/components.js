/**
 * design-system/components.html: every UI primitive (spec.js PRIMITIVES) in a neutral, token-only style, each in a
 * section marked data-primitive="<Name>". The agent restyles these; it doesn't invent them.
 */
import { CLS, ICONS, page, section, headerGroup, contentGroup, imageBox } from './chrome.js';
import { PRIMITIVES, EXTRA_PRIMITIVES } from './spec.js';

const ALL = [...PRIMITIVES, ...EXTRA_PRIMITIVES];

/**
 * One primitive's section, marked data-primitive="<theme key>". spec: '<key>' or '<key>|<heading>'; null for Popup,
 * which has no theme key of its own (shown, not marked).
 */
function prim(spec, n, note, body) {
  const [key, title] = spec ? spec.split('|') : [null, 'Popup'];
  const name = title || ALL.find((p) => p.key === key)?.name || key;
  return section(n, `
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <h3 class="${CLS.h3}">${name}</h3>
      ${key ? `<code class="text-caption text-ink-muted">theme: ${key}</code>` : '<span class="text-caption text-ink-muted">no theme key of its own</span>'}
    </div>
    <p class="mt-1 text-small text-ink-muted">${note}</p>
    <div class="mt-4">
${body}
    </div>`, { attrs: key ? `data-primitive="${key}"` : '' });
}

const state = (label, html) => `<div class="space-y-1"><p class="text-caption text-ink-muted">${label}</p>${html}</div>`;
const snapshot = (inner) => `<div class="relative overflow-hidden rounded-card bg-ink/40 p-6">${inner}</div>`;

// ---- navigation ------------------------------------------------------------------------------------------------

const topNav = prim('topnav', 12, 'Logo, level-1 items (default, hover, active), a level-2 flyout shown open with its indicator, a utility slot and the mobile toggle.', `
      <div class="rounded-card border border-line">
        <div class="flex h-16 items-center gap-6 border-b border-line bg-surface px-6">
          <span class="flex items-center gap-2"><span data-wireframe="logo" class="size-8 rounded-control border border-dashed border-ink-muted bg-surface-alt"></span><span class="font-display text-h3">Brand</span></span>
          <nav class="flex flex-1 items-center gap-1" aria-label="Sample top nav">
            <a href="#" data-level="1" class="rounded-control px-3 py-2 text-small text-ink-muted hover:bg-surface-alt hover:text-ink">Home</a>
            <a href="#" data-level="1" data-active class="flex items-center gap-1 rounded-control bg-primary/10 px-3 py-2 text-small font-semibold text-primary">Section <span data-indicator>${ICONS.ChevronDown}</span></a>
            <a href="#" data-level="1" data-state="hover" class="rounded-control bg-surface-alt px-3 py-2 text-small text-ink">About</a>
          </nav>
          <a href="#" class="${CLS.btnPrimary}">Sign in</a>
          <button class="rounded-control p-2 text-ink md:hidden" aria-label="Open menu">${ICONS.Menu}</button>
        </div>
        <div class="relative h-44 bg-surface-alt">
          <div class="absolute left-40 top-2 w-56 rounded-card border border-line bg-surface p-2 shadow-card">
            <a href="#" data-level="2" class="block rounded-control px-3 py-2 text-small text-ink-muted hover:bg-surface-alt">Page one</a>
            <a href="#" data-level="2" data-active class="block rounded-control bg-primary/10 px-3 py-2 text-small font-semibold text-primary">Page two</a>
            <a href="#" data-level="2" class="block rounded-control px-3 py-2 text-small text-ink-muted hover:bg-surface-alt">Page three</a>
          </div>
        </div>
      </div>`);

const sideNav = prim('sidenav', 6, 'Level 1, an open level 2 with the active page and its indicator, level 3, and a bottom slot.', `
      <nav class="w-64 space-y-1 rounded-card border border-line bg-surface-alt p-4" aria-label="Sample side nav">
        <a href="#" data-level="1" class="flex items-center gap-2 rounded-control px-3 py-2 text-small text-ink hover:bg-surface">${ICONS.Home} Overview</a>
        <a href="#" data-level="1" data-state="open" class="flex items-center justify-between rounded-control px-3 py-2 text-small font-semibold text-primary">Guides <span data-indicator>${ICONS.ChevronDown}</span></a>
        <div class="ml-3 space-y-1 border-l border-line pl-2">
          <a href="#" data-level="2" class="block rounded-control px-3 py-1.5 text-small text-ink-muted hover:bg-surface hover:text-ink">Getting started</a>
          <a href="#" data-level="2" data-active class="block rounded-control bg-primary/10 px-3 py-1.5 text-small font-semibold text-primary">Writing pages</a>
          <div class="ml-3 space-y-1 border-l border-line pl-2">
            <a href="#" data-level="3" class="block rounded-control px-3 py-1 text-caption text-ink-muted hover:bg-surface hover:text-ink">Sections</a>
            <a href="#" data-level="3" class="block rounded-control px-3 py-1 text-caption text-ink-muted hover:bg-surface hover:text-ink">Styles</a>
          </div>
        </div>
        <a href="#" data-level="1" class="flex items-center justify-between rounded-control px-3 py-2 text-small text-ink hover:bg-surface">Reference <span data-indicator>${ICONS.ChevronRight}</span></a>
        <div class="mt-4 border-t border-line pt-4 text-small text-ink-muted">Signed in as Ana</div>
      </nav>`);

const logo = prim('logo', 3, 'The brand mark: icon and wordmark, and the mark alone.', `
      <div class="space-y-4">
        <span class="flex items-center gap-2"><span data-wireframe="logo" class="size-8 rounded-control border border-dashed border-ink-muted bg-surface-alt"></span><span class="font-display text-h3">Brand</span></span>
        <span data-wireframe="logo" class="block size-8 rounded-control border border-dashed border-ink-muted bg-surface-alt"></span>
      </div>`);

const navigableMenu = prim('navigableMenu', 3, 'The popover menu of section and column tools: closed trigger, open menu, a selected item, a submenu.', `
      <button class="${CLS.btnSecondary}">Menu ${ICONS.ChevronDown}</button>
      <div class="mt-2 w-48 rounded-card border border-line bg-surface p-1 shadow-card" role="menu">
        <button class="block w-full rounded-control px-3 py-1.5 text-left text-small hover:bg-surface-alt" role="menuitem">Edit</button>
        <button class="flex w-full items-center justify-between rounded-control bg-surface-alt px-3 py-1.5 text-left text-small" role="menuitem">Layout ${ICONS.ChevronRight}</button>
        <button class="block w-full rounded-control px-3 py-1.5 text-left text-small text-danger hover:bg-surface-alt" role="menuitem">Delete</button>
      </div>`);

const draggableNav = prim('nestable', 6, 'The page tree an editor reorders: drag handle, nesting, the item being dragged, the drop line.', `
      <ul class="space-y-1 text-small">
        <li class="flex items-center gap-2 rounded-control border border-line bg-surface px-3 py-2"><span class="text-ink-muted">${ICONS.Drag}</span>Home</li>
        <li class="ml-6 flex items-center gap-2 rounded-control border border-line bg-surface px-3 py-2"><span class="text-ink-muted">${ICONS.Drag}</span>About</li>
        <li class="h-0.5 rounded-full bg-primary"></li>
        <li class="flex items-center gap-2 rounded-control border border-primary bg-surface px-3 py-2 shadow-card"><span class="text-primary">${ICONS.Drag}</span>Page (dragging)</li>
      </ul>`);

// ---- forms -----------------------------------------------------------------------------------------------------

const button = prim('button', 12, 'Every named style (default, plain, active, danger) in each state: default, hover, focus, disabled.', `
      <div class="grid grid-cols-2 gap-4 md:grid-cols-4">
        ${state('default', `<button class="${CLS.btnPrimary}">Save</button>`)}
        ${state('hover', `<button class="${CLS.btnPrimary} bg-primary-hover">Save</button>`)}
        ${state('focus', `<button class="${CLS.btnPrimary} outline-2 outline-offset-2 outline-primary">Save</button>`)}
        ${state('disabled', `<button disabled class="${CLS.btnPrimary} cursor-not-allowed opacity-50">Save</button>`)}
        ${state('plain', `<button class="${CLS.btnPlain}">Learn more</button>`)}
        ${state('secondary', `<button class="${CLS.btnSecondary}">Cancel</button>`)}
        ${state('active', `<button class="${CLS.btnSecondary} border-primary bg-primary/10 text-primary">Selected</button>`)}
        ${state('danger', `<button class="${CLS.btnDanger}">Delete</button>`)}
      </div>`);

const buttonSelect = prim('buttonSelect', 6, 'A button that opens a short list of choices.', `
      <div class="inline-flex overflow-hidden rounded-control border border-line">
        <button class="px-3 py-2 text-small font-semibold text-ink">Sort: newest</button>
        <button class="border-l border-line px-2 text-ink-muted" aria-label="Choose">${ICONS.ChevronDown}</button>
      </div>`);

const input = prim('input', 6, 'Single-line text: default, focus, error, disabled.', `
      <div class="space-y-3">
        <input class="${CLS.input}" placeholder="Placeholder">
        <input class="${CLS.input} border-primary" value="Focused">
        <input class="${CLS.input} border-danger" value="Error">
        <input disabled class="${CLS.input} cursor-not-allowed bg-surface-alt text-ink-muted" value="Disabled">
      </div>`);

const textarea = prim('textarea', 6, 'Multi-line text.', `
      <textarea rows="3" class="${CLS.input}">Several lines of text that wrap inside the field.</textarea>`);

const select = prim('multiselect|Select', 6, 'Single choice: the closed trigger and the open list with the chosen option.', `
      <button class="flex w-full items-center justify-between rounded-control border border-line bg-surface px-3 py-2 text-body">Option B ${ICONS.ChevronDown}</button>
      <div class="mt-1 rounded-card border border-line bg-surface p-1 shadow-card">
        <div class="rounded-control px-3 py-1.5 text-small hover:bg-surface-alt">Option A</div>
        <div class="flex items-center justify-between rounded-control bg-primary/10 px-3 py-1.5 text-small font-semibold text-primary">Option B ${ICONS.Check}</div>
        <div class="rounded-control px-3 py-1.5 text-small hover:bg-surface-alt">Option C</div>
      </div>`);

const multiSelect = prim('multiselect|MultiSelect', 6, 'Several choices: chosen tokens, the search field, the open menu.', `
      <div class="flex flex-wrap items-center gap-1 rounded-control border border-primary bg-surface px-2 py-1.5">
        <span class="inline-flex items-center gap-1 rounded-full bg-surface-alt px-2 py-0.5 text-small">Option A ${ICONS.Close}</span>
        <span class="inline-flex items-center gap-1 rounded-full bg-surface-alt px-2 py-0.5 text-small">Option C ${ICONS.Close}</span>
        <input class="min-w-0 flex-1 bg-transparent px-1 text-small focus:outline-none" placeholder="Search">
      </div>
      <div class="mt-1 rounded-card border border-line bg-surface p-1 shadow-card text-small">
        <div class="rounded-control px-3 py-1.5 hover:bg-surface-alt">Option B</div>
        <div class="rounded-control px-3 py-1.5 hover:bg-surface-alt">Option D</div>
      </div>`);

const switchP = prim('switch', 3, 'On, off, disabled.', `
      <div class="space-y-3">
        <span class="flex h-6 w-11 items-center rounded-full bg-primary p-0.5"><span class="ml-auto size-5 rounded-full bg-surface"></span></span>
        <span class="flex h-6 w-11 items-center rounded-full bg-line p-0.5"><span class="size-5 rounded-full bg-surface"></span></span>
        <span class="flex h-6 w-11 items-center rounded-full bg-line p-0.5 opacity-50"><span class="size-5 rounded-full bg-surface"></span></span>
      </div>`);

const tabs = prim('tabs', 6, 'A tab strip: the selected tab, others, hover.', `
      <div class="flex gap-1 border-b border-line" role="tablist">
        <button role="tab" aria-selected="true" class="-mb-px border-b-2 border-primary px-4 py-2 text-small font-semibold text-primary">Details</button>
        <button role="tab" class="px-4 py-2 text-small text-ink-muted hover:text-ink">History</button>
        <button role="tab" class="px-4 py-2 text-small text-ink-muted hover:text-ink">Settings</button>
      </div>
      <p class="pt-4 text-small text-ink-muted">The selected tab's panel.</p>`);

const fieldSet = prim('field', 6, 'A group of fields with a legend and help text.', `
      <fieldset class="space-y-3 rounded-card border border-line p-4">
        <legend class="px-1 text-small font-semibold">Group legend</legend>
        <div class="space-y-1"><label class="${CLS.label}" for="c_street">Field</label><input id="c_street" class="${CLS.input}"><p class="${CLS.help}">Help text for the field.</p></div>
      </fieldset>`);

const label = prim('label', 3, 'Plain text label.', `
      <span class="${CLS.label}">Label text</span>`);

const fieldLabel = prim('fieldLabel', 3, 'The label above a field, with a required mark.', `
      <label class="${CLS.label}" for="c_name">Name <span class="text-danger">*</span></label>
      <input id="c_name" class="mt-1 ${CLS.input}">`);

const fileInput = prim('fileInput', 6, 'A drop zone for a file.', `
      <label class="flex flex-col items-center gap-2 rounded-card border-2 border-dashed border-line p-6 text-center text-small text-ink-muted">
        <span class="text-primary">${ICONS.Upload}</span>
        <span><span class="font-semibold text-primary">Choose a file</span> or drop it here</span>
        <span class="text-caption">PNG or JPG, up to 2 MB</span>
      </label>`);

const colorPicker = prim('colorPicker', 6, 'Brand swatches to pick from, the chosen one ringed.', `
      <div class="flex flex-wrap gap-2">
        <span class="size-8 rounded-full bg-primary ring-2 ring-ink ring-offset-2"></span>
        <span class="size-8 rounded-full bg-accent"></span>
        <span class="size-8 rounded-full bg-success"></span>
        <span class="size-8 rounded-full bg-warning"></span>
        <span class="size-8 rounded-full bg-danger"></span>
        <span class="size-8 rounded-full border border-line bg-surface"></span>
      </div>`);

// ---- overlays (static snapshots) -------------------------------------------------------------------------------

const dialog = prim('dialog', 6, 'Title, body and actions (DialogActions). Sizes run xs to 5xl; shown at md.', snapshot(`
        <div class="mx-auto max-w-md rounded-card bg-surface p-6 shadow-card">
          <h4 class="${CLS.h3}">Rename page</h4>
          <input class="mt-4 ${CLS.input}" value="Page title">
          <div class="mt-6 flex justify-end gap-2"><button class="${CLS.btnSecondary}">Cancel</button><button class="${CLS.btnPrimary}">Rename</button></div>
        </div>`));

const modal = prim('modal', 6, 'A larger overlay with a close button.', snapshot(`
        <div class="mx-auto max-w-lg rounded-card bg-surface shadow-card">
          <div class="flex items-center justify-between border-b border-line px-6 py-4"><h4 class="${CLS.h3}">Settings</h4><button class="text-ink-muted" aria-label="Close">${ICONS.Close}</button></div>
          <div class="p-6 text-small text-ink-muted">Content that needs room: a form, a preview, a list.</div>
        </div>`));

const drawer = prim('drawer', 6, 'A panel that slides in from the side.', `
      <div class="relative flex h-48 overflow-hidden rounded-card bg-ink/40">
        <div class="flex-1"></div>
        <div class="w-56 bg-surface p-4 shadow-card"><div class="flex items-center justify-between"><h4 class="font-semibold">Filters</h4><span class="text-ink-muted">${ICONS.Close}</span></div><p class="mt-3 text-small text-ink-muted">Panel content.</p></div>
      </div>`);

const popup = prim(null, 3, 'A small floating panel or tooltip.', `
      <div class="relative pt-10">
        <div class="absolute left-0 top-0 rounded-control bg-ink px-3 py-1.5 text-caption text-surface shadow-card">Copied</div>
        <button class="${CLS.btnSecondary}">Copy link</button>
      </div>`);

const deleteModal = prim('deleteModal', 3, 'Confirming a destructive action.', snapshot(`
        <div class="rounded-card bg-surface p-4 shadow-card">
          <p class="font-semibold text-danger">Delete this page?</p>
          <p class="mt-1 text-small text-ink-muted">It can't be undone.</p>
          <div class="mt-4 flex justify-end gap-2"><button class="${CLS.btnSecondary}">Keep</button><button class="${CLS.btnDanger}">Delete</button></div>
        </div>`));

// ---- containers and atoms --------------------------------------------------------------------------------------

const card = prim('dataCard', 12, 'The data Card: cards in a grid, each cell a header and value; an image cell, a link cell, a number.', `
      <div class="grid gap-4 md:grid-cols-3">
        ${['Item one', 'Item two', 'Item three'].map((t, i) => `<article class="overflow-hidden rounded-card border border-line bg-surface">
          ${imageBox()}
          <div class="space-y-2 p-4">
            <p class="${CLS.eyebrow}">Category</p>
            <h4 class="${CLS.h3}">${t}</h4>
            <div class="flex items-baseline justify-between text-small"><span class="text-ink-muted">Value</span><span class="font-mono">${[8, 7, 9][i]}.00</span></div>
            <a href="#" class="text-small ${CLS.link}">Open</a>
          </div>
        </article>`).join('\n        ')}
      </div>`);

const pill = prim('pill', 6, 'Status and category chips in each color.', `
      <div class="flex flex-wrap gap-2 text-caption">
        <span class="rounded-full bg-surface-alt px-3 py-1 text-ink">Draft</span>
        <span class="rounded-full bg-primary px-3 py-1 text-on-primary">New</span>
        <span class="rounded-full bg-accent px-3 py-1 text-ink">Featured</span>
        <span class="rounded-full bg-success px-3 py-1 text-on-primary">Published</span>
        <span class="rounded-full bg-warning px-3 py-1 text-on-primary">Review</span>
        <span class="rounded-full bg-danger px-3 py-1 text-on-primary">Removed</span>
      </div>`);

const pagination = prim('table|Pagination', 6, 'Page controls under a table: current page, others, disabled previous.', `
      <nav class="flex items-center gap-1 text-small" aria-label="Pages">
        <button disabled class="rounded-control px-3 py-1.5 text-ink-muted opacity-50">Previous</button>
        <button data-active class="rounded-control bg-primary px-3 py-1.5 font-semibold text-on-primary">1</button>
        <button class="rounded-control px-3 py-1.5 hover:bg-surface-alt">2</button>
        <button class="rounded-control px-3 py-1.5 hover:bg-surface-alt">3</button>
        <button class="rounded-control px-3 py-1.5 hover:bg-surface-alt">Next</button>
      </nav>`);

const icon = prim('icon', 3, 'Icons from the registry, in ink and primary.', `
      <div class="flex gap-3 text-ink">${ICONS.Home}${ICONS.Search}<span class="text-primary">${ICONS.Check}</span>${ICONS.Trash}</div>`);

const themeToggle = prim('themeToggle', 3, 'Switch between light and dark.', `
      <button class="rounded-control border border-line p-2 text-ink hover:bg-surface-alt" aria-label="Toggle dark mode">${ICONS.Moon}</button>`);

// ---- rich content ----------------------------------------------------------------------------------------------

const lexical = prim('lexical', 12, 'Rich text: headings, paragraph, bold and italic, a list, a quote, code, a link.', `
      <div class="max-w-3xl space-y-3">
        <h2 class="${CLS.h2}">Heading 2</h2>
        <h3 class="${CLS.h3}">Heading 3</h3>
        <p>A paragraph with <strong>bold</strong>, <em>italic</em> and <a class="${CLS.link}" href="#">a link</a>. Body text sets the reading rhythm of every page.</p>
        <ul class="list-disc space-y-1 pl-5"><li>A list item</li><li>Another item</li></ul>
        <blockquote class="border-l-4 border-accent pl-4 italic text-ink-muted">A quote, set apart.</blockquote>
        <pre class="overflow-x-auto rounded-control bg-surface-alt p-3 font-mono text-small">const value = 'sample'</pre>
      </div>`);

const tableP = prim('table|Table', 12, 'The data grid: header, a sorted column, alternating rows, a number column.', `
      <div class="overflow-x-auto rounded-card border border-line">
        <table class="w-full border-collapse">
          <thead class="bg-surface-alt"><tr><th class="${CLS.th}">Item</th><th class="${CLS.th}"><span class="inline-flex items-center gap-1 text-ink">Category ${ICONS.ChevronDown}</span></th><th class="${CLS.th} text-right">Count</th></tr></thead>
          <tbody>
            <tr><td class="${CLS.td}">Item one</td><td class="${CLS.td}">Group A</td><td class="${CLS.td} text-right font-mono">412</td></tr>
            <tr class="bg-surface-alt"><td class="${CLS.td}">Item two</td><td class="${CLS.td}">Group B</td><td class="${CLS.td} text-right font-mono">388</td></tr>
            <tr><td class="${CLS.td}">Item three</td><td class="${CLS.td}">Group A</td><td class="${CLS.td} text-right font-mono">97</td></tr>
          </tbody>
        </table>
      </div>`);

const graph = prim('avlGraph', 6, 'A chart: title, axis, grid lines, bars in the brand series colors.', `
      <div class="rounded-card border border-line p-4">
        <p class="text-small font-semibold">Sample series by day</p>
        <div class="mt-4 flex h-40 items-end gap-3 border-b border-l border-line px-2">
          <div class="h-1/2 flex-1 rounded-t-control bg-primary"></div>
          <div class="h-3/4 flex-1 rounded-t-control bg-primary"></div>
          <div class="h-2/3 flex-1 rounded-t-control bg-accent"></div>
          <div class="h-full flex-1 rounded-t-control bg-primary"></div>
          <div class="h-1/3 flex-1 rounded-t-control bg-primary"></div>
        </div>
        <div class="mt-1 flex justify-around text-caption text-ink-muted"><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span></div>
      </div>`);

const map = prim('map', 6, 'The map: its frame, controls, a marker and the legend.', `
      <div class="relative h-56 overflow-hidden rounded-card border border-line bg-surface-alt">
        <div class="absolute left-1/2 top-1/2 text-primary">${ICONS.Pin}</div>
        <div class="absolute right-3 top-3 flex flex-col overflow-hidden rounded-control border border-line bg-surface text-ink shadow-card"><button class="px-2 py-1">+</button><button class="border-t border-line px-2 py-1">−</button></div>
        <div class="absolute bottom-3 left-3 rounded-control border border-line bg-surface p-2 text-caption shadow-card"><span class="inline-block size-2 rounded-full bg-primary"></span> Place</div>
      </div>`);

const attribution = prim('attribution', 6, 'The source line under a data section, with a link.', `
      <p class="text-caption text-ink-muted">Source: <a class="${CLS.link}" href="#">Sample dataset</a> · updated today</p>`);

const filters = prim('filters', 6, 'The filter controls above a data section: one stacked (label over select), one inline.', `
      <div class="flex flex-wrap items-end gap-4">
        <div class="space-y-1"><span class="${CLS.label}">Category</span><button class="flex w-40 items-center justify-between rounded-control border border-line bg-surface px-3 py-2 text-small">Group A ${ICONS.ChevronDown}</button></div>
        <div class="flex items-center gap-2"><span class="text-small text-ink-muted">Day</span><button class="flex items-center gap-2 rounded-control border border-line bg-surface px-3 py-2 text-small">Saturday ${ICONS.ChevronDown}</button></div>
      </div>`);

export function componentsHtml(name) {
  return page({
    name, title: 'Components',
    body: [
      headerGroup({ eyebrow: 'Design system · 4', title: 'Components', lead: 'Every UI primitive, in the brand. Each section names the theme key it becomes. A primitive the brief is silent about still gets the brand\'s treatment here, so no library default leaks through.' }),
      contentGroup([topNav, sideNav, logo, navigableMenu, draggableNav], { title: 'Navigation', id: 'navigation' }),
      contentGroup([button, buttonSelect, input, textarea, select, multiSelect, switchP, tabs, fieldSet, label, fieldLabel, fileInput, colorPicker], { title: 'Forms', id: 'forms' }),
      contentGroup([dialog, modal, drawer, popup, deleteModal], { title: 'Overlays', id: 'overlays' }),
      contentGroup([card, pill, tableP, pagination, attribution, icon, themeToggle], { title: 'Containers and atoms', id: 'containers' }),
      contentGroup([lexical, graph, map, filters], { title: 'Rich content', id: 'rich' }),
    ].join('\n'),
  });
}
