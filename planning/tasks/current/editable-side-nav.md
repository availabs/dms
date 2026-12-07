# Editable side nav: primary (pages) or secondary (custom links), set in the Pattern Editor

**Initiatives:** [dms_page_editor_admin](../../../../../planning/initiatives/dms_page_editor_admin.md) · **Status:** built · **Created by:** ssangdod@albany.edu · **Edited by:** —

**Topic:** patterns/admin · **Started:** 2026-12-07 · **Built:** 2026-12-07 (uncommitted)

## Objective

Let an author choose, per pattern, what the side nav shows, and edit the custom list without touching theme
JSON:

- **Primary nav**: generated on the fly from the pattern's pages (today's default; title, order, nesting and
  hide-in-nav come from the Pages tab). Shown read-only.
- **Secondary nav**: a hand-edited list of links, headings and one level of sub-links.

The editor lives in the Pattern Editor's **User Menu** tab, which becomes **Menus** with two sub-tabs: *user
menu* (unchanged) and *side nav* (new). Tab path stays `user_menu`.

The old theme editor had this (`patterns/page/pages/manager/design.jsx` + `themeOptions.js`, deleted in
`70a871ee`): a `secondaryNav.navItems` "menu" control and a `sideNav.nav` select. The render side never went
away, so this is an editor only. No new data model.

## Mockup

`src/themes/tessera/design_system_v6/pages/admin-pattern-side-nav.html` (linked from `ds-nav.js`). Approved
2026-12-07 with the decisions below; synced with the build afterwards (no page-link tracking, no "viewing"
picker, datasets state, "shows after a reload").

## What already exists (render side)

| Piece | Where |
|---|---|
| `layout.options.sideNav.nav` = `'main'` \| `'secondary'` picks the list (`topNav.nav` likewise) | `ui/components/Layout.jsx` `navs()` |
| Secondary items from `theme.navOptions.secondaryNav.navItems`, shaped by `dataItemsNav` | page `view.jsx`, `edit/index.jsx`, `error.jsx`, `PageStatePanel`; datasets `SourcePage`, `CreatePage`, `SettingsPage`, `DatasetsList`, `UdaTasks`, `UdaTaskPage`, `dataTypes/default/error.jsx` |
| Islands chrome carries `secondNav` | `view.jsx` → `render/islands/ClientChrome.jsx` |
| Item shape: `{id, name|title, index, icon, parent, url_slug, rootPath, type:'label', className, hide_in_nav, published}` | `utils/nav.js` `dataItemsNav` / `getChildNav` / `navPath` |
| Theme tab still has the `SideNav Menu` / `TopNav Menu` selects | `ui/components/Layout.theme.jsx` `layoutSettings` |
| Themes shipping a default secondary list | `src/themes/catalyst/theme.jsx`, `src/themes/tessera/tessera-theme-v6.js` |

## Owner decisions (2026-12-07)

1. A saved secondary list **replaces** the theme's, never merges (`_replace: ['navItems']`).
2. Secondary nav is only for **page and datasets** patterns.
3. **No page-link tracking.** The author keeps secondary-nav URLs right; no `page_id`, no "page moved" flags.
4. **Datasets: no primary option** (it has no page list).
5. **Theme tab: leave it** (its SideNav Menu select stays; both write `sideNav.nav`).
6. **No live update.** A save shows after a reload; the saved note says so.

## Storage (all on the pattern row's `theme`)

```
theme.layout.options.sideNav.nav        'main' | 'secondary'
theme.navOptions.secondaryNav.navItems  [navItem]
theme.navOptions.secondaryNav._replace  ['navItems']
navItem: { id, name, index, icon?, parent?,
           url_slug             → a page of this pattern (a slug; the author keeps it right)
           url_slug + rootPath  → a site path outside the pattern (/data)
           url_slug = https://… → another site
           type: 'label'        → a heading, no link }
```

Switching back to primary keeps the saved list (only `sideNav.nav` changes), so switching again restores it.

## Loopholes found (resolution in brackets)

1. **Positional merge with the theme's own list.** `mergeTheme` lodash-merges arrays by index, so a pattern's
   3-item list over catalyst's 2-item list mixes fields (same bug the user menu hit). Write
   `secondaryNav._replace: ['navItems']` on save. [done]
2. **Not every pattern renders a secondary nav.** Only page + datasets pass `secondNav` to `Layout`; admin,
   auth, qa, mapeditor, chat don't, so "secondary" there gives an empty rail. Add a registry capability flag
   (`admin.sideNav: true` on page + datasets; plugins opt in), check the flag, never the type name. Pattern
   types without it show state C of the mock (user menu only). [done: `admin.sideNavModes`]
3. **Datasets' primary nav is empty.** Its `Layout` gets `navItems={[]}`, so "primary" renders nothing there.
   Either hide the primary option for datasets (capability: `admin.sideNav: 'secondaryOnly'`) or define a
   primary list for it. [done: hidden, owner]
4. **Stale page links.** Items store `url_slug`; renaming a page breaks the link silently. Store `page_id` too
   and flag "page moved" / "page not found" in the editor (mock shows both). [won't do: the author keeps links right, owner]
5. **`dataItemsNav` sorts its input in place** (`dataItems.sort(...)`), mutating the theme object's array.
   Copy before sorting. [done]
6. **Ordering needs `index`.** `dataItemsNav` sorts by `index`; the editor must write `index` = position (and
   per-parent positions for children), or saved order is ignored. [done]
7. **`published: 'draft'` hides an item** in view mode. The editor never writes `published`; strip it. [done]
8. **Empty secondary list** gives an empty rail. Block save until there's a link, or the mode is primary. [done]
9. **Two editors write `sideNav.nav`.** The Theme tab's `SideNav Menu` select and this tab. The Theme tab seeds
   its whole draft from the row at mount and saves the whole theme, so a stale Theme-tab draft can undo a save
   made here. Keep one writer: remove `sideNav.nav` from `layoutSettings` (point to the Menus tab), or have the
   Theme tab re-read before save. [left as is, owner]
10. **Top nav may show the same list** (`topNav.nav: 'secondary'`). Say so in the editor (mock state D). [done]
11. **No live update.** Routes and themes build once per load, so a save shows after a reload. The user menu
    solved this with `SiteUserMenuContext`; do the same for the pattern's secondary nav, or accept a reload
    and say "shows after reload" in the saved note. [reload, owner]
12. **No per-group visibility.** Unlike user-menu links, secondary items have no `groups`, so a link to a
    restricted page shows to everyone (the page itself still refuses). Out of scope for v1; note it. [noted]
13. **Edit mode.** `edit/index.jsx` passes `edit=true`, so page links get the `/edit` prefix, while `rootPath`
    and URLs don't. Correct, but worth a line in the editor help.
14. **Removal semantics.** Server edits are JSON merge-patch, so clearing the list needs `navItems: null`, not
    a missing key (same as `themeWithOwnMenu` in `userMenuEditor.jsx`).
15. **Per-page overrides.** A page's own `theme.layout.options.sideNav` (settingsPane writes `size`) merges
    over the pattern's. Fine today (only `size`), but a page-level `nav` would beat this tab silently.

## What was built

- `patterns/admin/pages/patternEditor/menusTab.jsx` — the tab (renamed **Menus**, path `user_menu` kept): sub-tabs
  *user menu* / *side nav* via `?menu=`; the side nav sub-tab only when the type's registry entry has
  `admin.sideNavModes`.
- `menusHeader.jsx` — the shared header (title, subtitle, scope pill, actions, sub-tabs); `userMenuEditor.jsx`
  now uses it (its own `Header` removed, behaviour unchanged).
- `sideNavEditor.{jsx,theme.js}` (theme key `admin.sideNavEditor`, starts from `userMenuEditorTheme`):
  primary = read-only page tree (+ "not in the nav" list, "start a secondary nav from these pages");
  secondary = links / headings / one level of sub-links, kinds *a page here* (picker that fills the slug, plus the
  slug input) · *a site path* (`rootPath`) · *another site*; icon picker; drag / up / down; "copy from pages"
  (asks before replacing a list); live rail preview; save blocked on an empty or incomplete list; top-nav-also-
  secondary warning. Read-only without `edit-pattern` on the pattern.
- Save writes `layout.options.sideNav.nav` and, in secondary, `navOptions.secondaryNav.{navItems,_replace}`.
  **Loophole found while building:** `getPatternTheme` uses a pattern's `layout.options` wholesale when it has
  any, so writing only `sideNav.nav` into a pattern without them would drop the theme's top nav, side nav size
  and menus. The save copies the theme's layout options in first (as the Theme tab does).
- Registry: `admin.sideNavModes` documented in `patterns/registry.js`, set on page (`['main','secondary']`) and
  datasets (`['secondary']`), row in `documentation/extension-points.md`.
- Tab renamed in `patternEditor/index.jsx` and the admin sidenav (`patterns/admin/siteConfig.jsx`).
- **Bug fixed, `utils/nav.js` `getChildNav`:** children were named from `title` only (the page field), so every
  AUTHORED sub-link (`name`) was nameless and dropped by `.filter(d => d.name)`. Now `d.title || d.name`. This
  affected any theme/pattern secondary list with `parent` before today.
- `utils/nav.js` `dataItemsNav` sorts a copy (it sorted the theme's shared array in place).
- `ui/components/SideNav.jsx`: a label row with no `className` (and no style `navLabel`) now takes the style's
  existing-but-unused `sectionHeading` token before falling back to `navItemContent`. Changes the look of any
  existing secondary-nav label without a className (rare: authored labels carry one).

## Verification (2026-12-07, local rig :3458 sqlite + Vite :5197; rig DB restored afterwards)

- [x] Page pattern (Millbrook Plan, 15): sub-tabs shown; primary tree matches pages (drafts / hidden listed apart)
- [x] Secondary: copy from pages + heading + site-path link, save → row has `nav: secondary`, per-level `index`,
      `rootPath`, `_replace: ['navItems']`
- [x] `/plan/hazards` + `/plan/flooding`: rail shows the list; links `/plan/<slug>`, site path → full root URL;
      sub-links open under Hazards with Flooding active; heading in the v6 heading style
- [x] Switch back to primary: `nav: main`, list kept (10 items), comes back when switching again
- [x] Datasets (4): no primary option, notice, save blocked while empty; saved list renders on `/datasets`
- [x] Auth (2): no side nav sub-tab
- [x] `getPatternTheme` with a theme list of 2 + pattern list of 1: `_replace` → only the pattern's; without it
      (old behaviour) the theme's 2nd item and its `className` leaked in
- [ ] Mobile drawer (SideNavMobile) not checked by hand; it reads the same `navs(sideNav)` list
- [ ] Not checked: edit mode `/plan/edit/...` prefixes (code path unchanged: `navPath` with `edit`)

## Not done / follow-ups

- Switching sub-tabs with unsaved changes drops them without asking (same as switching Pattern Editor tabs).
- Secondary items have no per-group visibility (user-menu links do). Out of scope.

## Testing checklist

See Verification above.
