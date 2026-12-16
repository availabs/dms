# Design system, step 7: `design-system/grid.html`, the section grid

Inside every band, sections sit on one column grid. This page documents it: how many columns, which sizes a
section may take, how wide the grid runs, and how sections are spaced and boxed. Every section on every page,
the design pages included, sits on this grid.

The grid covers the content inside a band only. The navs and the band wrappers are
[layouts_page.md](./layouts_page.md).

## The page

| Band | Section | Shows |
|---|---|---|
| `header` | rich text | "Every section on this site sits on this grid." |
| `content` | rich text | **The spec**: the table below, filled in |
| `content` | Card | **The ruler**: one row of N empty columns, numbered |
| `content` | Card | **Spans**: a `12`; a `6 · 6`; a `4 · 4 · 4`; a `3 · 6 · 3`; each tile labeled with its size |
| `content` | Card | **Gutters and boxes**: two separate cards, then a compound card (below) |
| `content` | Card | **Row spans**, only if the brand uses them |
| `content` | rich text | **Edit view**: what the grid overlay looks like when an author turns on "show grid" |
| `content` | rich text | **Rules for authors**: default to full width; prefer `6 · 6` and `4 · 4 · 4`; asymmetric splits only when the content asks |

## The spec

| Setting | Recommended | Meaning |
|---|---|---|
| `gridSize` | **12** | columns in the grid (the library default is 6) |
| sizes | `12`, `9`, `8`, `6`, `4`, `3` | the spans a section may take; each is a number of columns |
| `defaultSize` | `12` | what a new section gets: full width |
| content width | `max-w-[1200px] mr-auto` | the grid's cap when the band is not Full Width |
| grid gap | **0** | no gap; the gutter is section padding (below) |
| section gutter | `p-3` | padding on every side of every section, by default |
| padding steps | `0`, `2`, `3`, `4`, `6` | the few steps an author may pick per side |
| border | one line color, `border-line` | the line a section's border draws in |
| radius | `rounded-card` | the one radius for section boxes |
| fills | none, `bg-surface`, `bg-surface-alt` | the backgrounds an author may pick for a section |
| edit overlay | dashed column lines in `border-line` | the "show grid" view |

On a phone, every section takes the full row; the spans apply from the `md` breakpoint.

Put the spec in an element marked with the grid's size and spans. `design_check` reads the sizes from it and
holds every section in `pages/` to them:

```html
<div data-grid data-grid-size="12" data-grid-spans="12 9 8 6 4 3"> ...the spec table... </div>
```

If you add a size (say `2`), add it to `data-grid-spans` and to the table.

## Gutters, boxes, and compound cards

The grid is **`gap-0`**. The space between sections is each section's **padding**. A section's border, radius
and fill sit on an **inner box**, inside that padding. That lets two sections either sit apart, or touch and read
as one card.

Write every section grid this way:

```html
<div data-section-grid class="w-full grid grid-cols-12 gap-0 max-w-[1200px] mr-auto">
  <div data-section data-size="8" class="col-span-12 md:col-span-8 p-3">
    <div class="h-full border border-line rounded-card bg-surface p-5">
      <!-- the component -->
    </div>
  </div>
  <div data-section data-size="4" class="col-span-12 md:col-span-4 p-3">
    <div class="h-full border border-line rounded-card bg-surface p-5"> ... </div>
  </div>
</div>
```

- The outer `div` is the section: its span and its gutter. Nothing else.
- The inner `div` is the box: border, radius, fill. A section with no box has no inner chrome.
- Padding **inside** the box (`p-5` above) belongs to the component, not to the section.

A **compound card** is two sections that read as one: a header over a chart, say. Zero the padding where they
meet, and split the border and corners:

```html
<div data-section data-size="12" class="col-span-12 p-3 pb-0">
  <div class="border-x border-t border-line rounded-t-card bg-surface p-5"> ... title, figures ... </div>
</div>
<div data-section data-size="12" class="col-span-12 p-3 pt-0">
  <div class="border-x border-b border-line rounded-b-card bg-surface p-5"> ... the chart ... </div>
</div>
```

Draw one on this page, labeled, so authors and the theme see how it is built.

## Width classes come from the grid only

Every section's width is a span from the sizes table: `col-span-12 md:col-span-<size>`, or `col-span-12` alone
for a full row. Never `w-[640px]`, never `w-2/3`, never a flex row of fixed widths. A reader should be able to lay
the ruler under any page and see every section snap to it. `design_check` reports a section in `pages/` whose
`data-size` is not in `data-grid-spans`, whose class doesn't match its size, or that sets its own width; and a
section grid that isn't `grid-cols-12`.

## A layout-level split (rare)

Some brands split the content area itself, for example a sticky column on the left and a scrolling column on the
right, one band in each. That is a Layout decision (its `childWrapper` becomes a two-column grid) and belongs on
[layouts_page.md](./layouts_page.md). Here, show the consequence: each column still holds its own section grid,
usually with the same 12 columns and smaller spans. Leave this out unless the brand does it.

## Done when

- The spec table is filled in with the brand's values, inside the `data-grid` element.
- The ruler, the span examples, the gutter-and-box example and a compound card are shown.
- Every section on this page is itself on the grid, with `data-section` and a `data-size` from the sizes list.

Next: [components_page.md](./components_page.md).
