# Design to live page: the fixes from the skills rerun

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** done · **Created by:** amuro@albany.edu · **Edited by:** amuro@albany.edu

## Goal

Close the gaps the P5 rerun of [skills-through-the-connector.md](../completed/skills-through-the-connector.md)
found between an agent's design system and its live site, so a design's signature details reach the page and
agents land on the right skill.

P5 found (both briefs run by a fresh agent with only the connector):
- Neither agent read the pages skill or an example: the old `dms/docs/pages.md` and `docs/themes.md` entry pages
  caught them first.
- B's cut-out card shadow, a signature detail, never reached the page: section chrome has no shadow setting, and the
  theme key the agent used isn't read.
- Buttons and eyebrows came out as plain rich text: there is no button element the connector can place.
- No tool removes a band, so a leftover band was filled with filler.
- `keep_default` let agents skip 8 and 6 theme keys their design shows.
- The CLI's `section create --element-type` writes a shape the page renderer ignores (blank section).

## Phases

- [x] P1. Entry pages point at the skills: `packages/dms/docs/pages.md` and `docs/themes.md` (and any other entry
  page that duplicates a skill) shrink to a pointer and a section map, as `docs/design-system/index.md` did. Tool
  descriptions and messages that name them say which skill to read.
  - `pages.md` → `skills/creating-pages-from-a-design-pattern.md` with a section map; the connector facts the skill
    lacked (Markdown rules, landing page, rows, drafts/publishing, who may) appended to the skill as
    "Connector notes (from docs/pages.md)". Dropped as stale: the `lexical.styles` index-1 placeholder (styles match
    by name now) and "every section goes in the main band" (`section_add` takes `group`).
  - `themes.md` → `skills/translating-design-system-to-dms-theme.md` (every fact was already in the skill's
    opening section); `theme/index.md` no longer sends readers back to `themes.md` for the tool calls.
  - Kept: `static-apps.md` (the skill `building-a-static-app.md` points at it), `files-in.md`, `publishing.md` (no
    skill covers them), `design-systems.md` (already a short pointer).
  - `dms-mcp/README.md` names the skills. The tool descriptions in `dms-mcp/src/server.js` (`themeGuide`,
    `pagesGuide`, `design_create`'s guide) were handed to the P3–P6 work, which owns that file.
- [x] P2. The CLI: `section create --element-type/--title/--level` write the nested `element` shape the renderer
  reads (or are refused with the `--data` form); `dms-cli/docs` and the skills' copy updated; a test.
  - `--element-type` writes `data.element['element-type']`; `--title` / `--level` stay top-level, where
    `section.jsx` reads them (`value.title`, `value.level`): only the element type was in the wrong place. Flags
    override the same keys of `--data` and keep the rest. A flat `element-type` / `element-data` in `--data` or
    `--set` is moved into `element` (`nestElementKeys`, `dms-cli/src/commands/section.js`); `section update`
    merges over the section's current element and sends it whole. `create` adds a `trackingId` when missing.
  - Test: `dms-cli/test/run.js`, "section create --element-type/--title/--level write the shape the page reads".
  - Docs: `dms-cli/docs/{README,TYPES,EXAMPLES}.md` and their copies in `dms-skills/examples/documentation/dms-cli/`,
    `dms-cli/CLAUDE.md`, the skills `adding-an-in-page-nav-rail.md` and `now-airing-card.md`. The warnings in
    `creating-pages-from-a-design-pattern.md` (§2, §5.1, §5.2, §8 failures table) were handed to the P3–P6 work.
- [x] P3. A card shadow: a theme-defined set of section shadows (like `bg`, `border`, `radius` in
  `pages.sectionArray`), rendered by the section, offered by `section_types`, set by `section_add` /
  `section_update` `shadow`; the theme skill says where a design's card shadow goes; `theme_check` warns when a
  draft sets a key nothing reads (the legacy key B used).
  - Found in place already: the section renders `shadow` (`sectionArray.jsx` `resolveShadow`, from
    `pages.sectionArray.styles[i].shadows[name]`) and the section menu has a Shadow list from the same map; only the
    library's default theme offered none. Added `shadows: { none, sm, md }` to `sectionArray.theme.jsx`.
  - dms-mcp: `gridOffer` reads `shadows` (merged, `_replace` honoured); `section_add` / `section_update` / `data`
    take `shadow` (checked; `"none"` clears it, as the menu does); `section_types` options and `page_read` show it.
  - `theme_check` (`themes.js unreadKeys`): warns, with or without a design system, about a sectionArray style's
    legacy `border` presets, a singular `shadow`, keys the grid doesn't read (`SECTION_ARRAY_KEYS`, tested against
    the library file), and flat keys beside (or without) `styles` in `pages.sectionArray`, `button`, `textSettings`.
  - Theme skill §3.1.58 (where a card shadow goes, the key shape, why not `border`), §9.1 (the new warnings).
- [x] P4. Buttons and eyebrows: the smallest platform answer that lets an agent (and an author) place a styled
  button and an eyebrow label on a page through the connector: find what the library already has (Lexical button /
  link styles, theme button styles, a Card cell) before adding anything; document the recipe in the pages skill and
  in `section_types`.
  - What existed: Lexical's `ButtonNode` (Insert Button; `style` = a `button.styles` name) and
    `StyledParagraphNode` (`/Style:` menu; `styleKey` = a `textSettings` key). Authors had both; the connector's
    Markdown had neither. No new node: `markdownToLexical.js` now reads `[Label](/path){button}` /
    `{button=<style>}` and `{style=<key>} text`, writing those nodes' JSON; `lexicalToMarkdown` writes them back.
  - The library's default `textSettings` gains an `eyebrow` key (`t-metaSM`, graphite), so every theme has one to
    restyle and authors see `/Style: eyebrow`.
  - dms-mcp: `inlineOffer` (button styles merged as `mergeTheme` merges them, text keys); `section_add` /
    `section_update` refuse an unknown button or text style with the theme's list; `section_types` gives
    `buttons.page_styles` and `text_styles.named` and the syntax in `content`.
  - Pages skill §5.7.2 (the recipe), §5.6.6 and §2's connector table.
- [x] P5. Removing a band: a connector tool (and CLI command if missing) that removes an empty band, or a band with
  its sections; `page_read` shows the result.
  - `band_remove { page, pattern?, band, with_sections? }` (`pages.js removeBand`): finds the band by name,
    displayName or header/footer/sidebar/content; refuses a band with sections (naming them) unless
    `with_sections`, which deletes each as `section_remove` does (room sync included), then rewrites
    `draft_section_groups`. Returns the remaining bands.
  - No CLI command: not trivial to add without `dms-cli/src/commands/section.js`/`page.js` (the P1–P2 work's files
    at the time). The skill's table gives the CLI route (`dms page update` of `draft_section_groups`).
- [x] P6. `keep_default` takes a reason per key, and `theme_publish` refuses a key the design shows without one;
  the theme skill says what counts as a reason.
  - `keep_default: { key: reason }`. The old list form is **refused** (not warned), with the new form spelled out
    for the keys given: the point is that a kept key has a stated reason. A reason under 12 characters, a filler
    ("ok", "fine", "default", "not needed", …) or the key's own name is refused. The publish result returns
    `kept_default` and a `tell_the_user` line. With no design system to compare with, reasons given are still
    checked and returned.
  - Theme skill §9.1: the form, what counts as a reason (the default compared and matching, or the site never
    shows it) and what doesn't.
- [x] P7. Rerun briefs A and B with a fresh agent and only the connector (P5's harness); compare by eye with P5.
  - Details in Checks. Shadows, eyebrows, `band_remove` and `keep_default` reasons all worked through the
    connector; B never read the pages skill and placed no buttons or eyebrow syntax; A placed buttons and then
    removed them itself (their `#anchor` targets don't exist).

## Checks

| Check | Result |
|---|---|
| dms-mcp `npm test` | 43 pass, 0 fail (new: `test/theme_keys.test.js` 4; `test/pages.test.js` +3 subtests: shadow, button+eyebrow, band_remove; `design.test.js` keep_default updated) |
| library vitest, touched dirs (sections, lexical, themes) | 27 pass (`markdownToLexical.test.js` +2 tests, round trip extended) |
| library vitest, whole suite | 20 failed / 1186 passed: the known 20 (adminPermissions, avlGraph, avlMap, radio, sectionGroupCollapsible, settingsRegistry, syncDelta, userMenus, deriveAuthVocabulary), none in touched files |
| Live, a starter app from packed tarballs (scratchpad `fixes/`, port 5130) | theme `crumb` with a `cutout` shadow, a `button.styles` `default` + `ghost`, a `textSettings.eyebrow`; `theme_check` flagged the legacy `border.full` and a made-up `cardShadow`; `theme_publish` refused the list form and an "ok" reason, published with a reason and returned it; a hero (eyebrow, h1, two buttons) and three shadowed cream cards (eyebrow, h3, button); a leftover band refused then removed `with_sections`; published; signed-out screenshot shows eyebrow colour, both button styles and the offset shadows |
| P7 rerun (2026-12-16, scratchpad `p7/`: working tree packed incl. dms-skills, two fresh starters, production, OAuth bearer to `/mcp`, `claude -p --model sonnet`, connector only, briefs unchanged; A 5140/5141, B 5150/5151) | A (bakery): 90 calls, 0 errors, 527 s, $3.06; did not wait for the direction (said so). B (radio): stopped at the direction (2 calls, $0.13), resumed with "Looks good, go ahead.": 97 calls, 0 errors, 692 s, $3.42. Both `design_check` 12/12. Docs: A read the design skill, the theme skill (7 slices), **the pages skill (first 150 lines only)** and `docs_list skills/examples/themes`; B the design and theme skills and the same `docs_list`, **not** the pages skill; neither opened an example file. `theme_check`: both 0 problems, warned on the legacy `sectionArray.styles[0].border` (both ignored it). `keep_default`: A 9 keys with reasons (navigableMenu, multiselect, buttonSelect, dataCard, icon, table, avlGraph, map, filters: "the landing page has no …"), accepted and reported to the user; B none needed. Sections: A hero `{style=eyebrow}` + `{button=primary}` / `{button=action}`, card eyebrows `{style=eyebrow}`, cards `bg`/`border`/`radius`/`height: fill` (design says no shadow); B `shadow: "slab"` on all 9 cards, labels as `#####` headings, no `{button}` / `{style=}` although `section_types` offered both. Both first put the hero in `group: "header"`, saw it render **above the top nav** on the live shot, and rebuilt it in a content band with `group_style: header` via `band_remove` (A 4 calls, empty bands; B 5, four `with_sections`, then 12 sections re-added). A then removed its hero buttons (anchors `#bakes`/`#visit` don't exist). By eye vs P5: B's cut-out slab shadows now on every live card, dashed "taped" rules between bands, black hero; still lost: buttons (Become a DJ, See the shows), red ON AIR tag, the design's nav links, black "night" card. A: eyebrows back (hero + cards), a footer band, tinted hero and Visit card; lost: CTA buttons, nav links. Seen: first visit after the theme switch painted unstyled (A and B, agents' own shots); `page_screenshot as_user` of an unpublished page shows only the nav (both). Shots `scratchpad/p7/{A,B}/shots/`, agents' own in `p7/{A,B}/agent_shots/`. |

## Progress log

- 2026-12-16: task written. P1–P2 and P3–P6 started in parallel; P7 after.
- 2026-12-16: P3–P6 built and checked (Checks above). The section's shadow rendering and menu were already in the
  library; P3 added the default theme's shadows and the connector side. P4 is Markdown syntax for two existing
  editor nodes, no new node. Also took the P1 hand-offs: `server.js` guide lines point at the skills, and the pages
  skill's `--element-type` warnings (§2, §5.1, §5.2, §8) now describe the fixed CLI. Seen live: the first visit
  right after `site_use_theme` painted before the site's CSS applied (unstyled buttons, no shadow); every later
  visit was styled. Not chased here.
- 2026-12-16: P2 done: the CLI's section flags write the nested shape; dms-cli tests 43/43.
- 2026-12-16: P1 done: `docs/pages.md` and `docs/themes.md` are pointers with section maps; the pages facts the
  skill lacked are its "Connector notes" section. The server.js tool-description strings are left to P3–P6.
- 2026-12-16: P7 run (Checks), no code changed. B's signature shadow and A's eyebrows now reach the live pages;
  buttons still don't (B never used the syntax, A removed its own for want of anchor targets). Defects seen: a
  `header` band renders above the top nav and both agents lost a round to it; `page_screenshot as_user` of a draft
  shows an empty page; first visit after the theme switch unstyled (both); `section_types` lists UI-internal
  button styles (`modalCancel`, `drawerClose`, `default Buttons`, ...) as page styles; ~160 px empty right strip at
  1280; nav shows a duplicate home link instead of the design's links; `/design` 404s the tessera mark. Servers
  left running: A `scratchpad/p7/A` 5140 (content 5141, pid 543259), B `scratchpad/p7/B` 5150 (5151, pid 543315).
- 2026-12-16 (lead): checked P7's screenshots by eye. B: slab shadows on every card, dashed rules, black hero,
  yellow on-air strip, mono labels: the closest a connector agent has come to its design. A: eyebrows back,
  kraft cards, Visit card, footer band. Buttons reach neither page (B never wrote them; A wrote them, saw them
  render, then removed them because there was nothing to link to). Task closed.

## Follow-ups (not in this task)

1. A `header` band renders above the site's top nav (both agents, `p7/{A,B}/agent_shots/call07*_1.png`); each
   spent a round rebuilding. Decide whether header bands sit below the nav, or warn in `section_types`.
2. `page_screenshot as_user` of a never-published page shows only the nav, with no hint to look at the draft
   (`dms-mcp/src/screenshot.js`, `dms-server/src/screenshot/render.js`): render the draft or say so.
3. First visit after `site_use_theme` paints unstyled (seen in both runs).
4. Button targets: sections have no anchors to link to, so in-page CTAs have no target; `section_types` lists
   UI-internal button styles (`modalCancel`, `drawerClose`, `navMobile`, …) as page styles (`inlineOffer`).
5. One agent in two still doesn't read the pages skill; none opens an example.
6. Still open: the ~160 px empty right strip at 1280 px; the nav shows a lone home link instead of the design's
   links; `/design` 404s the tessera mark; the legacy `border` presets in agent themes (now warned, ignored).
7. An h1 in a `style: Dark` section on a black band was black on black (B's theme).
