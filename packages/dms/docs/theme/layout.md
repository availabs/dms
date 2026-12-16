# Theme, step 3: layout, bands and the section grid

From `layouts.html` and `grid.html`. Three keys: `layout` (the page chrome), `layoutGroup` (the bands),
`pages.sectionArray` (the grid sections sit on). Leave any of them at the default and the site keeps the
library's page shape: its background, its band lines, a six-column grid centered at 1020 px.

## `layout`

```json
"layout": {
  "options": {
    "activeStyle": 0,
    "sideNav": { "size": "compact", "nav": "main", "activeStyle": 0,
                 "topMenu": [{ "type": "Logo" }], "bottomMenu": [{ "type": "UserMenu" }] },
    "topNav":  { "size": "none", "nav": "none", "activeStyle": 0, "leftMenu": [], "rightMenu": [] }
  },
  "styles": [
    { "name": "app",
      "outerWrapper": "bg-[#f6f3ee] text-[#1d2a33] font-['Harbor_Sans',system-ui,sans-serif]",
      "wrapper": "relative isolate flex min-h-svh w-full max-lg:flex-col",
      "wrapper2": "flex-1 flex flex-col items-stretch max-w-full min-h-screen",
      "wrapper3": "flex flex-1 items-start",
      "childWrapper": "flex-1 flex flex-col h-full min-w-0" }
  ]
}
```

| Key | What it is |
|---|---|
| `outerWrapper` | the page's fill, ink and body font. **Always set it**: the default adds the library's paper color and grain |
| `wrapper` | the whole page: flex direction, min height |
| `wrapper2` | the column with the TopNav and content |
| `wrapper3` | the row with the SideNav and content |
| `childWrapper` | the content area. Keep `min-w-0`, or a wide table pushes the page past the screen |

**`options.sideNav` and `options.topNav`** say which navs show and what sits in them:

| Option | Values |
|---|---|
| `size` | `"none"` hides the nav; `"compact"` shows it |
| `nav` | `"main"` (the site's menu), `"secondary"`, or `"none"` |
| `activeStyle` | which `sidenav` / `topnav` style to use (index or name) |
| `topMenu`, `bottomMenu` (SideNav); `leftMenu`, `rightMenu` (TopNav) | widgets, in order: `Logo`, `UserMenu`, `SearchButton`, `ThemeToggle` |

The widget lists replace the default's wholesale. The default SideNav bottom is `ThemeToggle` then `UserMenu`;
leave `ThemeToggle` out if the brand has no dark look. A site with a TopNav and no SideNav:
`"topNav": { "size": "compact", "nav": "main", "leftMenu": [{ "type": "Logo" }], "rightMenu": [{ "type": "UserMenu" }] }`
and `"sideNav": { "size": "none" }`.

**Variants.** One style per Layout variant on `layouts.html` (`app`, `default`, `bare`). The navs shown are
site-wide options, so a variant changes the wrappers; `bare` is mostly a plain `outerWrapper`.

## `layoutGroup`

One style per band variant on `layouts.html`, with the **same names**: the page editor lists them by name, a new
band is `content`, and a band whose name the theme lacks falls back to `styles[0]`. Put `content` first.

```json
"layoutGroup": {
  "options": { "activeStyle": 0 },
  "styles": [
    { "name": "content",
      "_replace": ["decorations"], "decorations": [],
      "wrapper1": "w-full bg-[#f6f3ee] py-10",
      "wrapper2": "mr-auto w-full max-w-[1200px] pl-12 pr-8 flex flex-col",
      "wrapper3": "" },
    { "name": "header",
      "wrapper1": "w-full bg-[#e9eef2] border-b border-[#d9dee2]",
      "wrapper2": "mr-auto w-full max-w-[1200px] pl-12 pr-8 py-12 flex flex-col", "wrapper3": "" },
    { "name": "footer",
      "wrapper1": "w-full bg-[#1d2a33] text-[#f6f3ee]",
      "wrapper2": "mr-auto w-full max-w-[1200px] pl-12 pr-8 py-6 flex flex-col", "wrapper3": "" },
    { "name": "auth",
      "wrapper1": "w-full flex-1 flex p-6 bg-[#e9eef2]",
      "wrapper2": "mx-auto w-full max-w-md bg-white rounded-[12px] shadow-[0_1px_2px_rgb(0_0_0_/_.08)] p-8 flex flex-col place-content-center",
      "wrapper3": "" },
    { "name": "workbench", "wrapper1": "w-full", "wrapper2": "w-full", "wrapper3": "" }
  ]
}
```

- Copy `wrapper1` and `wrapper2` from the design's wrapper-class table, token classes converted.
- **`decorations`** is a list of extra classes drawn inside the band. The library's `content` style has two
  (its corner marks). Clear them with `"_replace": ["decorations"], "decorations": []`; an empty list alone
  merges by position and keeps them.
- **`mr-auto` for product bands, `mx-auto` for `auth` only**, as the design says.
- The library also has `adminContent` (admin pages). You may leave it.

## `pages.sectionArray`: the section grid

```json
"pages": {
  "sectionArray": {
    "options": { "activeStyle": 0 },
    "styles": [{
      "name": "default",
      "_replace": ["sizes"],
      "container": "w-full grid grid-cols-12 gap-0",
      "gridSize": 12,
      "defaultSize": "12",
      "sizes": {
        "3":  { "className": "col-span-12 md:col-span-3",  "iconSize": 25 },
        "4":  { "className": "col-span-12 md:col-span-4",  "iconSize": 33 },
        "6":  { "className": "col-span-12 md:col-span-6",  "iconSize": 50 },
        "8":  { "className": "col-span-12 md:col-span-8",  "iconSize": 67 },
        "9":  { "className": "col-span-12 md:col-span-9",  "iconSize": 75 },
        "12": { "className": "col-span-12 md:col-span-12", "iconSize": 100 }
      },
      "layouts": { "centered": "max-w-[1200px] mr-auto", "fullwidth": "" },
      "sectionPadding": "p-3",
      "defaultPaddingStep": "3",
      "paddings": {
        "top":    { "0": "pt-0", "2": "pt-2", "3": "pt-3", "4": "pt-4", "6": "pt-6" },
        "right":  { "0": "pr-0", "2": "pr-2", "3": "pr-3", "4": "pr-4", "6": "pr-6" },
        "bottom": { "0": "pb-0", "2": "pb-2", "3": "pb-3", "4": "pb-4", "6": "pb-6" },
        "left":   { "0": "pl-0", "2": "pl-2", "3": "pl-3", "4": "pl-4", "6": "pl-6" }
      },
      "borderSides": { "top": "border-t border-[#d9dee2]", "right": "border-r border-[#d9dee2]",
                       "bottom": "border-b border-[#d9dee2]", "left": "border-l border-[#d9dee2]" },
      "radiusCorners": { "tl": "rounded-tl-[12px]", "tr": "rounded-tr-[12px]", "bl": "rounded-bl-[12px]", "br": "rounded-br-[12px]" },
      "backgrounds": { "none": "", "white": "bg-white", "tint": "bg-[#e9eef2]" },
      "gridviewItem": "h-full border-x border-dashed border-[#d9dee2] bg-[#e9eef2] opacity-50"
    }]
  }
}
```

The traps, all silent:

- **`_replace: ["sizes"]`.** Without it your sizes merge with the library's six-column ones (`1`, `1/3`, `1/2`,
  `2/3`), and its `1` means full width while yours means one column.
- **`container` and `gridSize` together.** `grid-cols-12` and `12`, or the grid and the editor disagree.
- **`defaultSize: "12"`.** It is what a section with no size, and every new section, gets. Missing, it is `"1"`:
  one column wide on a 12-column grid.
- **`layouts.centered`** is the grid's width in a regular band. The default is `max-w-[1020px] mx-auto`:
  narrower than most brands and centered. Set the brand's cap with `mr-auto`.
- **`sizes` and `rowspans` entries are objects**, `{ "className": "..." }`, never bare strings.
- **The grid has no gap.** Gutters are `sectionPadding` / `paddings`. Border, radius and fill go on the section's
  inner box through `borderSides`, `radiusCorners`, `backgrounds`: one line color, one radius.
- The legacy `border` presets (`full`, `openLeft`, ...) still apply to older pages. Restate them in the brand's
  line and radius: `"full": "border border-[#d9dee2] rounded-[12px]"`.

### Edit-mode chrome

The page editor draws hover outlines and an Add button between sections from the same style. Re-skin them in the
brand's colors, keeping the structural classes exactly:

| Key | Must contain | Brand it with |
|---|---|---|
| `sectionEditWrapper`, `sectionViewWrapper` | `relative group` | nothing else needed |
| `sectionEditHover` | `absolute inset-0 pointer-events-none z-10 border-2 border-transparent group-hover:border-...` | the hover line color, radius |
| `sectionEditing` | `absolute inset-0 pointer-events-none z-10 border-2` | the editing line |
| `sectionHighlight` | `absolute inset-0 pointer-events-none z-10 border-2` | the highlight color |
| `addSectionButton` | `absolute hidden group-hover:flex` | position, gap |
| `addSectionIconWrapper` | `group/icon` | pill border, fill, text color |
| `addSectionIcon` | classes only (never an icon name) | size |
| `addSectionTextWrapper` | `hidden group-hover/icon:flex` | |
| `addSectionText`, `spacer` | | text style; the rule's color |

Without `absolute inset-0` the outlines have no size and never show. Without `group` nothing reacts to hover.

## Check it

In `theme_preview` ([checking.md](./checking.md)): the page fill and font are the brand's; bands show the
design's surfaces; content sits beside the SideNav, not centered away from it; a new section in the editor
spans the full width; the hover outline and the Add pill appear in brand colors.

Next: [navigation.md](./navigation.md).
