# Traversing a DMS page (any pattern, any theme)

A map of what a rendered DMS page actually looks like in the DOM, plus the
core-library edit-mode state machine every page section shares — regardless
of pattern (`page`, `datasets`, `qa`, …) or theme. This is the generic
counterpart to [`traversing-report-pages.md`](./traversing-report-pages.md),
which covers NPMRDS's `ReportRouteList`/Dynamic Reports specifics on top of
this shell. If you're navigating a DMS page live via `claude-in-chrome` (or
writing a Playwright script) for ANY reason — not just reports — read this
first.

**This is a living document.** The section/menu shell described here is core
`@availabs/dms` code shared by every page pattern and theme, but it has
non-obvious gating behavior that is easy to re-discover the hard way. Every
time you verify something in a page's UI and learn a fact that isn't already
written down here — a new selector, a new gotcha, a tool trade-off that
surprised you — **add it before moving on**, in the same session. A stale
version of this doc is worse than no doc, because it reads as authoritative.
If you find a claim below that no longer matches the code, fix it in place
rather than leaving it to rot.

## CLI / connector

This skill is about driving a page in a browser (Playwright or claude-in-chrome). Through the connector the only view of a page is a picture.

| Step | CLI (repo or app folder) | Connector tool |
|---|---|---|
| Read a page's sections | `dms page dump <slug> --sections` | `page_read { page }` (the draft) |
| See the page | Playwright, claude-in-chrome | `page_screenshot { path, as_user? }` |
| Open edit mode, the Settings menu, a section's edit state | Playwright, claude-in-chrome | not through the connector: `page_screenshot` only looks; it can't click, open edit mode or read the DOM |

## 1. The page → section shell (DOM map)

A page's body (inside a `LayoutGroup`/`sectionGroup`) is one `sectionArray`
component per named section group. `sectionArray.jsx` renders a CSS grid:

```
div.<sectionArray container classes>              (grid, e.g. "grid grid-cols-6")
  div#<section.id>                                (theme sectionViewWrapper/sectionEditWrapper —
                                                     NB ids are numeric, so in CSS/Playwright select
                                                     with `[id="1969285"]`, not `#1969285` —
                                                     literally "relative group" in this theme; the
                                                     `group` class is what makes hover-reveal work.
                                                     THIS is the div.relative.group a DOM census
                                                     keys its per-section count on.)
    div.<sectionChrome classes>                    (inner "card" box: border/radius/bg/shadow —
                                                     content padding is the CHILD component's concern,
                                                     not this wrapper's)
      <SectionView> or <SectionEdit>               (see below)
```

Both `SectionView` and `SectionEdit` (the page pattern's `section.jsx`, in its sections components)
render the same shape:

```
div                                                (theme.wrapper — EMPTY by default; don't confuse
                                                     this with sectionArray's "relative group" wrapper
                                                     one level up, which is the one that matters)
  div.<theme.topBar>
    div.<theme.menuPosition>                       (absolute top-[5px] right-[5px])
      <NavigableMenu title="Settings">             (the "⋮" trigger — see §2)
  div#<slugified-title>.font-display...            (title row — ONLY if a title/tags/help-text
                                                     exists; see the note on `.font-display` below)
  div.<theme.headerExtensionsRow>                  (site-registered inline extras — only if
                                                     registered for this component type; independent
                                                     of whether the title row rendered)
  div.<theme.contentWrapper>
    <Component.ViewComp/EditComp>                  (the actual Card / Graph / Map / Spreadsheet /
                                                     custom component — this is where each
                                                     component-specific skill picks up)
```

**`.font-display` is not a themed heading style** — it's a literal, hardcoded
Tailwind class on the title row's wrapper `div`, written directly in both
`section.jsx` (SectionEdit's inline header) and `section_components.jsx`
(`ViewSectionHeader`, used by SectionView). It is NOT part of
`theme.heading[level]` (that only styles the text inside). Because it's
hardcoded rather than theme-driven, `div.font-display` is a reliable
title-row selector across every site/theme built on this library.

Sections with no title/tags/help-text skip the header row entirely
(`showHeader` is false) but still render `headerExtensionsRow` if one is
registered — don't assume "no `.font-display`" means "no header extension."

## 2. The Settings menu (`NavigableMenu`) — one universal tree

Every section's "⋮" popup, regardless of component type, is the same
`ui/components/navigableMenu` component fed a config tree built fresh per
render by `getSectionMenuItems()` (`sectionMenu.jsx`). Assembly order:

top action pills (copy link / copy / paste / move / refresh / save / cancel /
**edit pencil**) → **Type** (component-type switcher) → `<Component> Settings`
(the registry's `controls`) → Component Interactions → Templates → **Dataset**
(Source/Version, with **Join**, **Comparison Series**, **Pivot** nested inside
it) → **Columns** → any site-registered extension menus (keyed off the
component name) → **Filters** → **Display** (title/level/tags/nav label/anchor
id/help text/hide) → **Layout** (size, rowspan, border, radius, background,
shadow, permissions) → **Delete**.

A node with a dynamic `name` (a count, a variant label) needs an explicit
stable `id` — `flattenConfig` keys the whole flattened tree by `id || name`
**globally**, so a name that changes mid-session (or collides with a sibling)
gets re-keyed to a random id on the next flatten, which silently blanks or
back-navigates-wrong on that submenu. This has broken real menus (comparison-
series variants, a dynamic-count nav item) — if you're building a menu item
whose `name` isn't a fixed string, give it an `id`.

### The single most-tripped-over gotcha: two different "edit" states

Visiting `/edit/<slug>` puts **every** section into `<SectionView>` with
`editPageMode=true` — a page-level "rearrange sections" mode. Internally,
that section's own `isEdit` is still `false`. In this state the Settings menu
shows only the reduced set (**Type, Dataset, Layout, Delete** — no Measure,
no Columns, no Filters), and no `headerExtensionsRow` content that's gated on
`isEdit` will render. **This is also true of any custom section component
that reads `props.isEdit`** (dataWrapper's per-section flag) to gate its own
mutation UI — e.g. a section with add/remove/reorder controls of its own will
render those controls only once the section is in this true edit state, not
merely because the page is open at `/edit/...`. A component that instead
reads `PageContext`'s page-level `editPageMode` for that same purpose is
diverging from the platform convention (confirmed a real instance of exactly
this in NPMRDS's `ReportRouteList`, fixed 2026-08).

To reach **true** edit mode for one specific section: open that section's
Settings popup, then click the **pencil "Edit"** pill in the top action row.
That calls `onEdit` → `sectionArray.jsx`'s `update(i)` → sets `edit.index = i`,
which swaps **only that one section** to `<SectionEdit>` (`isEdit: true`).
Only now does the Settings menu expand to the full list, and any
`isEdit`-gated content (a custom component's own mutation controls, Measure
Picker, etc.) appears. Only one section can be in true edit mode at a time. A
pick made here (Measure Picker, filters, a custom component's own edits, etc.)
lives in local draft state until you click the floppy-disk **Save** pill —
navigating away, or clicking the orange **Cancel** pill, discards it without
persisting anything.

**A section NOT in true edit mode is not read-only for persistence purposes — it just has a
different write channel, easy to miss.** `SectionView` still receives a real, working `onChange`
prop (`sectionArray.jsx`'s `saveIndex`, wired at `sectionArray.jsx:403`) — this is how the reduced
Settings menu's Layout/Delete/hide-in-view controls, and drag-reorder (`moveItem`), already mutate
`draft_sections` without ever entering `SectionEdit`. The header-extension builder ctx
(`section.jsx`'s `getSectionHeaderExtensions(...).flatMap(build => build({...}))` call, both the
`SectionEdit` version ~line 251 and the `SectionView` version ~line 481) hands every builder this
same `actions.updateAttribute`/`sectionState.value` — a theme's header-extension component can call
`actions.updateAttribute('element', {...value.element, 'element-data': JSON.stringify(nextState)})`
and have it persist through this exact channel while mounted under `SectionView`, with zero
pencil-click. What does **not** work under `SectionView` is `dwAPI.setState` — `dataWrapper`'s `View`
variant hardcodes its own internal `isEdit = false`, and its Save-effect (the dataWrapper index's
only `onChange(serialized)` call) is gated `if (!isEdit) return` — dead code in `View` regardless of
what real `onChange` prop was passed in from above. A component reading `props.isEdit`/
`Boolean(onChange)` to gate whether it can mutate AT ALL is a separate, valid design choice (see e.g.
[`ReportRouteList/README.md`](./examples/themes/transportny/components/ReportRouteList/README.md)'s `sectionEditorOpen`) — but if a component wants live-editable
header-extension controls that work whenever the PAGE is in edit mode, independent of this section's
own pencil, `actions.updateAttribute` is the channel that makes that possible with zero `dms`-core
change. Found 2026-08-19 triaging NPMRDS's QuickControls pill row (TransportNY report-authoring UX
overhaul).

**In true edit mode a Card's cells each get their own ≡ button** (the per-column menu: Column Type,
Hide when empty, Tooltip column, Col Span…), with the same look as the section's. The section's own
trigger is the top-most button in the section; a cell's menu is headed by the column's name, so check
that heading before picking a setting. Close one menu (Escape, then a click on blank page) before
opening the next: a second trigger click toggles instead. The settings popup opens to the right of a
full-width section and is clipped in a window narrower than about 2,000px, so drive it in a wide
viewport (2400 worked) or by DOM click. Found 2026-12-21 clicking through the join conditions editor.

**Distinguish this from Publish/Discard at the bottom of the page.** Even
after clicking "Save" on one section, that section's config change is only
written to `draft_sections` — it isn't visible to a viewer of the published
page until the page-level **Publish** button is clicked (or reverted via
**Discard**, which resets `draft_sections` back to a clone of the live
`sections`). This draft/publish cycle governs page STRUCTURE only (`sections`/
`draft_sections`, `section_groups`, `dataSources` — see `editFunctions.jsx`'s
`publish()`/`discardChanges()`, which touch nothing else). It has **no
bearing on dataset content** — a Card/Spreadsheet row add/edit/remove (or any
custom component's own dataset-row mutation) calls `apiUpdate` immediately,
straight to the bound dataset's own row/table, with zero staging and no
undo, regardless of whether the page is ever published. Don't conflate "this
section needs its own edit-pencil click before mutating" (true, and the thing
most custom components get wrong) with "content edits go through Publish/
Discard" (false — no dataset-content edit anywhere in DMS does).

**Known live bug, not yet fixed**: in View mode, the Settings trigger button
uses `btnVisibleOnGroupHover={true}`, which composes theme classes as
`hidden group-hover:flex` + a `buttonHidden` override of `sm:hidden`. Tailwind's
responsive-variant ordering makes `sm:hidden` win at ≥640px — so on any normal
desktop viewport the gear is `display:none` regardless of hover, confirmed via
`getComputedStyle`. Practical consequence for browser automation: a plain
`hover` action at approximately the right coordinate often reveals nothing,
and a `find`/`computer` click can land on the WRONG nearby element (an
adjacent section's own "insert new section here" `+` button looks identical
— an icon-only `button` with no accessible name — and both can sit within a
few pixels of each other). Workarounds:
- Prefer `find` with a specific description ("Settings/triple-dot menu button
  for the `<Component Type>` section, not the add-section '+' button") over
  guessing coordinates from a screenshot — it locates the element even though
  it's visually hidden, and re-run it fresh after each click since element
  refs are not stable across DOM changes.
- After clicking, always verify you got the RIGHT popup before proceeding —
  check the "Type" row in the resulting Settings popup matches the component
  you meant to edit (e.g. `ReportRouteList`, not `Rich Text`/`lexical`) before
  trusting anything else in it.
- Playwright / `javascript_tool`: bypass Playwright's visibility-gated
  `.click()` with a native DOM click —
  `document.querySelectorAll('button')` filtered to `display:none`, click the
  one inside the section you want (first-in-DOM-order if there's only one
  section on the page).
- The Settings popup's own action pills (the pencil **Edit**, Save, Cancel,
  Move, Refresh) are icon-only `UI.Button`s from `ActionBtn`
  (`section_components.jsx`): they carry `title`/`aria-label` but **no inner
  text**, so `getByText('Edit')` finds nothing. Select by `[title="Edit"]`
  (or `getByRole('button', { name: 'Edit' })` — the aria-label) and click
  natively. The menu's config rows below them are `div`s with onClick
  (`NavigableMenu`), not buttons — same native-click treatment. Found
  2026-12-04 driving the #110 repro (Firefox/Playwright, guide edit page).
- `claude-in-chrome`: if `computer` click fails silently or lands on the
  wrong element, fall back to the same `javascript_tool` native-click
  approach.

**Related but distinct bug, found 2026-08-05: a component placed in the `sidebar` section group
renders its Settings trigger at the wrong screen position entirely**, not just hidden. The trigger's
`menuPosition` div (`absolute top-2 right-2`) escapes to a containing block far wider than the
sidebar rail — confirmed live on `ReportRouteList`'s own trigger, which rendered ~150-300px to the
*right* of its actual card, overlapping unrelated main-content sections. The popup itself still opens
in the right place once clicked (it doesn't inherit the trigger's mispositioning), so this is a
click-target bug, not a rendering bug in the popup. Two ways to actually land the click:
- Give the card a real `hover` action first (`computer`'s `hover`, at a point inside the section's own
  card) to force `group-hover:flex`, THEN query for the now-`display:flex` button (filter
  `getComputedStyle(b).display !== 'none'`) and click its real coordinates — confirmed this makes the
  trigger briefly render at its *intended* position relative to the hovered card.
- Or skip coordinates entirely: walk up from a known text node inside the component (e.g. its title)
  to the section's outer wrapper, `querySelector('[class*="absolute"][class*="top-2"][class*="right-2"] button')`
  inside it, and call `.click()` directly — works regardless of `display:none` or mispositioning,
  since a programmatic `.click()` doesn't care about either.
Not yet root-caused (the whole main-content grid's sections don't hit this — only sidebar-placed
ones so far observed) and not fixed; flagged for whoever touches `sectionGroup.jsx`'s rail rendering
next. Found during the TransportNY dynamic-reports "Route Row visual redesign" work.

## 3. Charts (`avl-graph`)

Every chart type (`BarGraph`, `LineGraph`, `PieGraph`, `TreemapGraph`,
`SunburstGraph`, `GridGraph`) renders the identical shape:

```
div.avl-graph-container
  svg.avl-graph        (class list is literally "w-full h-full block avl-graph <extra>")
```

A blank/broken chart still has this element — an empty `<svg class="avl-graph">`
with zero `path`/`rect`/`circle` children. Distinguishing "no svg at all
(section never rendered / component crashed)" from "svg present but empty
(rendered, but the query returned nothing or a display setting hid it)" is
the actual diagnostic signal — check both, don't stop at "svg exists."

Chart-type-specific authoring details (measure picks, comparison-series
fan-out, the axis/categorize binding model) belong in
[`authoring-graphs.md`](./authoring-graphs.md) and
[`difference-graphs.md`](./difference-graphs.md), not here — this doc only
covers the DOM shape you'd query for.

## 3b. Editable Spreadsheet cells (`allowEditInView` grids) — driving them in automation

Learned on the MNY worklists build (2026-08-31), verified on `mny-inventory`-styled grids:

- **Single click SELECTS the cell** (blue ring), it does not edit. The editor opens on
  **DOUBLE-CLICK** (`TableCell.onDoubleClick`). For a select-type column the editor is a
  closed picker whose placeholder is `Select…` — with a **UNICODE ellipsis (U+2026)**, so
  `getByText("Select...")` never matches; click that trigger to open the option menu, then
  click the option text (a `priority_tier` option is a badge + short-label composite — match
  on the short label, e.g. "Important but Secondary Priority").
- **liveEdit saves ~500ms after the pick** (debounced). Wait ≥1s before asserting, and
  verify with `dms dataset query` — never trust the pill alone.
- **The pagination footer ("Rows 1 to N of M") only renders when M > pageSize**; for a
  filtered result inside one page, count `.group\/row` elements instead. Also rendered-row
  count lags/virtualizes (~25 shown of 30) — the footer's M is the truth when present.
- **Edit-mode section chrome can swallow real clicks** on interactive cells (a
  `filter_control` toggle's checkbox at one position ignored mouse clicks while an identical
  toggle lower on the page worked; invoking the input's React `onChange` via
  `__reactProps$…` proved the wiring). Re-verify physical clicks in VIEW mode post-publish
  before filing a bug.
- **A row-update writes only writable source fields** (since 2026-08-31): `editableColumns`
  excludes selectOnly/calculated/static/formula columns and whitespace (expression) names.
  Before that fix, every liveEdit pick merged every section column — including whole SQL
  expression strings as keys — into the row's data JSONB.

## 3c. The page edit pane (Settings / Pages / Publish) — driving it in automation

Found 2026-10-22 (permissions live pass with a Playwright flow script, tessera_v6 default theme):

- The pane buttons on `/edit/<slug>` are `div[title="Settings"]`, `Filters`, `Section Groups`, `Pages`, `History`,
  `Permissions` (the page pattern's edit pane). Each is filtered by its own permission (`edit-page`,
  `edit-page-params`, `edit-page`, `create-page`, none, `edit-page-permissions`), so the set shown is a quick read
  of what the signed-in user may do. The bar shows nothing at all without `edit-page` or `edit-page-permissions`.
- Settings pane toggles are `[role=switch]` with the label in the parent's text, in v6 lower case ("Show in footer",
  "Show in nav", "Cover page"); select by `parentElement.innerText`, not by the old "Show in Footer" label.
  Settings save live (no draft), so they never enable Publish.
- Publish is a button whose text is `Publish` or `No Changes` (disabled); it renders only with `publish-page`.
  It enables when `published === 'draft'` or `has_changes` is set.
- `+ page` (Pages pane) opens the template picker: cards are `div`s (click the card text, e.g. "Blank…") and the
  confirm is a **span** "Create Page", not a button.
- Page delete (2026-11-16, checked with Playwright scripts against the pane and the admin): in the v6 Pages pane, a row is the
  parent of `a:text-is("<title>")`; hover it, click its last `span` (the ⋯ menu), then the last exact-text `Delete`.
  The confirm is `[role=dialog]` with a `Delete` button (disabled when a listed page is blocked). In the admin
  Pages tab (`/list/manage_pattern/<patternId>/pages`) rows are NOT `tr`s: take the text node's nearest ancestor
  holding `button[aria-label="More actions"]`. Both send ONE `dms.data.delete` `/graph` call with every id.
  On a rig without the `test_dama` container (:5499) every revalidation logs an unhandled rejection
  `Array(2)` (`uda … sources length` ECONNREFUSED): environmental, not the delete.
- With sync on, the editor's writes go through `POST /sync/push` (`{action, item: {app, type, id, data}}`, `data`
  a JSON **string**), not `/graph` calls; capture both. Publish sends a `|page-edit` history create, component
  creates, then the page update.

## 4. Known state-machine / URL gotchas (check this list before concluding a bug)

- **Subdomain routing OR path-mount routing — check the pattern's actual mount, don't assume.**
  A pattern's primary mount is either `{subdomain, base_url:'/'}` (page lives at
  `http://<subdomain>.localhost:5173/<slug>`) or `{subdomain:'www', base_url:'/<mount>'}` (page
  lives at `http://www.localhost:5173/<mount>/<slug>`) — `dms pattern show <pattern-name>` gives
  the truth (`subdomain`/`base_url` fields), don't hardcode either shape from memory or from an
  older doc. Bare `localhost:5173/<slug>` (no subdomain, no mount) resolves to the default/landing
  pattern instead (zero data-loading traffic fires; easy to misread as "the page never loads its
  sections"). **`npmrds_sub` moved from the `npmrds` subdomain to the `www:/npmrds` path-mount on
  2026-09-02** (part of the broader TransportNY subdomain→path consolidation, with mount-aware
  links) — any doc or
  script still hardcoding `npmrds.localhost:5173` is stale; the live URL is
  `www.localhost:5173/npmrds/<slug>` (edit: `www.localhost:5173/npmrds/edit/<slug>`). A stale
  subdomain host may still 200 (the pattern's `locations` can carry the old subdomain as a
  secondary mount) — don't treat "it loads" as proof it's the current canonical URL; check
  `dms pattern show` if in doubt. This applies per-pattern: don't assume every subdomain migrated
  just because npmrds_sub did.
- **The repo `.env` can override your throwaway vite's site.** dms-template's `.env`
  carries `VITE_DMS_TYPE=dev2` (npmrdsv5 QA); a QA vite for a `prod`-type site launched
  without an explicit `VITE_DMS_TYPE=prod` loads `<app>+dev2:site` → EVERY route 404s with
  zero console errors. Diagnose by watching the first `/graph` request's site key
  (2026-08-31, mitigat-ny-prod).
- **Edit URL puts `edit` first**: `/edit/<slug>`, not `<slug>/edit`. The wrong
  shape silently falls back to the site's default/index page.
- **On the multi-tenant hub (SSR dev, `npm run hub`), a direct load of an edit URL bounces to `/`,
  even with a valid seeded token.** The server render has no session, so the edit route redirects
  before the client reads `userToken` from localStorage. Load `/` first, then navigate in-app (click
  the TopNav edit link, `a[href="/edit/"]`); the client-side navigation keeps `/edit/`. The pattern's
  root page edits at `/edit/`, not `/edit/<its slug>`. Found 2026-11-13 on `weatheranalytics.localhost:5555`.
- **A bare pattern URL (`/<pattern>` or `/<pattern>/edit`, no slug) breaks when several top-level
  pages share `index '0'`.** Nothing keeps `index` unique: `dms page create` defaults to `'0'` (filed as
  `cli-page-create-default-index.md`). The root page is resolved TWICE, independently (traced 2026-09-24):
  the view/edit route's full-attribute fetch asks the server (`searchOne` in `dms.controller.js`:
  `url_slug = ''` UNION ALL `index='0' AND no parent`, `LIMIT 1`, **no ORDER BY**), while the client picks
  its own `item` as the first `!parent && index==0` row in `defaultSort` order (dms-manager's `wrapper.jsx`).
  With a tie they can disagree, and the client then renders its pick from the parent list route's SLIM
  copy — `sections` present (looks right), but no `filters`/`theme`/`sidebar` and no edit-pane state.
  Seen twice: `/sitemgmt/edit` 2026-09-23 (overview content, Publish read "No Changes" — the full row
  fetched was the ticket page; re-indexed 0-4 that day) and `/tsmo` 2026-09-24 (Home rendered, server
  returned Incident View 2182470; Home's `year` page filter never registered, so the year chip did
  nothing, while `/tsmo/home` worked). Diagnose: capture the `searchOne` response id vs the page id the
  view POSTs to `/track/visit`. Fix: exactly one top-level page at `index '0'`. Always use
  `/edit/<slug>`, and never judge publish state or filters from a bare pattern URL.
- **Any unresolvable slug silently falls back to the home/index page** —
  rather than erroring. A typo'd slug and an actual permission denial render
  identically (full rich content, no error text). Don't over-interpret a
  fallback render as a permission problem before double-checking the URL.
  **A page's `url_slug` can itself contain `/` and isn't just the last path segment** — e.g. a
  TransportNY report's `url_slug` is the full `reports/<title_snake_case>`, not `<title_snake_case>`
  under a `reports/` mount, so `/edit/<title_snake_case>` (stripping what looks like a parent
  prefix) 404s-via-fallback while `/edit/reports/<title_snake_case>` resolves (found live
  2026-09-04). Don't guess-and-strip a prefix that looks like a mount segment — confirm the real,
  complete `url_slug` first: `python3 check_page_exists.py <fragment>`
  ([copy](./examples/themes/transportny/scripts/check_page_exists.py); it imports `dbq.py` beside it) queries
  `dms_npmrdsv5.data_items` directly (exact match, falling back to a `url_slug`/title substring
  search) and prints the real `url_slug` plus ready-to-use view/edit URLs — cheaper than a
  screenshot-guess-repeat loop, and works for any `npmrds_sub|page`, not just `reports/*` (that
  narrower case has its own picker, `pick_test_report.py`, referenced above).
- **A stale injected auth token silently degrades to anonymous** rather than
  erroring — a rendered-but-view-only page (settings/edit affordances all
  missing) is as likely to mean "expired token" as "real permissions issue."
  Check the JWT's own `exp` claim (base64-decode the middle segment) before
  concluding anything from an authenticated probe.
- **A newly-created page's `draft_sections` are not a verbatim copy of its template's, even though
  `editFunctions.jsx`'s `newPage()` looks like it deep-clones them.** Inspecting `draft_sections` on
  a template row (`<pattern>|page_template`) shows plain inline objects (`element`/`trackingId`
  embedded directly, no top-level `id`). Inspecting the SAME field on a real page created from that
  template afterward shows light refs instead (`{id, ref: '...|component'}`, or just `{id}`) — each
  `id` pointing at its own separate `<pattern>|component` row, materialized fresh at some point
  after `newPage()` runs (not yet root-caused which step does this). For most component types this
  materialization faithfully copies the template's stored `element-data`, but has been observed to
  reset at least one component type's copy to its registry's generic, empty `defaultState` instead of
  the template's custom content — inconsistent across repeated attempts, not resolved. **Practical
  implication**: don't trust a template-row edit to survive into newly-created pages without directly
  checking a REAL page created via **+ Add Page → Your Templates**, by id, after creation — checking
  only the template row itself proves nothing about what new pages will actually get.
- **Cloning a template's `draft_sections` via direct CLI/raw DB writes (to build a disposable
  verification page without touching the user's real pages) is NOT equivalent to a real "+ Add Page
  from Template" click**, precisely because of the materialization step above — a CLI-cloned page's
  sections stay inline (no `id`). Any code that discovers sibling sections by filtering on
  `section.id != null` (a common pattern — see `traversing-report-pages.md`'s `findSelfBoundGraphs`
  example) will find NOTHING on a CLI-cloned test page regardless of whether the underlying config is
  correct — this is a property of the shortcut, not a real bug, and it's easy to misdiagnose as one.
  If you need to verify template-derived behavior, go through the real UI flow (or at minimum confirm
  the test page's sections have real `id`s before trusting a "nothing shows up" result).
- **Map/MapLibre sections render as a blank dark rectangle in automation**
  until the tab gets a resize event — the WebGL canvas never becomes visible
  otherwise, so MapLibre's `load` never fires and the plugin never mounts.
  Two `resize_window` calls (different sizes, ~6s then ~16s apart) — the
  first brings the panel/basemap, the second brings the vector-tile data
  layers. Do not conclude anything about a map section's UI from an
  un-resized screenshot.

- **A plain (non-`/edit/`) view URL always renders a page's PUBLISHED `sections`, never
  `draft_sections` — regardless of being signed in as an admin/editor.** Confirmed live on
  `mitigat-ny-prod`'s `actions|view` page (2026-10-14): with the page's `has_changes: true` and a
  fully authenticated editor session (account menu, edit pencil all present, no auth errors in the
  console), `/actions/view?id=<x>` rendered the stale PUBLISHED content (an old, already-fixed H1
  string; missing cells added only to the draft) while `/actions/edit/view?id=<x>` — same session,
  same tab, immediately after — rendered the current draft correctly. There is no implicit
  "preview my draft while signed in" mode on the ordinary view route; the only way to see
  `draft_sections` for an existing (already-published) page is the `/edit/<slug>` URL. Don't infer
  draft-vs-published from login state or from one earlier successful check on a *different* page —
  verify with the actual URL every time, especially after re-opening a browser tab/session.
- **A draft page is invisible in the nav in VIEW mode, and marked `*` in edit
  mode.** `dataItemsNav` filters `published !== 'draft'` unless `edit` is set,
  and appends `*` to a draft's label. So a freshly seeded pattern's sidenav/
  topnav looks empty at `/<base>/<slug>` and correct at `/<base>/edit/<slug>` —
  that is the draft lifecycle, not a broken nav. Verify seeded pages in edit
  mode until a human publishes them.
- **A modal section group (`isModal`) renders INLINE in edit mode and reads
  `item.sections` in view mode.** Both together mean a draft-only page can never
  show its modal behaving: `/edit` shows the modal's sections as an ordinary
  band (which is how you author them), and view mode has no published
  `sections` to render. Check a modal's *content* in edit mode; check its
  *behaviour* only after publishing (a throwaway page works).
- **Typing into a native `<input type="date">` via `claude-in-chrome`: `triple_click` then `type`
  a full `"MM/DD/YYYY"` string corrupts the value.** The browser's date-picker widget has three
  separate MM/DD/YYYY sub-fields; a triple-click doesn't reliably select/focus all three, and the
  `/` characters in a typed string aren't valid input, so digits keep accumulating into whichever
  sub-field was actually focused (e.g. typing `"06/01/2024"` and `"06/30/2024"` into two fields
  produced `12024-06-01`/`275760-06-30` — found live 2026-08-21, `report-authoring-ux-overhaul.md`
  Tier 8B). The value still round-trips through `apiUpdate` and gets persisted, so this fails
  silently until something downstream chokes on the garbage year. Fix: `left_click` once on the
  field (focuses the first, month sub-field), then `type` digits ONLY, no separators, e.g.
  `"06012024"` — native date inputs auto-advance MM→DD→YYYY as you type each 2-or-4-digit group.
- **Clicking a single-select filter's ×.** In the `MultiSelect` trigger the × is a bare `<span>`
  wrapping the `XMark` icon, rendered ONLY while a value is selected, immediately BEFORE the caret
  `<span>` (`ArrowDown`). Inside a Filter section (`[id="<section id>"]`), take the icon-bearing
  spans (`span > svg` → parent) and click the second-to-last; when only one remains, the select is
  empty. Its click handler calls `stopPropagation` and emits `[]`, so it never opens the menu.
- **A page-variable clear used to depend on history** (fixed 2026-09-24): clearing a
  URL-bound variable restored its registered default only when the clear CHANGED the URL; a second
  × on a bare URL left `[]` and widened every reacting section. Repro any page-variable bug from a
  fresh load AND from a second clear — they took different code paths. After the fix a clear of a
  defaulted variable lands on `?key=<default>`.
- **"Hide if No Data" (`display.hideIfNull`) can't be checked in edit mode, and doesn't hide
  section chrome.** It never hides while `editPageMode` (so authors can see the section), so only
  a published/view render shows it. Even there it only blanks the component: a section whose
  border/bg/radius is on the section row keeps an empty box (`sectionArray.jsx` draws the chrome
  from the saved row). Open as a library task (2026).
- **Settle on "API idle + text stable", not a fixed wait.** On the TSMO home a year change fires
  ~26 API requests (a cold load ~42–57); a 2.5 s wait snapshotted cards mid-update and misread
  the bug. Count in-flight requests to the API host and wait until zero for ~2 s AND two reads of
  the section text agree (Playwright: `request` → +1, `requestfinished`/`requestfailed` → −1,
  filtered to the API origin; poll every 500 ms, 60 s cap).
- **A Card cell that renders as an empty box is usually a column the server silently rejected** —
  not a render bug. UDA `sanitizeName` drops any attribute containing `;` or a SQL keyword
  (`update`, `select`, `cast`…), even inside a quoted prose literal, and answers it as an empty atom
  `{"$type":"atom"}`; the Card still reserves the cell's height. Confirm from the `/graph` response
  (the row key is the raw SQL expression), not the DOM. Easy to miss: a stat card just loses its
  caption (TSMO `incident_view` Estimated cost, 2026-09-24). Open as a library task (2026).
- **`innerText` returns CSS-transformed text.** A header styled `text-transform: uppercase` reads
  back as `ALL LANES OPEN`, so a case-sensitive `innerText.includes('All lanes open')` reports it
  missing. Match case-insensitively, or use `textContent` (the source string).
- **Publish reads "No Changes" after a CLI write.** The edit toolbar's Publish is
  `disabled={!hasChanges}` (`pagesPane.jsx`: `item.published === 'draft' || item.has_changes`), and a
  direct `dms raw update` on a draft SECTION never sets the page's `has_changes`. The draft really
  differs; the button just can't see it. Set `has_changes: true` on the page row (`dms section create`
  does this itself). And **Discard** is enabled alongside Publish: it throws the draft away.
- **The left rail isn't always the page tree, and a leaf only highlights on its exact URL.** A
  pattern with `layout.options.sideNav.nav: "secondary"` renders an AUTHORED item list
  (`navOptions.secondaryNav.navItems`, e.g. TransportNY NPMRDS: Home / Macro View / Reports /
  MAP-21), whose items have no `subMenus` even when the page tree does (65 report pages are children of
  Reports). Since 2026-09-22 a SideNav leaf matches its own path exactly, so no highlight on
  `/npmrds/reports/<report>` is current behavior, not a stale render. Read the item's real props from
  the fiber (`a[href]` → `__reactFiber*` → walk `.return` to `memoizedProps.navItem`) rather than
  inferring from the DOM. A most-specific-match active state is an open library task (2026).
- **The admin renders a blank panel on a hard load with an injected token.** [`report_probe.mjs`](./examples/themes/transportny/scripts/report_probe.mjs) `--auth`
  on `/list` (Sites) or `/list/manage_pattern/<id>` shows the sidebar and user menu but an empty content
  area, with no errors. Clicking the in-app **Sites** link renders it; reach the pattern editor by
  clicking the row's `a[href="/list/manage_pattern/<id>"]` from there (2026-09-30, `qa_test`).
  - 2026-10-02: on that hard load the sidebar may show only Auth › Profile (no Sites link to click). What works:
    load a view page (`/qa`), wait for the user menu's group text, then `history.pushState({ idx: 1 }, '',
    '/list/manage_pattern/<id>/<tab>'); dispatchEvent(new PopStateEvent('popstate', { state: { idx: 1 } }))`.
- **Moving between two patterns' editor tabs without a reload used to keep the first pattern's Overview draft**
  (a QA install's datasets card read "0 of 5 linked" on an install with 5). FIXED 2026-10-05: the editor keys each
  tab by pattern id (the admin's `patternEditor`). If a tab ever shows another pattern's values again, check that
  key first.
- **QA install's Configure tab (`/list/manage_pattern/<id>/configure`, redesigned 2026-10-06).** Cards are
  `div.overflow-hidden` with `t-metaSM` header labels ("datasets", "ticket record", "covered sites"); "features" is a
  dashed placeholder. Covered-sites rows are `div.grid` holding the on/off switch (`[aria-checked]`); find one with
  `page.locator('div.grid:has([aria-checked])', { has: page.locator('span.truncate:text-is("<name>")') }).last()`.
  The `:has([aria-checked])` and `.last()` matter: "Pages" is also a dataset's name in the datasets card, which sits
  inside an outer layout grid that comes first in the DOM. Switched-on rows come first, in their order, each wrapped
  by `UI.DndList` in a `[draggable="true"]` div; reorder with `items.nth(from).dragTo(items.nth(to), { sourcePosition:
  { x: 20, y: 20 }, targetPosition: { x: 20, y: 5 } })` (the grip, not the label input). Switched-off rows are one
  line, no inputs. Inputs carry `aria-label="<pattern name> label"` / `"<pattern name> short key"`; a key in use is
  text with a lock, not an input. The save bar is the first `div.sticky`; it reads "N UNSAVED CHANGE(S) · …" (capitals
  via CSS), and after a Save "SAVED" or "SAVED · ADDED 1 PAGE FROM PAGES". Wait for a Save with `/saved/i` AND NOT
  `/unsaved/i`: "unsaved" matches `/saved/` at once (2026-10-06).
- **`/qa` pages read the covered sites fresh each time the view mounts** (through `apiLoad`, since 2026-10-06), so
  a Configure Save shows on `/qa` after an in-app `pushState`, no full load needed. (Before that fix they read
  falcor's cache and showed the old order until a reload.)
- **Publishing from the page editor in a probe:** `pushState` to `/<base_url>/edit/<slug>` from an already-loaded
  page, then `page.getByRole('button', { name: /^\s*publish\s*$/i })`; afterwards the button reads "No Changes". A
  CLI-created page starts `published: 'draft'`, so Publish is enabled; `dms page update <id> --set has_changes=true`
  enables it again. On a site with a QA install, check the install's pages dataset for the track-on-publish row
  (2026-10-06, `qa_test` BetaPage).
- **The probe token is per app, and the wrong one fails quietly.** Bare `--auth` injects the npmrdsv5 token
  (`.dms-auth-token`). On another app (e.g. `qa_test`) the user menu still shows the dev account, but the server
  returns pattern rows without their settings, so the page renders as if unconfigured (a `qa` install shows "datasets
  aren't set up yet"). Mint the app's own token ([`mint-token.mjs`](./examples/scripts/mint-token.mjs)
  `--project <app>`, written to `.dms-auth-token-<app>`) and pass its path to `--auth` (2026-09-30).
  - **The browser has the same trap after an app switch (2026-10-14).**
    - Changing `.env`'s `VITE_DMS_APP` leaves `localStorage.userToken` minted for the previous app's project (its
      JWT claim `project`).
    - The server checks groups for the token's project, so the UI can show your new app's group (e.g. `AVAIL`)
      while every row read gets a no-access stub.
    - The Pattern Editor then says "This pattern could not be loaded for your account" even though the row grants
      that group.
    - Check: decode the token's middle segment and read `project`. Fix: sign out and back in.
- **A newly added pattern reads `undefined` / `?` in the Sites table until a reload.** `addNewValue`
  (`editSite.jsx`) appends a bare `{ref, id}` to the site's `patterns`, for every pattern type. Reload to
  see its name, pill and base URL; check the row with `dms site tree`, not the table right after Add.
- **A signed-in hard load of a groups-only pattern can land on `/`.** On a refresh the user starts as a placeholder
  (`groups: ['public']`, `isAuthenticating: true`), and `defaultCheckAuth` has no guard for it, so a route that
  renders before sign-in finishes gets sent home. Page patterns usually render late enough to escape; a user-id grant
  (e.g. BetaPage's `users: {993: ['*']}`) also hides it. To see what the check decided, drop a temporary
  `console.error` in dms-manager's auth `routeGuard.js` and read the probe's `consoleErrors`. Open as a
  library task (2026-09-30).
  - **Edit URLs too (2026-10-01, `qa_test` AlphaPage):** a probe that hard-loads `/alphapage/edit/<slug>` ends
    on `http://localhost:5173/` (check `page.url()` in an `--eval`: the dump's `url` is the requested one), with
    an empty page and no edit toolbar, while a signed-in browser shows the toolbar. Workaround: load the VIEW page,
    wait for sign-in (the user menu text), then navigate client-side:
    `history.pushState({ idx: 1 }, '', '/alphapage/edit/<slug>'); dispatchEvent(new PopStateEvent('popstate', { state: { idx: 1 } }))`,
    then wait for `button:has-text("Publish")`. The pencil is not an `<a href>`, so don't look for one.
  - **Admin URLs too (2026-10-14, `qa_test`):**
    - What you see: a hard load of `/list/manage_pattern/<id>/<tab>` (or sometimes `/list`) stays blank. The admin
      nav shows only Auth → Profile, the editor renders nothing, and there are no console errors.
    - It happens in a normal tab too (defect 2 of the task above: the route keeps the placeholder user).
    - Workaround: load `/list`, wait for the patterns table, then follow the row's link in-app (`a[href=…]` click),
      or navigate away and back.
    - Separately, a claude-in-chrome tab can report `document.visibilityState === 'hidden'`. Then screenshots time
      out and `find`-ref clicks are unreliable; drive buttons with `element.click()` from `javascript_tool`.
- **Page visits are invisible in the probe dump unless tracked.** `/track/visit` answers 204, so the
  harness logs it as `non200: 204` (not an error), and a dump lists non-graph calls only in
  `badResponses`. Pass `--track track/visit` to record every visit POST with its `pageId`. The token
  injection also loads the site root first, which can log a visit for the root page (2026-09-30).
- **A "hide if empty" section can be hidden for good by its own saved state.** With
  `display.hideIfNull` on, dataWrapper computes `display.hideSection` from the fetched data
  (the dataWrapper's "Hide section logic"). If the section is *saved* while its data is empty,
  `hideSection: true` is persisted into `element-data`, and `sectionArray.jsx`'s
  `hideSectionCondition` drops the section before it mounts, so the recompute never runs: the
  section stays invisible in view mode even after its row has content. Seen 2026-11-02 on the MNY
  county annex pages ("Other Hazards", "Cascading Impacts from Hazards" on Hamilton and Niagara).
  Before calling a Card's content "missing", read the published section's `element-data.display`.

## 5. Extending this doc

When you learn something new while verifying a DMS page live:
- A new general truth about the section/menu/graph shell (applies to every
  page/pattern/theme, not just one you were looking at) → fold it into
  §1–§4 above, replacing anything it makes stale.
- A narrow one-off ("this specific component's Settings menu also does X",
  or anything specific to one pattern/theme's own custom components) →
  belongs in that component's own skill (`card-layout.md`,
  `authoring-graphs.md`, `traversing-report-pages.md`, etc.), not here.
