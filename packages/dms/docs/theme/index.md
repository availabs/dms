# Theme: turn a design system into the site's look

A **theme** decides how a DMS site looks: its navigation, its page layout, its sections and every control. It is
a JSON object of Tailwind class strings, keyed by component. You write it as a **draft**, preview it on a real
page, then publish it and switch the site to it. [themes.md](../themes.md) has the tool calls in short.

The input is a finished design system ([design-system/index.md](../design-system/index.md)). The job is to
carry every page of it into the theme's keys, so the live site matches the design pages. **A key you leave out
shows the library's default look**, and the default is a different brand.

## Read in this order

| Step | Doc | What you do |
|---|---|---|
| 1 | this page | The theme's shape, how it merges, which design page feeds which keys |
| 2 | [tokens_to_classes.md](./tokens_to_classes.md) | Turn token classes into literal values; fonts, the logo, icons |
| 3 | [layout.md](./layout.md) | `layout`, `layoutGroup`, and the section grid (`pages.sectionArray`) |
| 4 | [navigation.md](./navigation.md) | `topnav`, `sidenav`, `logo` |
| 5 | [primitives.md](./primitives.md) | The key reference for every other primitive |
| 6 | [text.md](./text.md) | `textSettings` and `lexical`: type styles and rich text |
| 7 | [checking.md](./checking.md) | `theme_check`, `theme_preview`, the common failures |

## The steps

1. **Read the design system.** `static_app_read_file` each page: `tokens.js` first, then `layouts.html`,
   `grid.html`, `components.html`, `patterns.html`, an example page. Note every variant and state.
2. **Write the theme**, key by key, from the table below. `theme_draft_write { name, theme, files }`.
   - `name`: lowercase letters, digits and `_` (`harbor`). It is the theme's name for good.
   - `theme` replaces the whole draft each time. Keep the full object and send it whole.
   - `files`: fonts and images as base64 (`"fonts/harbor-sans.woff2": "<base64>"`).
3. **Check it.** `theme_check { name, design? }`: problems a publish would refuse, misnamed keys, and keys
   the design covers that the theme leaves at the default.
4. **Preview it.** `theme_preview { name, pattern?, page? }` gives a link. Walk it with the user
   ([checking.md](./checking.md)).
5. **Publish and use it.** `theme_publish { name }`, then `site_use_theme { name, pattern? }`. Publish refuses
   while a key the design shows is left at the library default ([checking.md](./checking.md)).

## The shape

Each top-level key styles one component. Most have **named styles**:

```json
"button": {
  "options": { "activeStyle": 0 },
  "styles": [
    { "name": "default", "button": "inline-flex items-center gap-2 px-4 py-2 rounded-[6px] bg-[#1f4e79] text-white hover:bg-[#163a5c]" },
    { "name": "plain",   "button": "inline-flex items-center gap-2 px-4 py-2 rounded-[6px] text-[#1f4e79] hover:bg-[#1f4e79]/10" }
  ]
}
```

A few are **flat**: the keys sit directly on the component (`dialog`, `field`, `label`, `logo`, `drawer`,
`icon`, `attribution`, `filters`). [primitives.md](./primitives.md) says which is which.

### How it merges with the library's default

- **`styles[0]` is merged over the default's `styles[0]`, key by key.** Give the keys you change; the rest keep
  the default. So give **every key the design shows**, or the default's look stays in that spot.
- **Other styles are matched by `name`.** A style named `plain` replaces the default's `plain`. A style the
  library has and you don't name stays as the library has it, and is picked by name, so its index doesn't
  matter. Keep your own order fixed: pages store a style's index.
- **A later style starts from your `styles[0]`** and changes only the keys it gives.
- **Objects merge deeply; lists merge by position.** To replace a sub-object or list outright, name it in
  `_replace` on the same style: `"_replace": ["sizes"]`. You need this for the grid sizes
  ([layout.md](./layout.md)) and for a band's `decorations`.
- **Keys are exact.** `navItem` is not `navitem`; `topNav` is not `topnav`. A key the component doesn't read is
  ignored without a word. When in doubt, use the reference here, never a name inferred from the markup.

### Values are literal

The site's CSS is compiled from the class strings themselves. Write every value out in full:
`bg-[#0b3d5c]`, `text-[15px]`, `font-['Harbor_Sans',system-ui,sans-serif]`. The design system's token classes
(`bg-primary`) mean nothing on the live site. [tokens_to_classes.md](./tokens_to_classes.md) is the conversion.

## Which design page feeds which keys

| Design page | Theme keys |
|---|---|
| `tokens.js`, `_shared.css` | the values behind every class; `fonts` |
| `theme.html` (type) | `textSettings`, `lexical` headings and paragraph |
| `theme.html` (icons) | the icon names set on `topnav`, `sidenav`, `multiselect`, `navigableMenu`, `map` |
| `layouts.html` (Layout variants) | `layout.styles`, `layout.options.topNav`, `layout.options.sideNav` |
| `layouts.html` (LayoutGroup variants, wrapper table) | `layoutGroup.styles`: `content`, `header`, `auth`, `footer`, `workbench`, ... |
| `layouts.html` (section width) | `pages.sectionArray.styles[0].layouts` |
| `grid.html` | `pages.sectionArray.styles[0]`: `container`, `gridSize`, `defaultSize`, `sizes`, `sectionPadding`, `defaultPaddingStep`, `paddings`, `borderSides`, `radiusCorners`, `backgrounds`, `gridviewItem` |
| `components.html` (navigation) | `topnav`, `sidenav`, `logo`, `navigableMenu`, and the `button` styles the navs use |
| `components.html` (each `data-primitive`) | the key of the same name |
| `patterns.html` | the same primitives together; `filters`, `attribution`, `table` pagination, `dialog` |
| example pages | nothing new: they show whether the keys above are right |

## What a theme can't do

- **Code.** A theme is data. No JSX, no `<`, no scripts, no `javascript:` URLs.
- **Stylesheet rules.** No `@font-face` or custom CSS beyond fonts loaded through `fonts`. A `_shared.css` rule
  that isn't a font must become classes, or be dropped.
- **New icons.** Name the library's icons only.
- **New structure.** The markup of each component is fixed. If the design needs a different tree, that is a
  component change for a developer.
