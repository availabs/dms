# Adding an in-page-nav rail ("on this page" sidebar)

**Outcome:** give a page a sticky right- (or left-) hand rail that lists the page's
sections as jump links, highlights the section you're scrolled to (scroll-spy), and can
host authored "related" content below the nav — all author-toggleable and brand-themeable,
no per-page code.

This is the page pattern's in-page nav. It is a **distinct layout region** (an `<aside>`
beside the content), not a section on the content grid. Worked example: the MAP-21 page
`map_21` (2173915) in `npmrdsv5+npmrds_sub`.

---

## CLI / connector

| Step | CLI (repo or app folder) | Connector tool |
|---|---|---|
| Turn the rail on (`sidebar`) | `dms page update <page> --set sidebar=right` | not through the connector: no tool writes a page's own fields: ask the author to tick **Show Content Sidebar** in page settings |
| Label sections (`navLabel`, `anchorId`) | `dms section update <id> --set navLabel="…"` | `section_update { section, data: { navLabel: "…" } }` (keys of `data` other than the layout ones are written as given) |
| Custom rail content (the `sidebar` band) | add the band to `draft_section_groups`, then `dms section create <page> --data '{"group":"sidebar",…}'` | `section_add { page, group: "sidebar", … }` (makes the band when the page lacks it) |
| Pin the rail to a band (`railHost`) | `dms page update <page> --set draft_section_groups=<json>` | not through the connector: no tool writes a page's own fields or a band's flags |
| Theme the rail ([`pages.sectionGroup`](#theme-keys-pagessectiongroup)) | the theme file in the repo | `theme_draft_write` (`pages.sectionGroup`), then `theme_publish` |
| Look at it | a browser on `/edit/<slug>` | `page_screenshot { path, as_user: true }` (the draft); signed out after publishing |

## The four moving parts

| Part | Where | What |
|---|---|---|
| **Toggle** | page field `item.sidebar` = `'left'` / `'right'` / unset | turns the rail on + picks the side. Author UI: page settings → **"Show Content Sidebar"**. |
| **Nav items** | per-section field `navLabel` (+ optional `anchorId`) | a section with a `navLabel` shows in the rail and gets a clean DOM anchor id. Decoupled from `title`/`level`, so empty-title `h2`-headed sections work. Author UI: section menu → Display → **"Page Nav Label"**. |
| **Custom rail content** | a section group named `sidebar`, `position: 'sidebar'` | any section assigned to that group renders in the rail **below** the nav. Ordinary lexical/Card sections — fully editable. |
| **Styling** | theme `pages.sectionGroup.*` | the rail is themed entirely here (card, label, items, active state, the two-column layout). Brand overrides under its own `pages.sectionGroup`. |

Scroll-spy is automatic (a `useScrollSpy` IntersectionObserver in `InPageNav`); no wiring.

## Recipe (via the DMS CLI)

`navLabel`/`group` live on the **section component row** (the stored `draft_sections` are
just `{id, ref}`; the full section — incl. `group` = band id and `navLabel` — is hydrated
at render). So set `navLabel` on the section, not the page.

```bash
# 1. turn the rail on (right side)
dms page update <page> --set sidebar=right

# 2. label the sections you want in the nav (one per § header)
dms section update <sectionId> --set navLabel="Compliance snapshot"
#   anchorId is auto-slugged from navLabel; override with --set anchorId=custom-slug

# 3. (optional) custom rail content — add a `sidebar` group, then a section in it
#    add {name:'sidebar', position:'sidebar', index:N} to the page's
#    draft_section_groups AND section_groups (page update --set ...=<json>)
dms section create <page> --pattern <pat> --data '{"group":"sidebar", "element":{...}, ...}'
#    NB: give the full data (size/group/element/border/...) in --data, cloning a working
#    section's shape; --element-type alone gives an empty section of that type.
```

Draft-only: this never publishes. `navLabel`s set on **draft** rows show the rail in
**edit** mode; publish (humans do that) to carry them to the published view.

## Gating (which band the rail attaches to)

The rail renders next to ONE band, picked in this order (by the page pattern's section-group component):
1. a group flagged **`railHost: true`** — explicit, wins over everything (for pages whose first
   content band is a breadcrumb/header, not the main content; e.g. the sitemgmt Page QA page);
2. the group of the **first section carrying a `navLabel`** (`sections.find(s => s.navLabel)?.group`);
3. the first `position: 'content'` band, then the legacy `'default'` name.

(2) is robust to pages whose bands all share `position: 'content'` (differing only by `theme`),
where "first content band" would wrongly land on a header band.

**The rail-host band is at least one viewport tall when the brand's `contentRow` carries
`min-h-screen`** (transportny's does — see Theme keys). So don't move content OUT of the rail-host
band into a following full-width band to get it out from beside the rail: whatever stays behind
(if shorter than the viewport) leaves a blank gap above the moved band. Found 2026-09-23 moving the
Page QA tickets table below its Page-status rail — a ~500px gap under a short stories list; reverted.

## Theme keys (`pages.sectionGroup`)

Layout (owns the content↔rail two columns — **this lives in the pages theme, not the shared
`layoutGroup` style**; rendered inside the band, so a band that doesn't opt into a rail is
byte-identical):
- `contentRow` — the flex row wrapping `[content][rail]`. **Must be `items-stretch`** so the
  rail column is full band height and its inner `sticky` has room to pin (`items-start`
  collapses the column and kills sticky). transportny adds `min-h-screen`
  (in its theme's `pages.sectionGroup`), which floors the rail-host band at one viewport — see
  Gating for what that does to a short band.
- `contentCol` — `flex-1 min-w-0` (content takes the remaining width).
- `sideNavContainer1/2/3` — rail width + responsive (`hidden xl:block`), the **sticky**
  wrapper (`sticky top-[Npx] h-[calc(100vh-…)]` — tune `top` for the page header offset),
  and the vertical stack of rail blocks.

Nav card:
- `navWrapper` (card chrome), `navLabelText` (the label string; `''` hides the label),
  `navLabel` (label classes), `navList`.
- `navItemStyle` / `navItemActiveStyle` (since 2026-10-16) — the rows are `UI.Button`s, so these
  name **button styles** (`theme.button.styles[].name`), not class strings. Defaults: `'navRail'` /
  `'navRailOn'` (the active one is the scroll-spy highlight). Older brand themes that set class
  strings on `navItem` / `navItemActive` had those lifted into button styles of their own.

Defaults ship with the page pattern's section-group theme (label `"On this page"` in `t-metaXS`,
a hairline left rule on `navList`, the `navRail`/`navRailOn` button styles) so a site without a
brand `pages.sectionGroup` still gets a working rail. transportny's block is the worked brand example (white card, mono
"ON THIS PAGE" label, slate items, amber active).

## How it renders (library internals, for debugging)

- The section-group component renders `contentRow` → `[contentCol | rail]`; the rail is the
  `InPageNav` component plus the `sidebar`-group sections. A group counts as the sidebar group
  when `position === 'sidebar'` or `name === 'sidebar'`.
- `InPageNav` gets its active state from a `useScrollSpy` IntersectionObserver hook.
- `getInPageNav(item)` (page-pattern utils) collects the nav items: sections with a `navLabel`,
  plus the legacy branch (section titles at level 1). `slugifyAnchor(str)` turns a label into the
  anchor id.
- Each section with an `anchorId` gets `id={anchorId}` and `scroll-mt-36`, so a jump lands below
  the sticky page header.
- Pages built before `navLabel` existed still get a rail from the legacy title branch, so the
  change was backward compatible.
