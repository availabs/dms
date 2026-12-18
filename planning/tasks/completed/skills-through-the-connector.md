# The skills through the connector: one source of how-to for every agent

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** done · **Created by:** amuro@albany.edu · **Edited by:** amuro@albany.edu

## Goal

An agent using DMS through the connector (a chat app, or an agent in a starter app) reads the same skills Claude
Code reads in this repo, and can carry out every step they describe with the connector's tools. The thinner
rewrites in `packages/dms/docs/design-system/` and `docs/theme/` go away.

Follows [skills-self-contained.md](../completed/skills-self-contained.md), which made every reference in `skills/`
resolve inside the folder. Part of the design work in
[agent-design-systems-full-method.md](./agent-design-systems-full-method.md): the P10 runs passed every check but
came out generic, partly because the connector served a short version of the method and partly because
`section_add` could only add rich text to the main band.

## Decisions

- **A package of its own: `@availabs/dms-skills`** (`packages/dms-skills/`, MIT). It ships `skills/` as it is,
  `examples/` included (13 MB). The connector depends on it; `@availabs/dms` does not, so apps that never use an
  agent don't carry the examples. The package is built from `src/dms/packages/dms-skills/`, which stays the one copy that is
  edited (a copy step at pack time, not a second folder in git).
- **The connector reads skills like the other docs.** `docs_list` lists every skill (`skills/<name>.md`) and the
  examples README; `docs_read` reads any text file under `skills/`, examples included, by the same relative path a
  skill's link uses (`./examples/themes/x.js` from a skill is id `skills/examples/themes/x.js`). Binary files are
  listed, not read.
- **Each skill says how to do each step both ways.** A short "CLI / connector" table near the top of every skill
  that has steps: the action, the CLI command, the connector tool. Where the connector can't do a step yet, the
  table says so rather than leaving the agent to find out.
- **`section_add` and `section_update` take what `dms section create --data` takes:** the section's element type
  and data, its group (header, content, footer or a named band), size, padding, height and card chrome, so the
  pages skill's recipes run through the connector.
- **The connector-only parts of the method move into the skills:** the direction step (`DIRECTION.md`,
  `data-signature`), the look-and-revise step with `page_screenshot`, the `tokens.js` file and the `design_check` /
  `theme_check` criteria. Then `docs/design-system/` and `docs/theme/` shrink to one entry page each that points
  into the skills, and the tool messages that cite them point at the skills.

## Phases

- [x] P1. `@availabs/dms-skills`: the package (`files`, README, MIT), the
  connector's dependency on it, `docs_list` / `docs_read` over it (ids, examples, binaries listed only), the
  starter's `AGENTS.md` pointing at it, the release smoke test packing it. (Owner, 2026-12-16: no copy step —
  `packages/dms-skills/` is the source itself: the skills at its root, `examples/` beside them, the index as its
  README.md. The move from `skills/` is the lead's, after P3.)
- [x] P2. `section_add` / `section_update` with the CLI's full section data: element type and data, group, size,
  padding, height, chrome; `section_types` describing them; checks against the theme as today; tests.
- [x] P3. Fold the connector-only method into the skills (design and theme skills), retire `docs/design-system/`
  and `docs/theme/` to entry pages, repoint tool messages and other docs.
- [x] P4. The "CLI / connector" table in every skill with steps, written against the tools as they are after P2.
- [x] P5. Rerun briefs A (bakery) and B (radio station) with a fresh agent and only the connector; compare by eye
  with P10 and with a lab design system. (Run 2026-12-16; results under Checks and in the progress log. Mixed: the
  bands and the look-and-revise loop now reach the live page, B clearly; A came out blander than P10.)

## Checks

| Check | Result |
|---|---|
| P5 rerun (2026-12-16, `scratchpad/p5/`: working tree packed incl. `@availabs/dms-skills`, two fresh starters, production, OAuth bearer to `/mcp`, `claude -p --model sonnet`, connector only; A 5110/5111, B 5120/5121) | A (bakery): 89 calls, 1 error (theme JSON), 595 s, $3.15; did **not** wait for the direction. B (radio): stopped at the direction (2 calls, $0.13), resumed with "Looks good, go ahead.": 106 calls, 1 error (tried a `bash` tool), 781 s, $3.99. Both `design_check` 12/12; `theme_check` 0 problems, but `keep_default` used (A 8 keys, 282 classes; B 6 keys, 330 classes; P10 had none). Docs read: the design and theme skills (several pages each) and the old entry pages `dms/docs/themes.md`, `dms/docs/pages.md`; neither read `creating-pages-from-a-design-pattern.md`, any example, or called `docs_list`. Bands: A put the hero in a full-width tinted header band; B built Hero / Intro / Schedule (`content_alt`) / Get involved / footer bands plus two `ticker` strips, with `element_type: lexical` for the hero. Revision after looking: A re-banded the live page after two shots (layout only); B rewrote and republished the theme (1.1.0, 1.2.0) and added sections after shooting the live page. No design-system file rewritten after its own shot except B's `index.html`. By eye: B's live page is much closer to its design than P10 (black hero band, tinted schedule band, heavy rules between bands, footer band, mono labels, highlighter titles); A's live page lost its own eyebrows, CTA buttons, tinted Visit band and footer and is plainer than P10 A. Shots `scratchpad/p5/{A,B}/shots/`. |

## Progress log

- 2026-12-16: task written. P1 and P2 (connector code) and P3 (docs) started in parallel; P4 after P2 and P3.
- 2026-12-16: P3 done. The design skill gained §0.5 (direction), the repo/connector table, the connector file
  contract, `ds-nav.js` rules, §7.2.2, §8.0.6-§8.0.8 (`tokens.js`, files, markers), §8.2 (looking, `page_screenshot`),
  §10.1-§10.4 (`design_check` criteria, `looked_at`, review); the theme skill the connector steps and server rules,
  §3.1.1, §3.1.59, §3.3's design-page-to-keys table, §5.1, §6.1.3, §9.1 (`theme_check`, `keep_default`, preview
  walk), and fixes from the code (`modal`/`input` are styles, `closeButtonStyle`, `mobileButtonStyle`, mr-auto/gap-0
  in the 12-col examples); the pages skill §8.4. `docs/design-system/` and `docs/theme/` are one entry page each;
  tool messages and `docs/pages.md` point at `skills/<name>.md`. dms-mcp `npm test`: 36 pass. Two messages in
  `server.js` (P1/P2's file) still cite `dms/docs/design-system/direction.md` and `looking.md`.
- 2026-12-16: P1 done. `packages/dms-skills/` (`@availabs/dms-skills` 0.1.0-next.0, MIT, `files`: `*.md`,
  `examples`, `index.js`; `index.js` exports `skillsDir`), laid out for the skills at its root (owner's change: no
  copy step). dms-mcp depends on it (linked into its node_modules); `docs.js` reads only the package: `docs_list`
  lists `skills/<name>.md` (README.md is `skills/README.md`, LICENSE.md left out) and `skills/examples/README.md`,
  `docs_list { folder }` a folder's files with binaries marked; `docs_read` reads any text file by `skills/<path>` or
  by a skill's relative link (`from`), refusing `..`, absolute paths, symlinks out, folders and binaries. Starter
  `AGENTS.md` points at `node_modules/@availabs/dms-skills/` and the connector ids; `create-dms-app` takes the packed
  skills tarball; `npm-release.mjs` packs it and checks every `.md` of the package is installed and listed.
  `npm run smoke:npm` passes (before the move the package holds only its own README, so 1 skill is listed).
  `test/docs.test.js` reads `skills/` in the package's place until `packages/dms-skills/examples/` exists.
- 2026-12-16: P2 done. `section_add` / `section_update` take `element_type` + `element_data`, or `data` shaped like
  `dms section create --data` (a flat `element-type` refused), `group` (header / content / footer / sidebar / a band's
  name or displayName; a missing band is made as the page editor makes it, a new name a new band at
  `group_position`), `group_style` (checked against the theme's layoutGroup styles), `position` (within the band),
  `size`, `padding` (a step or per-side steps; class strings refused), `height`, `bg`, `border`, `radius`; unknown
  element types refused with the list (built-ins + the theme's `pageComponents` + types in use on the pattern).
  `section_types` describes types, bands and options; `page_read` shows bands, each section's band, place and
  layout, and other types' `element_data`. `test/pages.test.js` (real server); dms-mcp `npm test`: 36 pass. Live:
  a starter app built from the packed tarballs, hero in a header band and footer in a bottom band through the
  connector, published: `scratchpad/skills_conn/shots/home_published.png` (and `home_mobile.png`). Seen live: a
  Card bound to no dataset renders empty (section_types now says so), and top/bottom bands span the window under a
  side nav (section_types points at a content band with `group_style: "header"` for an aligned hero).
- 2026-12-16 (lead): skills moved from `src/dms/skills/` to `src/dms/packages/dms-skills/` (36 skills + `examples/`;
  the index became the package README, with the placeholder's reading notes folded in). 406 references in 209
  files across dms-template and dms repointed by script (`CLAUDE.md` files, planning docs, theme and plugin
  scripts, library comments); completed task docs and the September flight-levels JSON logs left as history.
  0 of 72 markdown/HTML links to the new place broken. The docs test's temporary fallback removed; dms-mcp
  `npm test` 36/36; `docs_list` lists 37 skill docs from the package.
- 2026-12-16: P4 done. All 35 skills have a **CLI / connector** table after the intro (`## CLI / connector`; in the
  design and theme skills a `### … step by step` table under their existing repo/connector comparison), 3-10 rows,
  linked to the skill's sections; the index README says the tables exist and that `docs_read` ids are
  `skills/<name>.md` (and step 4 of "Adding a new skill" asks for one); the starter `AGENTS.md` has one line on them.
  Gaps recorded where the connector can't do a step: a page's own fields (`sidebar`, `filters` page variables, band
  flags `isModal`/`railHost`, title/slug after create); datasets and environments (list, columns, query,
  `colorDomain`); uploads (`file_upload` sources, GIS/CSV to a pgEnv; `upload_link`/`file_import` take fonts and
  images into a static app or theme draft only); other rows (mapeditor symbology catalog, pattern settings such as
  the compact sidenav, authority marks); clicking through the editor (edit mode, section menus, RRL, Refresh Meta,
  console and tile requests); code and server steps (section components, column types, pattern types, icons,
  `register-formats.js`, grants in the admin); plugin section types (`Map`) are offered only once a section of the
  pattern uses them. Fixes from the code: `Graph` and `AVL Graph` are one component and new sections use `Graph`
  (authoring-graphs, creating-reports' UI step; the picker hides `AVL Graph`, `section_add` refuses it);
  `dms section create --element-type/--title` write top-level keys the renderer ignores, so the pages skill's quick
  reference and §5.1, its Card swap step, now-airing §5 and the nav-rail recipe use `--data` with the `element`
  wrapper; two anchors in creating-reports/creating-routes pointed at traversing-report-pages for sections now in
  traversing-dms-pages. Link check: 479 links in the skills, 0 broken (42 broken links remain inside copied files
  under `examples/`, pointing at their original repos). dms-mcp `npm test` 36/36.
- 2026-12-16: P5 run (details in Checks), no code changed. Servers left running: A `scratchpad/p5/A` 5110 (content
  5111, pid 523090), B `scratchpad/p5/B` 5120 (5121, pid 523139). Defects seen: (1) a section's `border: true`
  renders the theme's `borderSides` only, so B's cut-out offset shadow, written into the legacy `border.full` key,
  never reaches a live card, and `theme_check` doesn't say so; (2) CTA buttons and eyebrows from both designs don't
  reach the live page (rich text only in practice; A dropped eyebrows it had in P10); (3) no tool removes an empty
  band, so B filled a leftover band with a second ticker strip above the top nav and A left empty bands; (4) agents
  read `dms/docs/pages.md` instead of the pages skill, never the examples; (5) `keep_default` lets both skip 6-8
  theme keys the design shows; (6) the ~160 px empty right strip at 1280 remains (sections end at ~1120-1170 while
  bands span the window); (7) B's `components.html` is 675 px wide at 390; (8) the direction wait is still a coin
  toss (this time A skipped it, B waited); (9) `/design` still 404s the tessera mark.
- 2026-12-16 (lead): checked P5's screenshots by eye; agree with its verdict. B's live page now matches its design
  closely (bands, hero, ticker, schedule band, footer); lost: card offset shadows, label strips on cards, the CTA
  button, the design's top nav links. A is plainer than in P10. Task closed; follow-ups below.

## Follow-ups (not in this task)

- Card chrome can't carry a shadow: `section_add`'s `border` renders `sectionArray` border classes only; a design's
  shadow on cards has nowhere to go (and `theme_check` doesn't warn when one is set on an unread key).
- Buttons and eyebrows: give the connector a button element (or a documented rich-text button style) and make the
  pages skill's recipe for them reachable.
- A tool to remove a band; `section_types`/`page_read` already show bands.
- The old entry pages `dms/docs/pages.md` and `docs/themes.md` are read before the pages skill: shrink them to
  pointers, like the design-system ones.
- `keep_default` lets an agent skip keys the design shows (8 and 6 in P5): require a reason per key.
- Page-level fields through the connector (sidebar, filters, band flags, title/slug), dataset reading, and the other
  gaps P4 listed.
- The CLI's `section create --element-type` writes a shape the renderer ignores; fix the CLI and `dms-cli/docs`.
- Direction approval is still unreliable (A skipped it this time).
