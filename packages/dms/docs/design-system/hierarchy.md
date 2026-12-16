# Design system, step 2: how a DMS page is built

DMS is not a blank canvas. Every page on a DMS site is the same few themed parts in a fixed nest. Authors build
pages without code because the parts and the nest are fixed. A design for DMS is therefore **the brand's styling
of the existing parts**, shown inside the existing nest, with real content. It is not a set of new components.

## The nest

```
Site
└── Layout                 every page is wrapped in one
    ├── TopNav             optional, set per layout
    ├── SideNav            optional, set per layout
    └── content area
        └── LayoutGroup    one per band: a header band, content bands, a footer band
            └── section grid
                └── Section            one editable block, sized on the grid
                    └── Component      rich text, Card, Spreadsheet, Graph, Map, Filter ...
                        └── primitives Button, Input, Select, Switch, Tabs, Pill, Table, Modal ...
```

The same nest renders a marketing home page, an admin screen, a dashboard and a map. The differences are which
sections sit in which bands under which layout, never a different structure.

| Layer | What it is | What the brand styles |
|---|---|---|
| **Layout** | The page's chrome: outer wrapper, TopNav, SideNav, content area | Five wrapper class strings; how each nav looks; which widgets sit in the navs |
| **LayoutGroup** | A band of content across the page | Three wrapper class strings per named variant (`content`, `header`, ...) |
| **Section grid** | The column grid inside a band that sections sit on | Column count, the size vocabulary, the content width, section gutters and section borders |
| **Section** | One editable block: its size on the grid, padding, border, background | Little of its own: mostly the grid's gutter and border choices |
| **Component and primitives** | What the section shows | Every primitive's look, in every state |

Two things cut across every layer:

- **Text styles.** One set of named type styles (`h1`..`h6`, body, caption, and the brand's own) that rich
  text, Cards and headers all read. Declare them on `theme.html`.
- **Icons.** Components name icons (`ChevronDown`, `Menu`); they never embed an SVG. A theme can only name
  icons the library already has. [theme_page.md](./theme_page.md) lists them.

## The markup each layer produces

The design pages copy these trees. Class names on each element are what the theme will carry.

**Layout:**

```html
<div class="outerWrapper">
  <div class="wrapper">
    <div class="wrapper2">
      <!-- TopNav, if the layout shows one -->
      <div class="wrapper3">
        <!-- SideNav, if the layout shows one -->
        <div class="childWrapper">
          <!-- LayoutGroups -->
        </div>
      </div>
    </div>
  </div>
</div>
```

**LayoutGroup:**

```html
<div class="wrapper1">          <!-- the full-width band: its background -->
  <div class="wrapper2">        <!-- the inner container: max width, alignment, padding -->
    <div class="wrapper3">      <!-- usually empty -->
      <!-- the section grid -->
    </div>
  </div>
</div>
```

**Section grid and sections:**

```html
<div class="w-full grid grid-cols-12 gap-0 max-w-[...] mr-auto">  <!-- container + content width -->
  <div class="col-span-12 md:col-span-8 p-3">                     <!-- a section: span + gutter padding -->
    <div class="border border-line rounded-card bg-surface">     <!-- the section's inner box: border, radius, fill -->
      <!-- the component -->
    </div>
  </div>
</div>
```

## Pages are documentation

Every page you write, the five design pages and the examples alike, is built as that nest: a Layout holding
LayoutGroups holding a section grid holding sections. This is the most important rule of the method.

- **It proves the brand works on the platform.** If the brand can't render its own design system as DMS pages,
  it can't render anything.
- **It keeps the design honest.** A components page laid out as sections on a grid can only show what DMS can
  render. A free-form gallery invites tricks the site can't reproduce.
- **It looks like the product.** Use the brand's own product layout for the design pages: if the site will
  have a side navigation, the design pages have it too. A reader should not be able to tell a design page from
  a product page except by its content.

## What a design can't change

- **The markup.** Each part has fixed markup (the trees above). A design that needs a different tree is a
  request to change a component, not a theme.
- **Behavior.** No interactions the live part doesn't have: no carousels, marquees, scroll effects.
- **Per-page anything.** If an idea works on one page only, it doesn't belong in a theme.
- **New primitives.** An audio player, a calendar, a video wall: those need a developer. Leave them out and say
  so in `README.md`.
- **Absolutely positioned art.** A hero is a `header` band with sections in it.
- **CSS beyond classes.** A theme is class strings. Effects that need a stylesheet rule (stacked gradients,
  complex hover transitions) can't reach the live site. Keep `_shared.css` to fonts and the odd rule you
  accept will not carry over ([files.md](./files.md)).

## Themes are choices

A theme does not have to render every kind of site. A magazine theme need not prove it makes a good analytics
dashboard. Say in `README.md` what the theme is for and what it is not for. Even so, **style every primitive**
([components_page.md](./components_page.md)): an author will one day drop a table onto the magazine, and it
should not look like a different site.

Next: [files.md](./files.md).
