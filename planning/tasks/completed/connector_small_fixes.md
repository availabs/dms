# Connector small fixes: the follow-ups from the design-to-live-page rounds

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** done · **Created by:** amuro@albany.edu · **Edited by:** amuro@albany.edu

## Objective

Fix the small, connector-only follow-ups listed in
[design_to_live_page_round_2.md](./design_to_live_page_round_2.md) and
[design_to_live_page_fixes.md](./design_to_live_page_fixes.md). Scope: `packages/dms-mcp`,
`packages/dms-skills`, and `packages/dms-cli` for the site name only. Nothing in `packages/dms/src`,
`packages/dms-server` or `packages/create-dms-app` was changed.

## Items

- [x] 1. `navNote` (`dms-mcp/src/pages.js`) hard-coded `/#visit` in `nav_how`. It now uses the pattern's
  base: `/bakery#visit` for a pattern at `/bakery`, `/#visit` at `/`. The `nav_link` refusal for a bad
  link gives the same form (it gave `/bakery/#visit`).
- [x] 2. The empty `default` band. `page_create` still makes it, as the editor does, so a page nobody has
  touched still has a band for an author to add to. `section_add` now drops it, while it holds no section,
  when a section goes into any other band. The result says so (`empty_band_removed`). A later section for
  the content band makes it again, after any content bands already there (it used to come back at index 0
  and tie with them). A page whose first section goes into the content band keeps it.
- [x] 3. `page_screenshot`'s note for a draft says that the draft view's nav lists unpublished pages,
  each marked with a `*` (library `utils/nav.js`), and that visitors see neither.
- [x] 4. `read_next` already listed the pages skill first. The `next` text and `section_add`'s
  description now say "read the pages skill first", then the example, and name §5.7.2 to §5.7.5. The
  example opens by naming the skill sections it applies, then gives the key rules in brief (h1, button
  targets, link pages and the base path, `hide_in_nav`, `site_set_name`, bands, the draft `*`, ask before
  publishing). The old one-line list of links is gone.
- [x] 5. The site's name. A new site shows "Admin" beside the logo. That is the library logo's default
  `title` (`ui/components/Logo.theme.js`), read from the pattern's theme merged with the pattern's own
  overrides; the site row's `site_name` isn't read there. The new code writes what the admin writes:
  - the site row's `site_name` (admin format; the admin's site settings);
  - each pages pattern's `theme.logo.title` (Pattern Editor → Theme → logo → title, `themeEditor.jsx`,
    `apiUpdate({ id, theme })`);
  - with `logo_link`, `theme.logo.linkPath` (the logo went to `/`, not to a pattern's home at `/crumb`:
    round 2 follow-up 6).
  Shared code in `dms-cli/src/utils/site_name.js`. Connector: `site_set_name { name, pattern?, logo_link? }`.
  CLI: `dms site set-name "<name>" [--pattern <p>] [--logo-link /crumb]`. Both go through the Falcor API
  (`dms data edit`), not SQL.
- [x] 6. Pages skill §5.7.5 "The page's name is an h1" (and a row in the §2 table). The example says it
  where the hero is written.
- [x] 7. Every call-to-action button has a real target (an anchor, a page or a URL), never `#top` or `#`.
  This is in §5.7.3 and the §2 table. The example shows a button to another page (`/crumb/order`) and
  notes that "Back to top" in the footer is a text link, not a call to action.
- [x] Other connector-only follow-ups, checked:
  - round 2 #6, the logo links to `/`: fixed by `logo_link` (item 5).
  - fixes #2 (screenshot of a never-published page) and fixes #4 (UI-internal button styles in
    `section_types`): already done in round 2. The tests assert both.
  - Not connector-side, left for the library/server owners: round 2 #3 (nav links land 170 px down because
    of `ScrollToHash`'s offset, while buttons land at 0), fixes #6 (the empty right strip, the lone home
    link), fixes #7 (an h1 in a Dark section drawn black on black).

## Files

- `packages/dms-mcp/src/pages.js`: `navNote` and `checkNavLink` base path; `resolveGroup` gives a
  re-made `default` band the next content index; `addSection` drops the empty `default` band.
- `packages/dms-mcp/src/screenshot.js`: the draft note about `*`.
- `packages/dms-mcp/src/docs.js`, `src/server.js`: the `next` text and `section_add`'s description;
  `site_set_name` registered.
- `packages/dms-mcp/src/themes.js`: `setSiteName` (a wrapper with the note).
- `packages/dms-mcp/README.md`: `site_set_name` row.
- `packages/dms-mcp/test/pages.test.js`: a new subtest. It checks `nav_how` with `/bakery#visit` (and `/#visit`
  at `/`), the default band dropped and kept, and `site_set_name` (the site row and both patterns'
  `theme.logo`, plus the refusals).
- `packages/dms-cli/src/utils/site_name.js` (new), `src/commands/site.js`, `bin/dms.js`: `dms site set-name`;
  `docs/README.md`, `CLAUDE.md`; `test/run.js`: a set-name test.
- `packages/dms-skills/creating-pages-from-a-design-pattern.md`: §2 rows (site name, h1, button
  targets), §5.7.3 targets, §5.7.4 the draft `*`, §5.7.5 the h1.
- `packages/dms-skills/examples/pages/landing_page_through_the_connector.md`: the opening rules,
  `site_set_name`, the h1 and button-target notes, the `*` note.
- `packages/dms-skills/translating-design-system-to-dms-theme.md`: the logo bullet names `site_set_name`.

## Testing

- [x] dms-mcp `npm test` (pages test on port 5310): 48 passed, 0 failed.
- [x] dms-cli `npm test` (`DMS_TEST_PORT=5312`, stack 5313): 45 passed, 0 failed.
- [x] Live, 2026-12-16: a copy of a `create-dms-app` starter on 5310, driven in process by the working-tree
  dms-mcp, with `playwright-core` linked in for the screenshot route.
  - `pattern_create Bakery /bakery` → `nav_how` says `nav_link: "/bakery#visit"`.
  - The new page has bands `default` and `sidebar`. A hero in `header` returned `empty_band_removed`. The
    draft, and after `page_publish` the published `section_groups`, are `sidebar`, `header`, `Menu`, `Visit`,
    with no `default`.
  - `site_set_name { name: "Crumb Bakery", logo_link: "/bakery" }` → `site show` says "Crumb Bakery".
    Signed out, the logo reads "Crumb Bakery" and links to `/bakery`.
  - `dms site set-name "Crumb Bakery" --pattern Bakery` works against the same server.
  - A draft screenshot of the never-published `/bakery/about` shows "About *" in the nav, and its note
    explains it.
  - Shots: `/tmp/claude-1000/s/437008218592/scratchpad/small_conn/shots/final1_page_screenshot_1.png` (the
    published page), `final2_page_screenshot_1.png` (the draft, with `*`), `signed_out_bakery.png`.
  - The space under the hero (h1 bottom at 99 px, the next h2 at 404 px) is padding: the header band
    style's and the Menu band's. No empty band is in the page's groups.
