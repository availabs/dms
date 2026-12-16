# Theme, step 7: check it, preview it, fix what leaks

A theme is done when the live site looks like the design system: navigation, layout, bands, grid, sections and
controls. Check it three ways: the server's check, a walk through the preview, and the failure list below.

## `theme_check`

`theme_check { name, design? }` compares the draft with the design system. `design` is the design system's
static app (name, slug or id); leave it out when the site has one static app holding
`design-system/components.html`. It returns:

- **`problems`**: what a publish would refuse (a `<` in a value, a font host that isn't allowed, a `./` file the
  draft doesn't have, a name another site owns). Fix every one.
- **`warnings`**: the server's (a face with no `display`, say), and two kinds from the design system:
  - **a key the library doesn't read**: `topNav`, `TopNav` (it reads `topnav`), `sideNav`, `SideNav`
    (`sidenav`), `layoutgroup`, `LayoutGroup` (`layoutGroup`), `Layout` (`layout`), a top-level `sectionArray`
    (`pages.sectionArray`). Move it; as written it styles nothing.
  - **a key the design covers but the theme leaves at the library default**: `layout` and `layoutGroup` (from
    `layouts.html`), `pages.sectionArray` (from `grid.html`), `topnav` and `sidenav` (from the nav demos, and from
    any page's chrome marked `data-dms="topnav"` / `"sidenav"`), and every `data-primitive` on
    `components.html`. A key counts as left at the default when it is missing, empty, or only has styles with
    nothing but a `name`.
- **`design_system`**: `{ app, checked: true, keys_left_at_default: [...] }`, the design system it compared with
  and the keys named in those warnings; or `{ note }` saying why none was checked.
- the version a publish would make, the versions already published, and how many classes the site's CSS gets.

Treat every design warning as a problem unless you looked at the default and it matches the brand. The check
only sees whether a key is set, not whether it is right: the preview walk below is still needed.

`theme_publish` enforces this. While a key the design shows is left at the default, it refuses, naming the
keys (`theme_check` says the same in `publish`). Write them. For a key whose default you looked at and that suits
the brand, or that the site will never show (a `map` on a site with no maps), name it in
`theme_publish { name, keep_default: ["map"] }` and tell the user which keys you kept. A key the library doesn't
read (`topNav`) can't be kept: move it.

## `theme_preview`

`theme_preview { name, pattern?, page? }` returns a link that shows a page of the site with the draft in place
of its theme, for the signed-in user only. Give it to the user; if you can open pages yourself, open it too.

Pick a page that exercises the theme: one with a header band, content bands, several sections side by side, rich
text with headings and a list, and, if the site has data, a Card and a table. If no page does, build one first
([pages.md](../pages.md)) or ask the user for one. Then walk it:

| Look at | It should | If not, see |
|---|---|---|
| The page fill and body font | the brand's surface and face | `layout.outerWrapper` |
| The SideNav or TopNav | the brand's fill, items, active item | [navigation.md](./navigation.md) |
| An item under an open parent, when you are on its page | active at level 2; the parent's indicator open | `navitemSideActive_level_2`, `indicatorIconOpen` |
| The logo area | the site's name and mark, not "Admin" or the library's mark | `logo` |
| The phone width | the brand's menu button and menu | `mobileButtonStyle` and the `navMobile` button style |
| The bands | the design's surfaces; content beside the SideNav, not centered away | `layoutGroup`, `mr-auto` |
| Sections side by side | on the 12-column grid, with the brand's gutter | `pages.sectionArray` |
| A new section added in the editor | full width | `defaultSize` |
| Hovering a section in the editor | a brand-colored outline and Add pill | the edit-mode chrome keys |
| Rich text | headings, lists, quotes, links, rules as `theme.html` shows | `lexical` |
| Buttons, selects, tabs, switches, dialogs | as `components.html` shows | [primitives.md](./primitives.md) |

A preview doesn't show the draft's own files (fonts, logo image). They are served once the theme is published:
check them after `theme_publish` and `site_use_theme`, signed out too.

## Common failures

**The library's look leaks through.** The most common failure, and silent. A key left out keeps the default,
and the default is a different brand: its paper color and grain on the page, its rules between bands, its
monospace nav labels, its cobalt links. Fix by giving every key the design covers, not only the ones you
thought of. In particular:

- `layout.outerWrapper` left out: the page keeps the library's fill and grain.
- `layoutGroup` `content` without `"_replace": ["decorations"], "decorations": []`: the library's corner marks
  stay on every band.
- `logo` left out: the site is titled "Admin", with the library's mark.
- `button` chrome styles (`navMobile`, `modalCancel`, `modalDelete`, `drawerClose`, `menuTrigger`,
  `themeToggle`) left out: the default buttons show inside the brand's navs and dialogs.
- `navMobile` written without `lg:hidden` (or the breakpoint `mobileNavOpen` uses): the phone menu button shows
  beside the TopNav on the desktop too.
- the `textSettings` size ladder left out: Card cells authors style are in the library's faces.

**The navigation is left in the default look.** Keys written with the wrong names (`wrapper`, `menu`,
`menuItem`, `active`, `topNav`) are ignored. Use the exact keys in [navigation.md](./navigation.md), under
`topnav` and `sidenav`. And set the level-2 keys (`navitemSide_level_2`, `navitemSideActive_level_2`): they
outrank `navitemSide` for nested items, so leaving them out leaves nested items in the default look.

**No grid.** Sections stack in one column, or sit in a narrow centered column. Causes:
`pages.sectionArray` left out (the library grid is six columns, 1020 px, centered); `sizes` given without
`"_replace": ["sizes"]`; `defaultSize` missing, so new sections are one column wide; `container` and `gridSize`
disagreeing.

**A class does nothing.** A space inside `[...]` (`font-[Harbor Sans]`); a leading-zero opacity (`/05`); a class
built from parts; a token class from the design system (`bg-primary`) copied without converting. See
[tokens_to_classes.md](./tokens_to_classes.md).

**The hover outline or Add pill never appears in the editor.** `sectionEditHover` is missing
`absolute inset-0`, or `sectionEditWrapper` lost `group`. See [layout.md](./layout.md).

**A nested style has the wrong color.** A later style inherits from your `styles[0]`; give it the keys that
differ.

**Rich-text headings are in the wrong face.** `lexical.heading_h1..h6` not set: the library's values win over
`textSettings` inside rich text.

## Done when

1. `theme_check` reports no problems, and no warnings you haven't checked.
2. Every key the design system covers is set: `layout`, `layoutGroup` (every variant on `layouts.html`),
   `pages.sectionArray`, `topnav` and `sidenav` with their level-2 keys, `logo`, `textSettings`, `lexical`, and
   every `data-primitive` on `components.html`.
3. Every variant the design shows (button styles, band variants, Layout variants) is a named style.
4. The preview walk above passes, with the user.
5. After `theme_publish` and `site_use_theme`, a signed-out visit shows the fonts and logo.

To change the theme later: edit the draft, preview, publish again, then `site_use_theme`. A site keeps the
version it has until it is switched.
