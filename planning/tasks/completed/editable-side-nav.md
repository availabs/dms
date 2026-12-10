# Editable side + top nav: pages or custom links, per-link groups, set in the Pattern Editor

**Initiatives:** [dms_page_editor_admin](../../../../../planning/initiatives/dms_page_editor_admin.md) · **Status:** done · **Created by:** ssangdod@albany.edu · **Edited by:** —

**Topic:** patterns/admin · **Started:** 2026-12-07 · **Built:** 2026-12-07 (round 1 pushed b36a67c1) · **Completed:** 2026-12-08 (rounds 2 + 3 pushed; rounds 4 + 5 uncommitted)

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
- ~~Secondary items have no per-group visibility~~ done in round 2.
- Direction (owner 2026-12-08): move what the Theme tab does for a pattern into other tabs, then retire it. Left in
  the Theme tab: base theme (`selectedTheme`), layout styles + active style, each nav's active style, side nav
  `navDepth`, per-component settings, reset. Not removed yet.

## Round 2 (2026-12-07): top nav + per-link groups

Owner asks: "individual items should be authable, just like user menu"; "do the same for top nav"; top nav follows
today's setup (one shared custom list); top nav choices are none / pages / custom ("none" in the choice, not a
separate toggle). Mock synced (state D = top nav none).

- `menusTab.jsx`: sub-tabs user menu · side nav · **top nav** (`?menu=top_nav`), both nav tabs `sideNavEditor.jsx`
  with `target` = `sideNav` | `topNav`.
- `sideNavEditor.jsx`: per-target mode (`layout.options.<target>.nav`); top nav adds **none** = `topNav.size: 'none'`
  (the key Layout hides it by); pages/custom set the size back to the theme's own, else `'compact'`. Starts as the
  theme has it. Shared-list warning names the other nav (counted only while that nav shows). **Who sees it** per
  link / sub-link (everyone / only some groups, MultiSelect of `AuthAPI.getGroups`, `_restricted` draft-only),
  lock chip on rows, **preview as** (anyone / a group) with a hidden-links count, top-bar preview for the top nav.
  "sits under" now shows "top level" (named value; '' showed "Select…").
- Registry `admin.sideNavModes` → **`admin.navModes`** (registry.js, patterns/index.js, extension-points.md).
- `utils/nav.js`: `dataItemsNav` / `getChildNav` carry `groups`; new `filterNavByGroups(items, groups)`.
- `ui/components/Layout.jsx`: filters BOTH lists (main + secondary) by the viewer's groups, `viewAsUser ?? user`
  from `patterns/auth/context` (a React-only module), so every page type, the phone menus and the islands chrome
  get it. Signed-out = `['public']`, so only "everyone" links. Hides links only; the theme JSON still lists them.
- `ui/components/TopNav.jsx` + theme: a heading (no path / onClick / sub-items) renders as quiet text with the new
  `navLabel` key, not a dead link.

Verified on the rig (2026-12-07, DB restored after): side nav custom + heading + "Staff notes" gated to `Viewers`;
top nav: "none" preselected (theme off) → custom, share warning shown → row `topNav: secondary/compact`,
`groups: ["Viewers"]` on the item. `/plan/hazards`: admin and signed-out see no "Staff notes" in either nav, a
Viewers member sees it in both; top nav heading in the label style. Top nav back to none → no top nav on the page,
list card hidden in the editor. Datasets: top nav none/custom, side nav list only; auth: no nav sub-tabs.

## Round 3 (2026-12-08): side nav none, "widgets only", widget slots

Owner: mock 1 (side nav none) + 2 (widgets in this tab), then "build it. add widgets only for side nav and top nav";
the call-to-action needs its text and link settable. Mock synced.

- `sideNavEditor.jsx`: choices on BOTH navs are **none · pages · custom · widgets only** (datasets: none · custom ·
  widgets only). none = `<target>.size: 'none'`; widgets only = `<target>.nav: 'none'` (Layout's lookup gives no
  links). Any shown choice puts a `'none'` size back to the theme's own, else `'compact'`. Amber lines: both navs
  none ("Neither nav shows…", against the other nav's saved size); widgets only with no widgets ("…an empty bar").
- **Widgets card** under the links / pages (alone for widgets only): the two slots Layout renders, side
  `topMenu`/`bottomMenu`, top `leftMenu`/`rightMenu`. Add (registered, non-internal widgets not already in this nav),
  remove, up/down, **who sees it** (shared `whoSeesIt` with links), and the widget's **settings** as text fields.
  Saved as `{ type, options?, groups? }` (empty options/groups and `_` keys dropped), only when changed. Preview draws
  the slots (rail head/foot, bar ends) and counts hidden widgets with hidden links.
- `ui/widgets/index.jsx`: `registerWidget(name, { …, settings })`, settings `[{ key, label, placeholder?, help? }]`;
  plugin host comment + `documentation/extension-points.md` row updated.
- `ui/components/Layout.jsx`: `getMenu` filters slot entries by the viewer's groups (`filterNavByGroups`).
- App `src/widgets.js`: `NavCta` declares `label` (text) + `href` (link); empty = the theme's `navCta` key.

Verified on the rig (2026-12-08, DB restored after): side nav (pattern 15) shows the 4 choices and the theme's slots
(Logo · Theme Toggle, User Menu); added Nav call-to-action "Talk to us" → `/contact` for `Viewers`, saved; top nav
widgets only saved. `/plan/hazards`: a Viewers member gets the "Talk to us" link (href `/contact`) in the side nav;
admin and signed-out don't; the top nav shows no links. Both-none warning and empty-widgets warning shown.
Not checked: the widget slots in SideNavMobile (same `getMenu`), the islands chrome.

## Round 4 (2026-12-08): look + depth per nav

Owner: "add active style, sidenav depth (and if topnav has it then that too)". Built, then the mock synced.

- `sideNavEditor.jsx`: under the "shows" choice, **look** = `<target>.activeStyle`: the pattern theme's named
  `sidenav` / `topnav` styles (shown only when it has more than one), "the theme's default" deletes the key; saved by
  the style's name (by position for an unnamed one), and an old saved index shows as its style. **pages from** =
  `<target>.navDepth` (pages mode only): the whole tree (1, key deleted) / the section being viewed (2) / one level
  further down (3). The top nav gets depth too: Layout's `navs(topNav)` already passed it to `resolveNav`; the Theme
  tab only offered it for the side nav. The preview shows depth 2+ as on a page in the first section with sub-pages.
- Theme keys `lookRow`, `lookField`, `lookSelect`.
- Found: the Theme tab's top nav "Active Style" lists `theme.topNav.styles` (capital N), a key no theme has, so it
  only ever offered "default" / 0. Menus reads `topnav`, the key TopNav uses. Not fixed in the Theme tab.

Verified on the rig (2026-12-08, DB restored after): side nav look offers the default theme's default / admin /
icon rail; depth "the section being viewed" saved → `/plan/hazards` side nav lists Flooding, Overview, Drought
(Hazards' sub-pages); "icon rail" saved → the page's rail switches (`lg:pl-60` → `lg:pl-14`). The default theme has
one top nav style, so the top nav shows depth only.
Follow-ups: ~~the preview doesn't draw the chosen look~~ (round 5); the sidenav `admin` style (the admin chrome's) is offered to
authors as in the Theme tab; remove the nav controls from the Theme tab (same keys, two editors).

## Round 5 (2026-12-09): the preview draws the real nav

Owner: "the preview should reflect the selected look". The drawn imitation could only ever copy the default
theme, so the preview now renders the site's own components.

- `sideNavEditor.jsx`: the preview renders `UI.SideNav` / `UI.TopNav` inside a nested `ThemeContext` whose theme
  is `previewTheme` = `mergeTheme(selected theme, pattern row's theme)` (what getPatternTheme gives its pages), with
  `activeStyle` = the picked look. `navStyles` now reads that theme too, so a pattern's own styles are offered.
  Items are built as Layout's nav items (`path`, `icon`, `subMenus`); the first link carries `active` (the page
  being viewed) and the first with sub-links `defaultOpen`. Widgets render as their registered components (the
  pattern theme's `widgets` over the registry), each in a `PreviewBoundary` that falls back to the name chip if it
  throws or isn't registered. Clicks on links and buttons inside the preview are stopped (`onClickCapture`).
- Side nav: the frame has `[transform:translateZ(0)]`, which makes it the containing block for the rail's `fixed`
  column, so the rail sits in the frame. The rail is `max-lg:hidden` on a page, so below `lg` the frame hides and a
  note says the rail shows on wide screens.
- Top nav: its theme's breakpoints follow the window, so at the preview's width the links wrapped as they never do
  on a page. It's drawn at full size on a 1280×300 canvas (`TOP_CANVAS`) that scrolls sideways in the side column,
  opening scrolled to the bar's first visible item (a top nav centres its content; a layout effect finds the
  leftmost visible leaf under `nav`; the desktop items aren't `<a>`s, the hidden phone menu's are). Tried first and
  dropped on the owner's "preview on the side, not the bottom" (2026-12-10): full width under the editor scaled to
  fit, and in the side column scaled to fit (about 0.3, unreadable; at 1024 wide the links wrap anyway).
- Note "N of M links have no icon" when a look is picked and links lack icons (the icon rail draws them blank).
- Theme keys: `previewFrameSide`, `previewFrameTop`, `previewTopCanvas`, `previewNarrowNote`;
  the `previewRail*` / `previewBar*` / `previewLogo` keys are gone.
- Mock: imitates the three default side nav looks (icon rail: 56px tiles on well, logo mark only; admin: mono rows),
  marks the first link current, the top nav bar scrolls sideways at full size in the side column, and the same notes.

Verified on the rig (2026-12-09, DB restored after): side nav preview in default, icon rail and admin looks matches
each style (icon rail: tiles only; these pages have no icons, so 5 of 5 blank and the note shows); clicking a
preview link stays on the editor; top nav preview (2026-12-10: in the side column, opening on "Introduction") matches `/plan/hazards`' real top nav (one row,
Introduction / Hazards dropdowns); no console errors. Limits: the preview inherits the admin's colour tokens, not
a brand's page wrapper; widgets render live (the user menu is the signed-in admin's).

Answered (owner asked, 2026-12-09): the Theme tab sets depth as a free-text "SideNav Menu Depth" (side nav only).
`size` has two values that matter, `'none'` (hidden) and anything else; 'compact' / 'full' in older themes are
leftovers that nothing reads. The "look" (activeStyle) is the only width/style switch. No top nav look in the
default or Tessera themes: each has one `topnav` style, and the control shows only with two or more (Community
Indicators v4, FUSION v5.3, MitigateNY and Tributary define several).

## Testing checklist

See Verification above.
