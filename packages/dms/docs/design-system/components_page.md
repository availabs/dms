# Design system, step 8: `design-system/components.html`, every primitive

The contract for the controls. Every primitive the site can draw appears here once, in the brand's look, in
every state that matters. A primitive or state you don't show is one the theme has to guess, and a guess usually
means the library's default look shows through on the live site.

**Style every primitive**, even those the brief never mentions. Work each one out from the tokens: palette, type,
radius, spacing, surface. An author will one day put a table or a drawer on a page; it should look like the
brand. `README.md` may say a primitive is not what the theme is *for*; it still gets styled.

## The page

Layout: `app`, or the brand's product layout. One band per group below; within each band, one section per
primitive, marked `data-primitive="<key>"` with the theme key from the tables.

```html
<div data-section data-size="6" data-primitive="switch" class="col-span-12 md:col-span-6 p-3">
  <div class="border border-line rounded-card bg-surface p-5">
    <p class="text-caption uppercase tracking-wide text-ink-muted">Switch</p>
    <!-- off, on, disabled, focused -->
  </div>
</div>
```

Overlays (dialogs, drawers, menus) are drawn **open, as static snapshots** inside their section.

## Navigation (the part earlier attempts left out)

The TopNav and SideNav have many keys: levels, active states, flyouts, indicators, mobile states. The theme
styles only what it sees here. **Show at least:**

- the nav's surface (background, border, height or width) and the **logo** area with the site title;
- level-1 items: default, **hover**, **active**;
- **a level-2 item that is active**, under an expanded parent, with the parent's **indicator icon** in its open
  state; a collapsed parent with its indicator closed;
- level 3 if the site's menu goes that deep;
- a section heading or divider inside the menu, if the brand uses them;
- the slots for widgets: the right side of the TopNav (search, user menu), the bottom of the SideNav;
- the **mobile** state: the menu button, and the opened menu or drawer.

Mark each demo item `data-level="1"` / `"2"` / `"3"`, the active ones `data-active`, and the expand icons
`data-indicator`. `design_check` looks for an active level-2 item in both navs.

| Key | What it draws | Its theme keys (the main ones) |
|---|---|---|
| `topnav` | The horizontal bar: logo, menu, right-side widgets, dropdowns | `layoutContainer1`, `layoutContainer2`, `topnavWrapper`, `topnavContent`, `leftMenuContainer`, `centerMenuContainer`, `rightMenuContainer`, `navitem`, `navitemActive`, `navIcon`, `navIconActive`, `navitemName_level_2`, `navitemName_level_3`, `navitemDescription_level_2`, `indicatorIconWrapper`, `indicatorIcon`, `indicatorIconOpen`, `subMenuWrapper`, `subMenuWrapper2`, `subMenuWrapper_level_2`, `subMenuItemsWrapper`, `navLabel`, `mobileNavContainer`, `mobileButtonStyle` |
| `sidenav` | The vertical rail: logo, menu tree, bottom widgets | `layoutContainer1`, `layoutContainer2`, `logoWrapper`, `sidenavWrapper`, `itemsWrapper`, `navitemSide`, `navitemSideActive`, `navitemSide_level_2..4`, `navitemSideActive_level_2..4`, `navItemRow`, `navItemContent`, `menuIconSide`, `menuIconSideActive`, `indicatorIcon`, `indicatorIconOpen`, `indicatorIconWrapper`, `subMenuWrapper_1..3`, `sectionHeading`, `sectionDivider`, `bottomMenuWrapper`, `mobileBar`, `mobileDrawerPanel` |
| `logo` | The brand mark and site title in either nav | `logoWrapper`, `imgWrapper`, `imgClass`, `titleWrapper`, `title`, `img` |
| `navigableMenu` | The small popover menu behind a "⋯" button: items, submenus, separators | `menuWrapper`, `menuItem`, `menuItemHover`, `menuItemLabel`, `separator`, `menuTitle`, `subMenuIconWrapper` |

## Forms and actions

| Key | What it draws | States to show |
|---|---|---|
| `button` | Every button. One look per **named style** | `default` (the primary action), `plain` (quiet), `active` (pressed/selected), `danger`; each in rest, hover, focus, disabled; with and without an icon |
| `input` | A one-line text field (and its inline edit/confirm icons) | empty with placeholder, filled, focus, error, disabled |
| `textarea` | A multi-line field | empty, filled, focus |
| `multiselect` | The select: one value or many, with search | closed with a value; closed with placeholder; open menu with a hovered and a selected option; several values as chips; error |
| `buttonSelect` | A segmented choice made of buttons | one option selected |
| `switch` | An on/off toggle | off, on, disabled, focus |
| `tabs` | A tab strip and its panel | three tabs, one selected, one hovered |
| `field` | A form row: label, control, help text | label + input + description |
| `fieldLabel` | The small label above a control | on its own and in a field |
| `label` | A plain text label | one |

A **form** using these together belongs on [patterns_page.md](./patterns_page.md).

## Overlays

| Key | What it draws | Show |
|---|---|---|
| `dialog` | A centered dialog with sizes `xs` to `5xl` | the panel and backdrop at two sizes, with a title, text and an actions row |
| `modal` | The panel the editor's dialogs open in | title row with close button, body, panel, backdrop |
| `drawer` | A panel sliding in from the side | open, with its close button |
| `deleteModal` | The "delete this?" confirmation | icon, title, message, Cancel and Delete |

## Containers and atoms

| Key | What it draws | Show |
|---|---|---|
| `dataCard` | The **Card** section: the workhorse that shows a dataset's rows as cards or as a list of fields. Budget real time for it | a grid of three cards (header + value cells, an image cell, a link cell, a big figure); one card as a column of label/value rows; a full-bleed image card |
| `pill` | A small badge or status chip, in named color variants | default, and one per status (good, warn, bad, neutral) and per brand color |
| `icon` | An icon's default size and color | a few icons at the default size |
| `table` | The spreadsheet: header, rows, cells, pagination | a header row with a sorted column, striped rows, a selected cell, an empty state, the pagination bar with the current page |
| `attribution` | The "Source: ..." line under a data section | one, with a link |

## Rich content and data

| Key | What it draws | Show |
|---|---|---|
| `lexical` | Rich text, the most common section | `h1` to `h6`, paragraph, bold, italic, link, bulleted and numbered list, quote, inline code, a code block, a horizontal rule, an image with caption |
| `avlGraph` | Charts | a bar and a line chart in the brand's series colors, with axis labels and a tooltip |
| `map` | The map's controls, legend and popup | a map placeholder with zoom buttons, a legend, a popup |
| `filters` | The filter controls above a data section | a stacked filter (label over select) and an inline one |

## What to write in each section

For each primitive: its name, one line on what it is for, the states above drawn side by side with a caption
naming each state. Use only token classes. Draw icons with their library names
([theme_page.md](./theme_page.md)).

## Done when

- Every key in the tables above has a section marked `data-primitive="<key>"`.
- Both navs show an active level-2 item and an indicator, and a mobile state.
- `button` shows at least `default`, `plain`, `active` and `danger`.
- Every primitive any page in `pages/` uses is on this page.

Next: [patterns_page.md](./patterns_page.md).
