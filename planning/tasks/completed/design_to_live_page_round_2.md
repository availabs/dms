# Design to live page, round 2: the follow-ups from the P7 rerun

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** done · **Created by:** amuro@albany.edu · **Edited by:** amuro@albany.edu

## Why

The P7 rerun of [design_to_live_page_fixes](../completed/design_to_live_page_fixes.md) got the radio station's
signature details onto its live page, but both agents lost a full round to two platform faults (a header band
drawn above the nav, and screenshots of drafts showing only the nav), and buttons reached neither page because
sections have no anchors to link to. This task fixes the follow-ups listed there and reruns both briefs.

## Contract shared by both halves

- **Section anchors.** A section may carry `anchor` (lowercase letters, digits, `_` and `-`; unique on the page).
  The page renders it as the `id` of the section's outer element, so `[Visit us](#visit){button}` scrolls to it.
  Sections without one get no id (no change to existing pages). The editor lets an author set it.
- **Page button styles** are the theme's button styles that an author may place on a page. UI-internal styles
  (modal, drawer, mobile nav and similar) are not offered to authors or agents.

## Phases

- [x] **P1. Header bands below the site nav.** A `header` band renders between the top nav and the content
  band, in every layout (top nav, side nav, none). Check existing sites that use header bands keep their look
  (the lab sites: MitigateNY, TransportNY, WCDB) before changing the order; if any rely on the current order,
  make the position a layout option with the new order as the default for new sites, and say which.
  - **The lab sites rely on the old order**, so it is a layout option, `layout.options.headerPosition`:
    - MitigateNY (`mnyv1`): `topnav` is `fixed top-0`, a floating card over the page, and the layout `wrapper` is
      `max-w-[1440px] mx-auto`. The header bands sit outside that wrapper, so their heroes are full-bleed under the
      floating nav. Inside it they would be capped at 1440 px.
    - WCDB: the top nav is a `fixed` notch too, with the header band (the show hero) under it, full width.
    - TransportNY (v1, v2): no top nav, a side nav. The header band spans above the rail-and-content row. The new
      order would put it in the content column beside the rail.
  - `Layout.jsx`: `'below_nav'` puts the header bands directly under the top nav (above the side-nav row when both
    show). With no top nav they go at the top of the content column, beside a side nav. Any other value, or none,
    keeps the old order: above every wrapper and the nav. Unset means old because a pattern that stored its layout
    options before this option existed has none, and those are the existing sites.
  - The library default (`Layout.theme.jsx`) is `'below_nav'`, so a site whose pattern takes its layout options
    from its theme gets it. That covers every new site: a connector theme's `layout.options` merge over the library's
    default, and its pattern stores only `selectedTheme`. Pattern Editor → Layout → "Header Bands: Position" sets it.
  - **Sites that keep the old order:** every dms-template code theme, plugin themes included (`wcdb`, `nydos`,
    `weather_analytics`). They all pass through `src/themes/_legacy/ui.js withLegacyUi`, which now sets
    `headerPosition: 'above_nav'` when the theme names none. That covers MitigateNY, TransportNY, WCDB, NYDOS, FUSION,
    Tessera, AVAIL and the rest. So does any existing pattern that stored its layout options. DB-authored themes
    (connector themes) get the new order.
- [x] **P2. Section anchors** (library): the `anchor` field, rendered as the id, editable in the section's
  settings, with a check that refuses a duplicate on save. Markdown links to `#anchor` work as buttons.
  - `utils/sectionAnchor.js`: `sectionDomId` (anchor, else the row id), `sectionAnchorError` (pattern, no digits-only,
    unique among the page's sections, the clash named), `scrollToAnchor`. `anchor` added to the section format
    (`page.format.js`).
  - `sectionArray.jsx` (view and edit): the outer element's `id` is the anchor. A section without one keeps its row id
    as before, so existing pages don't change. An anchored section also carries its row id in `data-dms-section`, and
    `ScrollToHash` (`render/dmsPageFactory.jsx`) falls back to it, so `#<row id>` links (search results, Copy link)
    still land. Copy link now uses the anchor when there is one.
  - Editor: an **Anchor** row in the section's Settings → Display (above Page Nav Label). It is validated on commit,
    and a bad or duplicate value is refused with the message under the field. Paste over a section keeps the target's
    own anchor (`section_utils.js` identity keys).
  - Buttons: `ButtonNode`'s view click on a `#…` path scrolls to that id. It does not navigate, the same as Card's `#`
    links, so the page's search params stay. A plain `[label](#about)` link is a native anchor: the router picks up the
    hash and `ScrollToHash` scrolls. A nav link page with `nav_link: "/wkrl#get_involved"` works too.
  - In-page nav: a section with `navLabel` and an `anchor` uses the anchor for the rail. `section.jsx` emits no second
    inner id in that case.
- [x] **P3. Section anchors** (connector and CLI): `section_add` / `section_update` take `anchor`; `page_read`
  returns it; `dms section create/update --anchor`. `section_types` lists only page button styles.
  - Stored as `data.anchor` on the section row. `checkAnchor` / `assertAnchorFree` in `dms-cli/src/commands/section.js`
    (shared with dms-mcp): `/^[a-z0-9_-]+$/`, a leading `#` dropped, digits only refused (as the library's
    `utils/sectionAnchor.js`: it could take a section's row id), a bad one refused with a suggestion (`Visit Us` →
    `visit-us`); unique among the page's draft sections (a clash names the section); `""` clears. CLI `update` finds
    the page by `data.parent_id`, else by searching the pattern's pages (`pageOfSection`).
  - dms-mcp: `anchor` on `section_add` / `section_update` (and in `data`), returned with `link: "#visit"`; `page_read`
    lists it; `section_types` describes it (`options.anchor`, `buttons.how` with a `#anchor` button).
  - **Page button styles are data** (`pages.js pageButtonStyles`): a style flagged `page: true` (theme or library), or
    a style the theme adds under a name the library doesn't have; never one flagged `page: false`; the theme's
    restyling of a UI-internal style (modalCancel, drawerClose, navMobile, `default Buttons`, ...) is not a page style.
    The library's flags are read from `Button.theme.jsx` (`page: true` on `plain`, `primary`, `action` since P2);
    the interim fallback list is gone. `section_add` now refuses a non-page style too ("Not a
    page button style "modalCancel" ... (the UI's own controls use it)"). No name matching anywhere.
  - Docs: `dms-cli/docs/{README,TYPES,EXAMPLES}.md` and their copies in `dms-skills/examples/documentation/dms-cli/`,
    `dms-cli/CLAUDE.md`, `dms-mcp/README.md`, the pages skill §5.7.2 (page styles) and new §5.7.3 + CLI/connector row.
- [x] **P4. Screenshots of drafts.** `page_screenshot` of a page that was never published renders the draft for
  a caller who may edit it, and says which it rendered (`rendered: draft | published`).
  - Cause: the view route renders only `sections`; a draft's sections are in `draft_sections`, which only the edit
    route renders. dms-mcp (`screenshot.js`, `pages.js pageAtPath`) finds the page at the path (longest pattern
    `base_url`, then `url_slug`, the home page for the bare base); for a never-published page (or `draft: true`) it
    shoots the page's edit route, signed in as the caller, with `draft: true`. `draft: false` never does.
  - dms-server (`screenshot/index.js`, `render.js`): `draft` needs `as_user`; the render hides every element marked
    `data-dms-edit-chrome` (none yet: request in Notes) and reports `edit_chrome_hidden`; the answer's `rendered` is
    `draft` when the page stayed on the edit route, `published` when the editor sent the caller on to the view (they
    may not edit it). The summary says which, with a note (never published, the editor's bar may show, or "you may
    not edit it: you see what visitors see").
- [x] **P5. First visit after `site_use_theme`** is styled: the per-site CSS is rebuilt (or its cache cleared)
  before the tool returns.
  - Cause (reproduced live: the page fetched right after the switch linked the old sheet, the new theme's class
    absent; 5 s later the new one): `siteCss.sheetFor` marks the sheet dirty on the pattern / activation write but
    keeps serving the previous sheet while it rebuilds in the background.
  - Fix (`dms-server/src/css/siteCss.js`): a theme or plugin change (`noteChange` on a pattern, theme, site,
    activation or plugin row) bumps the sheet's `choiceGen`; `sheetFor` waits (up to 15 s) for a build that includes
    it, so the next page is styled with or without the tool. Content changes keep the background rebuild.
  - `site_use_theme` then asks for the site's sheet (`/_dms/css/site/<app>/<type>.css`) before returning, so the build
    is done when the tool returns (`site_css: "rebuilt"`, or `"off"` without per-site CSS).
- [x] **P6. Smaller render faults:**
  - the ~160 px empty strip on the right of public pages at 1280 px;
  - the top nav shows only a home link where the design has several: find why (nav flags on pages?) and either
    fix it or make the connector set what the nav reads;
  - `/design` 404s the tessera mark (ship a neutral mark or show none);
  - a heading in a `Dark` section on a dark band is black on black: the dark style sets heading colour too.
  - **Right strip.** No reserved rail width is involved. The bands are capped and left-aligned:
    `mr-auto max-w-[1152px]` in the connector's starter theme (`design_starter/pages.js`: "Product bands use mr-auto so
    they hug the side nav"), and `mr-auto max-w-[1200px]` in the library default. That is right beside a side nav. In a
    top-nav-only layout it leaves 128 px empty on the right at 1280. WCDB uses `mr-auto` in a top-nav layout on
    purpose (its notch is on the left), so the library can't centre every capped band. Instead, `Layout.jsx` now marks
    its root `data-dms-topnav` / `data-dms-sidenav` = `shown | none`, and a band adds
    `in-data-[dms-sidenav=none]:ml-auto` to centre when there is no side nav. Tailwind 4 compiles this to
    `:where([data-dms-sidenav="none"]) .x { margin-left: auto }`. The library's default `content` band carries it.
    The connector's starter must emit it (Notes).
  - **Nav with one link: correct behaviour, not a bug.** The top nav lists the pattern's pages (`utils/nav.js
    dataItemsNav`). The radio site had a single page, so it showed one link, titled like the logo. The connector must
    set the page fields listed in Notes.
  - **Mark 404.** `Logo.theme.js` masked `/themes/tessera/tessera-mark-v6.svg`, which only dms-template's `public/`
    serves. On other apps the mask failed, so the mark was blank and the request 404'd. The mark now ships inline as a
    data URI (`MARK_MASK`). It looks the same as before and makes no request.
  - **Dark headings.** The agent's `Dark` lexical style set its text colour and only `heading_h3`. The other headings
    came from textSettings or the base style in black. `getLexicalTheme` (`useLexicalTheme.js`) now recolours them: a
    named style whose body colour differs from the base style's recolours every heading it doesn't define itself to
    that colour. A style's own headings, the base style and styles with no colour of their own are untouched.
- [x] **P7. Getting agents to the pages skill.** The connector's design and theme results (`design_check`,
  `theme_publish`, `site_use_theme`) end with the next doc to read, naming `skills/creating-pages-from-a-design-pattern.md` (the
  pages skill) and one example of a finished page; `section_add`'s description names it too.
  - `docs.js NEXT_PAGES` / `readNextPages`: each result ends with `read_next: [skill, example]` and a `next` line
    (design_check: theme first; theme_publish: site_use_theme next; site_use_theme: the pages). `section_add`'s
    description now says to read both before the first section (§2, §5.7.2-§5.7.3).
  - The example: no existing one was built through the connector (the WCDB seed script needs a lib the examples
    don't have; the Tessera pages are mockups), so a new one,
    `dms-skills/examples/pages/landing_page_through_the_connector.md`: a bakery landing page (hero with eyebrow and
    two buttons to anchors, a row of three shadowed cards, visit section, footer with "Back to top"), every call in
    order, built and published on the test site, including the hero-in-a-top-band mistake and its fix. Listed in
    `examples/README.md`; `docs.test.js` checks both ids read.
  - The pages skill: §5.7.3 "Section anchors and buttons" and a row in its CLI / connector table.
- [x] **Connector follow-ups to P1/P2/P6** (from the library side's Notes, 2026-12-16):
  - Starter bands (`dms-mcp/src/design_starter/pages.js`): header, content and footer `wrapper2` and
    `layouts.centered` are `mr-auto in-data-[dms-sidenav=none]:ml-auto … max-w-6xl` (beside the side nav, centred
    with none). The theme skill's connector example and its `mr-auto` rule say the same. A theme carrying it gets
    the token in its release's `classes.txt` (every whitespace token of the theme's strings), and the per-site CSS
    compiles it: `:where([data-dms-sidenav=none]) .in-data-\[dms-sidenav\=none\]\:ml-auto{margin-left:auto}`.
  - **Nav through the connector:** `page_create` takes `hide_in_nav` and `nav_link` (a link page); new
    `page_update { page, title, slug, index, hide_in_nav, nav_link }` (a page's own fields, no publish; `""` clears
    `nav_link`). `nav_link` is checked: site-absolute, `sub://` or a full URL; a bare `#visit` is refused with the
    address to use (`/crumb#visit`). `page_create`, `page_update` and `page_publish` return `nav` (the list the top
    nav will show: top level, not `hide_in_nav`, by `index`, labelled by `title`; drafts marked) and `nav_how`,
    which advises `hide_in_nav: true` or a short title for a home page that is in the nav. `page_read` shows
    `hide_in_nav` / `nav_link`. Pages skill: new §5.7.4 "The top nav through the connector" and a table row; the
    §4.2 `position` row now explains `headerPosition`.
  - **headerPosition:** the connector writes no layout options on a pattern (`site_use_theme` writes only
    `theme.selectedTheme`), so new connector sites get the library default `below_nav`. The example now keeps the
    hero in a `top` band; the rebanding workaround is gone from it (one line says why older sites may differ).
  - The example page was rebuilt live on a new pattern `crumb` (`/crumb`, theme `emmer`: top nav, no side nav,
    the centring class): home page `hide_in_nav`, link pages Menu (`/crumb#menu`) and Visit (`/crumb#visit`).
- [x] **P8. Rerun both briefs** (bakery A, radio station B) with fresh agents and compare with the P7 run.
  - Both runs completed in one pass each (Checks, Results). The platform faults P1–P6 fixed did not recur. Buttons
    reached A's page and scroll; B's nav shows the design's links. Neither agent read the pages skill (both read the
    example), and four new faults are listed under Results.

## Checks

| Check | Result |
|---|---|
| dms-cli `npm test` | 44 passed, 0 failed (new: "section create/update --anchor") |
| dms-mcp `npm test` | 47 passed, 0 failed (after the follow-ups; new: `pages.test.js` nav subtest (link pages, `hide_in_nav`, `page_update`, `nav`), `pages.test.js` anchors subtest, `modalCancel` refused; `theme_keys.test.js` page button styles; `docs.test.js` next docs readable) |
| dms-server `tests/test-site-css.js` | 40 passed (new §9: the first sheet after a theme switch has the new theme's classes; a content change still serves the old sheet at once) |
| dms-server `tests/test-screenshot.js` | 19 passed (new: `draft` needs `as_user`, passes `hideEditChrome`, `rendered` draft / published by where the page ended; a real render hides `data-dms-edit-chrome`) |
| Live P5 (scratchpad `round2_conn/`, the `fixes` starter app moved there, working-tree connector packages copied in by `sync.sh`, port 5210) | Before: `site_use_theme rye`, page fetched at once → old sheet `3867efe2…` without rye's `#2a7d3b`, 5 s later `7e14c196…` with it. After: `site_use_theme oat` → `site_css: "rebuilt"`, first page's sheet has oat's class; activation by the raw API with no tool warm-up → first page already has it (the server waits). `site_use_theme spelt` then `page_screenshot` at once, signed out: pink theme button, ghost button, slab shadow, eyebrow all styled (`shots/p5_first_visit-1.png`) |
| Live P4 | never-published `/draft_test`, owner: `rendered: "draft"`, the draft's heading, text and button, with the editor's bar and `+` row (noted in the summary) at 1280 and 390 (`shots/p4_draft-{1,2}.png`); `draft: false` → `rendered: "published"` and the never-published note; a reader (may not edit): the editor sends them on, `rendered: "published"`, nav only, "you may not edit it" (`reader/shots/p4_reader-1.png`) |
| Follow-ups, live (5210, the test app rebuilt with the working-tree client library) | Draft screenshot of the never-published `/crumb`: `rendered: "draft"`, no edit bar, no `+` rows, no section menus (`shots/p4_draft_no_chrome.png`). Published: the hero under the top nav, bands centred (no right strip), nav "Menu  Visit" from two link pages, home hidden (`shots/example_crumb_desktop.png`, `example_crumb_mobile.png`). Clicking Visit in the nav → `/crumb#visit`, scrolled to the end of the page (the section is in the last screen); "See the menu" scrolls `#menu` to the top (y 0). `section_types` page styles on `emmer`: default, ghost, plain, primary, action |
| Live P3/P7 | `section_types` page styles on theme spelt: default, ghost, primary, action, plain (no modal/drawer/nav styles); `{button=modalCancel}` refused; anchor `visit` set, a second refused naming section 36, `Visit Us` refused with `visit-us`; `page_read` round-trips `[Visit us](#visit){button}`; the example landing page built, re-banded and published (`shots/example-{1,2}.png`). Not checked live: a click on `#visit` scrolling, which needs P2's renderer in a rebuilt client (the test app's client is the earlier build) |
| Library vitest (`npx vitest run src/dms/packages/dms/`) | 1192 passed, 20 failed. These are the 20 known failures (adminPermissions 2, avlGraphThemeDefaults 1, avlMapFloatActions 3, deriveAuthVocabulary 1, radioTheme 4, sectionGroupCollapsible 3, settingsRegistry 2, syncDeltaConvergence 2, userMenus 2); none are new. New tests pass: `utils/sectionAnchor.test.js` (3) and `lexical/useLexicalTheme.test.js` (3) |
| dms-template `src/themes/_legacy/headerPosition.test.js` | 2 passed (`withLegacyUi` sets `above_nav` when the theme names no position, and leaves a named one alone) |
| Live P1/P2/P6, test app `round2_lib/radio` | Setup: a copy of the P7 radio app on port 5200, with the working-tree client library copied in and rebuilt. Its DB was edited: the Hero group moved to `top`; anchors `about` and `get_involved` added; a `## heading` and `[Get involved](#get_involved){button}` added in a `Dark` section; the theme's band classes given the `in-data-` centring the connector is asked for. Results: the header band sits under the top nav (`/tmp/claude-1000/s/437008218592/scratchpad/round2_lib/shots/landing.png`, `landing_390.png`). With the side-nav layout it sits beside the rail (`landing_sidenav.png`). Bands are centred (x=64, w=1152 at 1280). The Dark h2 renders `rgb(244,240,230)`. Clicking the button scrolls to `#get_involved`, the link scrolls to `#about`, and opening `/wkrl#get_involved` or `#77` (row id) lands. A link page `nav_link: /wkrl#get_involved` appears in the nav and scrolls (`nav_with_link_page.png`). No duplicate ids |
| Live P2 editor | Signed in as the owner. Settings → Display → **Anchor** `about` on the About section saved, and the outer element became `id="about"`. Then `about` on another section was refused with "Another section on this page already uses the anchor "about". Anchors must be unique on a page." (`/tmp/claude-1000/s/437008218592/scratchpad/round2_lib/shots/a2_after.png`, `a1_display.png`) |
| Live P6 mark | `/design`: the mark draws beside "Admin" and nothing 404s (`/tmp/claude-1000/s/437008218592/scratchpad/round2_lib/shots/design.png`; before: `p7/B/shots/design_in_site.png`, blank mark and a 404) |
| P8 setup (scratchpad `p8/`) | The working tree was packed with P7's `pack.sh`. The tarballs carry `headerPosition` (`Layout.jsx`, `Layout.theme.jsx`), `utils/sectionAnchor.js`, `data-dms-edit-chrome`, `in-data-[dms-sidenav=none]` (library and `design_starter/pages.js`), `MARK_MASK`, `page_update` / `nav_link` / `read_next` (dms-mcp), draft `rendered` (`screenshot.js`) and `hideEditChrome` (dms-server). Two fresh starters were made with `create-dms-app` from those tarballs, plus `playwright-core`, and built for production. The built client has the new layout. The apps live on the home volume, `~/.cache/dms-p8-runs/{A,B}`, symlinked into `p8/{A,B}`, because the `/tmp/claude-1000` quota was full. Sign-ups were Blank and the OAuth bearer went to `/mcp` (test sign-ins in 0600 `users.json`). Each run was `claude -p --model sonnet --tools "" --allowedTools mcp__dms --strict-mcp-config` with P7's briefs byte for byte (`cmp`). The only harness change is `CLAUDE_CODE_TMPDIR` on the home volume. A ran on 5220/5221 and B on 5230/5231 |
| P8 run A (bakery) | 65 calls, 0 errors, 448 s, $2.40 (P7: 90 calls, 527 s, $3.06). It did not wait for the direction and said so. `design_check` ended 12/12. Docs: the design and theme skills, then, after `theme_publish`'s `read_next`, the example `landing_page_through_the_connector.md` (all 146 lines). It never read the pages skill. It used `pattern_create` with the theme (no `site_use_theme`). The hero went in `group: "header"` with `anchor: top`, `{style=eyebrow}`/`display`/`lede` and `[Visit us](#visit){button=primary} [What we bake](#bake){button=plain}`. Anchors `bake` and `visit`, three tinted cards, a footer with `[Back to top](#top)`. The home page is `hide_in_nav`, with no link pages. Draft shot: `rendered: draft`, no edit chrome. Nothing was rebanded and no buttons were removed |
| P8 run B (radio) | 74 calls, 0 errors, 466 s, $2.58 (P7: 2 + 97 calls, 704 s, $3.55, with a stop for the direction). This time it did not stop and said so. `design_check` ended 12/12. Docs: the design and theme skills, then the example (all of it). It never read the pages skill. `pattern_create` with the theme. Hero (`group_position: top`, `anchor: top`), an on-air stamp card, `shadow: cutout` on all 8 cards, and anchors `shows` and `involved`. Two link pages, Shows (`/wkrl#shows`) and Get involved (`/wkrl#involved`), with the home page `hide_in_nav`. It wrote `[Visit the studio](#top){button=primary}`, then removed it in a `section_update` before any shot. After the draft shot it removed the empty `default` band (`band_remove`). It published all three pages |
| P8 live checks (`p8/scripts/probe.mjs`, `navcheck.mjs`, `navclick.mjs`; output `p8/{A,B}/probe_*.txt`) | Header band under the nav in both: hero top y=105 (A) and 108 (B), under a 65 / 68 px nav. Bands are centred, x 84–1196 at 1280 in both (P7: 20–1132, a 148 px right strip). A's buttons work. At 1280 "Visit us" and "What we bake" scroll to the page end (the page is only 636 px taller than the screen). At 390 "Visit us" scrolls to `#visit` (the end) and "What we bake" puts `#bake` at y 0. "Back to top" returns to 0 in both. B's nav links Shows and Get involved go to `/wkrl#shows` and `/wkrl#involved`, at 1280 and from the phone menu, landing with the section 170 px below the top: `ScrollToHash`'s offset, whereas a button's `scrollIntoView` lands at 0. A's nav has only the logo, and its phone menu opens empty. No h1 on A's page (the name is a `{style=display}` paragraph). `/design` makes no failed requests in either (the P7 mark 404 is gone) |
| Live edit chrome | The page editor has 45 `data-dms-edit-chrome` elements. Hiding them leaves the draft looking like the public page: no bar, no `+` rows, no section menus or hover frames (`/tmp/claude-1000/s/437008218592/scratchpad/round2_lib/shots/edit_chrome_hidden.png`; with chrome: `edit_with_chrome.png`) |

## Results (P8, 2026-12-16)

Screenshots in `/tmp/claude-1000/s/437008218592/scratchpad/p8/{A,B}/shots/`: `landing.png` (1280), `landing_390.png`,
`ds_pages_home{,_390}.png` (the design's home page), `ds_components{,_390}.png`, `design_in_site.png`. The agents'
own shots are in `p8/{A,B}/agent_shots/`, and P7's are in `p7/{A,B}/shots/`. Servers left running: A
`http://127.0.0.1:5220/bakery` (content 5221, pid 607867) and B `http://127.0.0.1:5230/wkrl` (content 5231, pid 607916).
P7's 5140 and 5150 are untouched.

- **A (bakery) against its design and P7.** The hero's eyebrow, Fraunces name, lede and both buttons ("Visit us" rust,
  "What we bake" cream) now match the design's hero, and they work. P7 had no buttons. The hero sits under the nav, and
  the bands are centred. Still lost: the design's nav ("What we bake", "Visit us" and a "Find us" button). The agent
  hid the home page and made no link pages. Also lost: the round loaf mark on the right of the hero. New compared with
  P7: an empty `default` content band left from `page_create`, about 110 px of blank space under the hero (visible in
  its own draft shot, left unremoved). On a phone the menu button opens an empty menu.
- **B (radio) against its design and P7.** The nav now reads SHOWS and GET INVOLVED, as in the design (P7: a duplicate
  "WKRL 91.3"), and both links scroll. The hero is under the nav, on black with the yellow cut-paper name, as in the
  design. P7 had dropped the black hero and gone to cream bands. The cutout shadows and dashed rules are on every
  band. Still lost: the design's red ON AIR tag (now a plain stamp line), its "Volunteer" button and the "Home" nav
  item. The agent wrote a button to `#top` and then removed it itself. The phone layout stacks cleanly.
- **Old faults:** none recurred. No header band above the nav, so no rebanding round. Draft shots showed the draft
  with no edit chrome, and B used one to find and remove an empty band. Neither agent called `site_use_theme`, so the
  first-visit check is moot, but every shot was styled. No UI-internal button styles. No right strip. No mark 404.
- **Docs:** neither agent read the pages skill. Both followed `theme_publish`'s `read_next` only as far as its second
  entry, the example, which they read whole. The example was enough for anchors, buttons, `hide_in_nav` and (B) link
  pages.
- **New problems found:**
  1. `navNote` (`dms-mcp/src/pages.js`) hard-codes `nav_link: "/#visit"` in `nav_how`, so on `/bakery` it suggests
     the wrong address. It should use the pattern's base (`/bakery#visit`), as `checkNavLink`'s error message does.
  2. `page_create` leaves an empty `default` content band on the page. B removed it with `band_remove`. A didn't, and
     it shows on the live page as a gap. Either don't create it when sections are added to named groups, or drop empty
     bands on `page_publish`.
  3. Nav links land with the section 170 px below the top (`ScrollToHash`'s fixed offset), while buttons land at 0.
  4. The edit-route nav marks unpublished pages with `*` (`utils/nav.js`). B saw "✱" in its draft shot and reported
     it to the user as an unexplained glyph. Either mark the asterisk as edit chrome, or have the screenshot note
     explain it.
  5. Pages without a nav: a page with no nav items still shows the phone menu button. A's live page has no h1 (the
     agent used a `display` paragraph). The logo links to `/` (the starter's Pages pattern), not to the pattern's
     home. That was also true in P7.

## Notes

- (connector side, P3/P4/P5/P7, 2026-12-16) **Where the anchor lives:** the connector and CLI write it as a
  top-level key of the section row's data, `data.anchor` (beside `size`, `bg`, `shadow`), validated
  `/^[a-z0-9_-]+$/`, unique among the page's draft sections; `""`/`null` clears it. Publish copies it with the rest of
  the row. P2 please read the same key (`value.anchor`) so the two halves meet. (Later: P2 reads `value.anchor`
  via `utils/sectionAnchor.js`; the connector's check now matches it, digits-only refused too.)
- (connector side) **Page button styles, as data:** `section_types` / `section_add` read a `page: true` flag on a
  `button.styles` entry (the theme's, else the library's `Button.theme.jsx`) to tell page styles from UI-internal ones;
  `page: false` on a theme's style hides it. Until the library's file carries flags the connector falls back to
  `primary`, `action`, `plain`. Request for the library side: add `page: true` to those three in `Button.theme.jsx`
  (and let the editor's Insert Button offer only flagged styles, if P2 touches it).
- (connector side) **Draft screenshots:** `page_screenshot` renders a never-published page from its edit route, so the
  page editor's bar and `+` rows show in the shot. Request for the library side: mark the editor-only chrome
  (`PageControls`' bar, the add-section rows, section menus) with `data-dms-edit-chrome`; the screenshot hides any
  element carrying it.
- (library side, P1/P2/P6, 2026-12-16) **For the connector:**
  - **Band centring.** `design_starter/pages.js` emits `mr-auto ... max-w-6xl` for the header, content and footer
    bands, and the same in `layouts.centered`. That leaves the right strip in a top-nav-only layout. Emit
    `mr-auto in-data-[dms-sidenav=none]:ml-auto` (or plain `mx-auto` when the theme has no side nav), and have
    `classes.txt` carry the class. Checked live with the class edited into the radio theme: the bands centre, and they
    still hug the rail when the side nav is switched on.
  - **Nav links.** The top nav (`layout.options.topNav.nav: 'main'`) lists the pattern's pages that are top level
    (no `parent`), not `published: 'draft'`, and without `hide_in_nav: true`, in `index` order, labelled by `title`.
    For a design whose nav has several links:
    - make one page per link;
    - or, for in-page links, a **link page**: a page row with `title` (the label), `url_slug`, `index` and
      `nav_link`, e.g. `nav_link: "/wkrl#visit"` (site-absolute, the pattern's base plus the section's anchor).
      `#visit` alone works only on the page it is on;
    - give the home page `hide_in_nav: true` when the logo already links home, or a short `title` ("Home"). The radio
      page's title equalled the logo text, so the nav read "WKRL 91.3 WKRL 91.3".
  - **Header bands** now render below the top nav on new sites (`headerPosition` defaults to `below_nav`), so a hero
    in a `top` group is right. The rebanding workaround in the example page (hero moved into a content group) is no
    longer needed. A pattern that stored `theme.layout.options` without `headerPosition` keeps the old order: the
    connector should write `headerPosition: 'below_nav'` if it ever stores layout options on a pattern.
  - **Done, from your requests:** `page: true` is on `primary`, `action` and `plain` in `Button.theme.jsx`, so the
    connector's fallback list can go. `data-dms-edit-chrome` is on the edit bar (`PageControls`' `EditPane` and the
    busy indicator), both add-section rows, the section hover/editing frames and both section menus
    (`menuPosition`). Not done: the editor's Insert Button still offers every style. It was not touched by P2.

## Follow-ups (not in this task)

1. `navNote` in `dms-mcp/src/pages.js` hard-codes `/#visit` in `nav_how`; it must use the pattern's base (`/bakery#visit`).
2. `page_create` leaves an empty `default` content band; A's live page kept ~110 px of blank space under the hero.
3. Nav links land 170 px below the top (`ScrollToHash` offset) while buttons land at 0: make them agree.
   **Done 2026-12-16:** both go through `scrollToElement` (`utils/sectionAnchor.js`), which sets the target's
   `scroll-margin-top` to the bottom of whatever fixed or sticky bar covers the top of the window (measured, not
   a constant; full-height overlays ignored) and calls `scrollIntoView`. `ScrollToHash`, the in-page nav rail,
   lexical headings and Card `#` links all use it. Checked on a starter: side nav (no bar) → 0 for nav links,
   `/page#id` and buttons; top nav (a 65 px bar) → 65 for all three, at 1280 and 390. Tests in
   `sectionAnchor.test.js`. Also: the default theme's `header` band no longer grows (`flex-1`) or has
   `min-h-[200px]`, which left up to ~300 px under a short hero on a short page (`LayoutGroup.theme.jsx`; lab
   themes define their own header styles). The doubled 16 px section padding (wrapper + inner) is left as is: it
   applies to every site.
4. The draft view's nav marks unpublished pages with `*`; say so in `page_screenshot`'s result.
5. Neither agent opened the pages skill; both read the example via `read_next`. Put the pages skill first in `read_next`, or fold its key rules into the example.
6. A has no nav links and no h1 (its name is a `{style=display}` paragraph); the logo links to `/`, not the section's home (**fixed 2026-12-16:** the default `Logo` links to the pattern's home, `MountContext.baseUrl`, unless the theme names `logo.linkPath`; lab themes keep `/`; the connector's `site_set_name` sets `linkPath` per pattern); the site title can't be set through the connector ("Admin").
7. B removed its own call-to-action button for want of a target (`#top`).
