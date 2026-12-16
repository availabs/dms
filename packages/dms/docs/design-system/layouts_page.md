# Design system, step 6: `design-system/layouts.html`, the page chrome

Layout and LayoutGroup are invisible structure, so they get a page of their own. This page shows which
**Layout** variants the brand ships (the chrome around every page), which **LayoutGroup** variants (the bands
inside it), the exact class strings on their wrappers, and how wide sections may run.

This page is about chrome. The column grid that sections sit on is [grid_page.md](./grid_page.md).

## The page

| Band | Section | Shows | Required |
|---|---|---|---|
| `header` | rich text | What this page documents | yes |
| `header` | rich text | A diagram of Site → Layout → LayoutGroup → section grid → Section → Component | yes |
| `content` | Card | **Layout variants**: one card per variant, a small mockup of its chrome | yes |
| `content` | Card | **LayoutGroup variants**: one card per variant, showing its surface | yes |
| `content` | Card | **Wrapper-class table**: every LayoutGroup variant's `wrapper1` and `wrapper2` classes, and its alignment | yes |
| `content` | Card | **Section width**: regular and full-width bands | yes |
| `content` | rich text | **Which to use**: which Layout and which bands each kind of page uses | yes |

## Layout variants

A Layout has five wrappers ([hierarchy.md](./hierarchy.md)):

| Wrapper | What it decides |
|---|---|
| `outerWrapper` | the page's background fill |
| `wrapper` | the whole page: flex direction, minimum height, how the nav row behaves on small screens |
| `wrapper2` | the column holding the TopNav and the content: max width, alignment |
| `wrapper3` | the row holding the SideNav and the content |
| `childWrapper` | the content area, parent of the bands |

Plus two switches per Layout: **TopNav** shown or hidden, **SideNav** shown or hidden. Ship at least these:

| Variant | For | Chrome |
|---|---|---|
| `default` | public pages | the brand's chosen nav (usually TopNav), generous width, light surface |
| `app` | admin, tools, dashboards | a SideNav, tighter gutters, denser |
| `bare` | sign-in, embeds, print | no navs, no chrome; content fills the viewport |

Draw each as a small mockup inside a card: the outer fill, the nav (a bar or a rail), the content area, each
labeled with the wrapper it is. Mark each sample `data-layout-variant="<name>"`: every page's `data-layout` must
name one of these samples, or `design_check` fails the page.

```html
<div data-section data-size="4" class="col-span-12 md:col-span-4 p-3">
  <div data-layout-variant="app" class="rounded-card border border-line bg-surface p-4">
    <p class="text-h3 font-display text-ink">app</p>
    <div class="mt-3 h-40 flex rounded-control overflow-hidden border border-line bg-surface-alt">
      <div class="w-12 bg-ink"></div>                                   <!-- SideNav -->
      <div class="flex-1 p-2"><div class="h-full rounded-control bg-surface"></div></div>
    </div>
    <p class="mt-2 text-caption text-ink-muted">SideNav shown · TopNav hidden · content left-aligned</p>
  </div>
</div>
```

## LayoutGroup variants

A band has three wrappers: `wrapper1` (the full-width band and its background), `wrapper2` (the inner container:
max width, alignment, padding), `wrapper3` (usually empty). The page editor offers the variants by **name**, and
a new band uses `content`, so keep these names:

| Variant | For | Treatment |
|---|---|---|
| `content` | the main body, the default for every new band | the brand's main surface and padding |
| `header` | the top of a page: hero, title band | unboxed; sits on the page background or a brand fill |
| `auth` | sign-in and sign-up | boxed and centered |
| `footer` | the bottom band | full-bleed, distinct, quiet |
| `workbench` | maps, wide tables, tools | full width, no max width, no padding |

Add the brand's own (`feature`, `content_tint`) if pages use them. One card per variant, showing the band with a
section inside it, marked `data-group-variant="<name>"`. Every band on every page (`data-layout-group`) must use
one of these names.

```html
<div data-group-variant="header" class="rounded-card border border-line overflow-hidden">
  <div class="w-full bg-surface-alt border-b border-line">
    <div class="mr-auto w-full max-w-[1200px] pl-12 pr-8 py-12"> ... a title ... </div>
  </div>
</div>
```

## The wrapper-class table

The cards show shape; the table shows the class strings, where alignment decisions hide. Ship it as a real
`<table data-wrapper-table>`:

| Variant | `wrapper1` | `wrapper2` | Alignment |
|---|---|---|---|
| `content` | `w-full bg-surface py-10` | `mr-auto w-full max-w-[1200px] pl-12 pr-8` | left · capped |
| `header` | `w-full bg-surface-alt border-b border-line` | `mr-auto w-full max-w-[1200px] pl-12 pr-8 py-12` | left · capped |
| `footer` | `w-full bg-ink text-surface` | `mr-auto w-full max-w-[1200px] pl-12 pr-8 py-6` | left · capped |
| `auth` | `w-full flex-1 flex p-6 bg-surface-alt` | `mx-auto w-full max-w-md bg-surface rounded-card shadow-card p-8` | centered, on purpose |
| `workbench` | `w-full` | `w-full` | full-bleed · no cap |

### `mr-auto`, not `mx-auto`

Under the table, state the rule:

> **Product bands use `mr-auto`. Only `auth` uses `mx-auto`.** With a SideNav, `mx-auto` centers the content
> between the rail and the right edge of the screen, so on a wide monitor the content drifts away from the
> navigation. `mr-auto` keeps it beside the rail, with padding for room. Sign-in forms are the one surface meant
> to sit in the middle.

The asymmetric padding (`pl-12 pr-8`) gives the content room from the rail without widening the right side,
which already has the slack.

A brand with no SideNav (a centered marketing site) may choose `mx-auto` throughout. Then say so in the table
and in `README.md`; the point is that the choice is written down, not made by accident.

## Section width: regular and full-width bands

Inside a band, the section grid has two widths ([grid_page.md](./grid_page.md)); the page editor's
**Full Width** switch on each band picks one. Ship this as a table marked `data-section-width`:

| Full Width | Grid width | Result |
|---|---|---|
| off (the default) | `centered`, e.g. `max-w-[1200px] mr-auto` | sections capped at the brand's width, left-aligned |
| show | `fullwidth`, usually empty | sections fill the band |

Show both, one band each. Then the pairing rule: Full Width on a `content` band still stops at that band's
`wrapper2` cap. For a true edge-to-edge map or table, use the `workbench` band **and** Full Width.

## Which to use

A short table for authors:

| Page | Layout | Bands |
|---|---|---|
| Home | `default` | `header` (hero), `content` × 2, `footer` |
| Article | `default` | `header`, `content`, `footer` |
| Dashboard | `app` | `header`, `content` |
| Map | `app` | `workbench` |
| Sign-in | `bare` | `auth` |

## Done when

- Every Layout and LayoutGroup variant any page uses has a sample here (`data-layout-variant`,
  `data-group-variant`), at least two of each.
- The wrapper-class table (`data-wrapper-table`) lists every LayoutGroup variant with literal classes and its
  alignment; the section-width table is marked `data-section-width`.
- The `mr-auto` rule (or the brand's written reason to center) is stated under the table.
- Regular and full-width bands are both shown.

Next: [grid_page.md](./grid_page.md).
