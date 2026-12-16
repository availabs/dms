# Design system, step 9: `design-system/patterns.html` and the example pages

[components_page.md](./components_page.md) shows each primitive alone. This step shows them **together**, where
a brand most often falls apart: a data section with its filters and table, a form, a sign-in page. Then the
example pages in `pages/` show what the theme is for.

## `design-system/patterns.html`

Layout: `app`, or the brand's product layout. One section per pattern, each built only from primitives on
`components.html`.

| Pattern | Made of |
|---|---|
| **Empty state** | a data section with no rows: icon, one line of text, a button |
| **Loading state** | the same section mid-load: a skeleton or spinner |
| **Error state** | the same section, failed: a message and a Retry button |
| **Data section** | a title, a filter row, a table, pagination, a source line |
| **Card grid** | a Card section showing several cards on the grid |
| **Form** | fields with labels and help, a select, a switch, Save and Cancel |
| **Dialog with a form** | a snapshot of a modal holding a short form |
| **Sign-in** | the `bare` layout, an `auth` band, email and password fields, a primary button, a link |
| **Page header** | breadcrumbs, the title, a status line, a primary and a secondary button on the right |

### Recurring brand patterns

Look through the handoff (or your example pages) for anything on **three or more pages**: breadcrumbs, a
"last updated" line, a page-header button pair, a right-hand table of contents. It is a pattern, not decoration.
Draw it here, then put it on every page that should have it.

Some recurring patterns have no primitive of their own (a sticky table of contents, for one). Build them from
sections on the grid (a `9` and a `3`, say) and note in `README.md` how an author would make them.

## `pages/`: the example pages

One or more pages that show **what this theme is for**, in real content. A radio station's home page; a county
dashboard; a clinic's "plan a visit" page. One well-chosen page beats four thin ones.

- **Built like a real page.** The brand's Layout, bands from [layouts_page.md](./layouts_page.md), sections on
  the grid from [grid_page.md](./grid_page.md), each marked `data-section` with its `data-size`.
- **Nothing new.** Every primitive here is on `components.html`, every composition on `patterns.html`, every text
  style on `theme.html`. An example page exercises the system; it never extends it. When a page needs something
  that isn't there, add it to the design page first.
- **Real content**, in the brand's voice.
- **The product navigation**, not the design-system links: the TopNav or SideNav the live site will have, with
  the current page active.
- **Named for what it shows**, lowercase with underscores: `pages/home.html`, `pages/plan_a_visit.html`. Add each to
  `ds-nav.js` ([navigation.md](./navigation.md)).

### A page, sketched

```html
<div data-layout="default" class="min-h-svh bg-surface">
  <!-- TopNav: logo, four links, the current one active -->
  <header class="w-full bg-surface border-b border-line"> ... </header>

  <div data-layout-group="header" class="w-full bg-surface-alt">
    <div class="mr-auto w-full max-w-[1200px] pl-12 pr-8 py-12">
      <div data-section-grid class="w-full grid grid-cols-12 gap-0">
        <div data-section data-size="8" class="col-span-12 md:col-span-8 p-3">
          <h1 class="text-display font-display text-ink">Care close to home, open every day</h1>
          <p class="mt-4 text-lede text-ink-muted">Three clinics on the waterfront. Walk in, 7 to 7.</p>
        </div>
      </div>
    </div>
  </div>

  <div data-layout-group="content" class="w-full bg-surface py-10">
    <div class="mr-auto w-full max-w-[1200px] pl-12 pr-8">
      <div data-section-grid class="w-full grid grid-cols-12 gap-0">
        <div data-section data-size="4" class="col-span-12 md:col-span-4 p-3"> ... </div>
        <div data-section data-size="4" class="col-span-12 md:col-span-4 p-3"> ... </div>
        <div data-section data-size="4" class="col-span-12 md:col-span-4 p-3"> ... </div>
      </div>
    </div>
  </div>

  <div data-layout-group="footer" class="w-full bg-ink"> ... </div>
</div>
```

### When there is a handoff

If the user gave mockups or a prototype, the example pages are **transcriptions**, not redesigns:

- **Content and structure** follow the handoff: the same sections in the same order, the same widths (snapped to
  the grid), the same elements. Don't drop content to make a page tidier.
- **Classes** follow the design system: pick the closest token and text style even where the handoff's exact
  weight or size differs by a little. The token is the brand's decision across every page.
- **Where the brief and the handoff disagree, follow the handoff** and note the disagreement in `README.md`.

## Done when

- Every pattern in the table is on `patterns.html`, built from primitives on `components.html`.
- Every recurring pattern is drawn there and appears on every page that should have it.
- There is at least one example page, on the grid, using only what the design pages show.
- Every example page is in `ds-nav.js`.

Next: [done.md](./done.md).
