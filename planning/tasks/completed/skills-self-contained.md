# Skills that stand on their own: every reference inside `skills/`

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** done · **Created by:** amuro@albany.edu · **Edited by:** amuro@albany.edu

## Goal

`src/dms/skills/` becomes the one source of how-to knowledge for every agent: Claude Code in a repo, an agent in a
starter app, and a chat agent through the connector. For that, no skill may point outside the skills folder. Today
the 36 skills cite 247 distinct paths outside it: client themes and design systems in dms-template, scripts,
planning docs and library source.

After this task:
- every link and path in a skill resolves inside `skills/`;
- the code and designs the skills use as worked examples are copied into `skills/examples/`;
- facts the skills took from library source are written into the skill itself.

## Decisions (owner, 2026-12-16)

- **Client examples are copied as they are**, into the public MIT repo: TransportNY, MitigateNY, Tessera, WCDB,
  FUSION and the rest. The owner accepted that they become public.
- **Library source is not copied.** Where a skill says "see `src/ui/components/Layout.jsx`" or "the defaults in
  `defaultTheme.js`", the fact it needs (theme keys, defaults, CLI flags, routes) goes into the skill text, and the
  file pointer goes. A connector agent can't open source files, and a copy would go stale.
- **Library docs** (`documentation/`, `voice/`, package `docs/`) are docs, not code: copy what a skill relies on into
  `examples/` (or fold it into the skill), the same as other referenced material.
- **Planning docs** (task files) are history, not examples: write the fact the skill needed into the skill, and drop
  the link.
- **No secrets.** `.env` files, credentials, tokens and passwords are never copied; scripts that read them keep
  reading the environment. Copied files are scanned for secrets before the task closes.

## Layout of `skills/examples/`

Paths mirror where the file lived, minus the repo-specific prefix, so two skills citing the same file share one copy:

| Original | Copy |
|---|---|
| `src/themes/<theme>/…` | `examples/themes/<theme>/…` |
| `src/plugins/<plugin>/…` | `examples/plugins/<plugin>/…` |
| `scripts/…` | `examples/scripts/…` |
| `references/…` | `examples/references/…` |
| `planning/<project>/…` (only non-task material: scripts, designs) | `examples/planning/<project>/…` |
| `src/dms/documentation/…`, `src/dms/voice/…` | `examples/documentation/…`, `examples/voice/…` |

Copy only what a skill cites. A cited folder is copied whole only when the skill uses it as a whole (a design system
folder, a theme folder); a cited file is copied alone. `examples/README.md` lists each example, where it came from
and which skills use it.

## Phases

- [x] P1. Design and pages skills: designing-a-dms-design-system, translating-design-system-to-dms-theme,
  creating-pages-from-a-design-pattern, transcribing-a-design-card-to-dms, card-layout, managing-design-system-icons,
  writing-site-copy, implementing-an-auth-login-page, using-the-admin-theme-editor, now-airing-card,
  modal-section-group, adding-an-in-page-nav-rail.
- [x] P2. Reports, maps and data skills: creating-reports, traversing-report-pages,
  regression-testing-npmrds-reports, creating-interactive-pages, creating-a-map-section, editing-map-symbologies,
  authoring-graphs, difference-graphs, live-cross-view-joined-section, full-text-search-filter,
  using-a-datawrapper-card, uploading-gis-and-tabular-datasets, uploading-download-files.
- [x] P3. The remaining skills and the index: README.md and every skill not in P1 or P2.
- [x] P4. Check: a script finds no path or link in any skill that leaves `skills/` or doesn't resolve; a secret scan
  of `examples/` is clean; `examples/README.md` is complete.

Next, in a later phase or task: ship `skills/` in `@availabs/dms`, serve it through the connector's `docs_read`, add
the "do X: CLI … / connector …" table to each skill, give `section_add` the CLI's full element data, and retire the
rewritten `packages/dms/docs/design-system/` and `docs/theme/` copies
([agent-design-systems-full-method.md](./agent-design-systems-full-method.md)).

## Checks

| Check | Result |
|---|---|
| Every markdown link in the 36 skills and `examples/README.md` resolves inside `skills/` | 342 links, 0 broken (one false match: `siteConfig[0](...)` in code) |
| Repo paths left in skill text | only `registering-a-pattern-type.md`'s host-app layout (`src/plugins/<name>/`), which tells readers where their own files go; allowed |
| Secret scan of `skills/` (dev login, private keys, JWTs, API keys, quoted password/token values, `.env`/credential files) | clean |
| `examples/` size | 13 MB, 599 files |

## Progress log

- 2026-12-16: task written; P1–P3 started in parallel.
- 2026-12-16: P3 done. 11 files (README + authenticating-the-dms-cli, building-a-static-app,
  creating-page-section-components, creating-routes, marking-authoritative-views, refreshing-column-metadata,
  registering-a-pattern-type, traversing-dms-pages, uploading-a-song-and-audio-player, writing-permission-rules).
  About 95 outside references removed: 16 example entries copied (2 whole plugins, mapeditor 1.7 MB and qa 664 KB,
  plus routecreation, mny components, notes, chat files, App/entry-ssr, mint-token, 2 docs, transportny scripts),
  library-source facts folded into the text, 12 task-doc links replaced by their facts. The dev account's
  email/password, written in authenticating-the-dms-cli and README, replaced by `DMS_EMAIL`/`DMS_PASSWORD`.
  Left on purpose: registering-a-pattern-type's host-app layout paths (`src/plugins/<name>/`, the
  `~/dms/packages/dms/src` import alias, `src/entry-ssr.jsx` in build commands): they say where the reader's
  own files go, not files to read.
- 2026-12-16: P2 done. 13 files. About 150 outside references removed: 110 files copied (2.9 MB) into
  `examples/` (TransportNY report scripts with `report_probe_fixtures/`, `convert_old_reports_lib/`,
  `dynamic_report_specs/`; the report, picker and MacroView components; `themev2.js`; the picker-modals mockup;
  the mny scale-filter mockup; `src/themes/CLAUDE.md`; mapeditor section/editor files; qa pages;
  `research/npmrds-reports/report-spec.md`; datasets' `internal-datasets-overview.md`). About 40 library-source
  pointers replaced by the facts or by library names (dataWrapper schema rules, source rules, the
  `?routes=` filter, the tmclinear/year-pin gotchas); about 35 task-doc links dropped or replaced by their
  facts. Stale `scripts/npmrds-reports/` paths now point at the theme's `scripts/` copies. Scratchpad scripts
  that no longer exist anywhere (`fa_styles.mjs`, corridor-view and fetch-mode seed scripts, a baselines diff)
  are described as not kept. The dev account email in uploading-gis-and-tabular-datasets and the email and
  password in the copied `build_npmrds_reports.mjs` (a P1/P3 copy) replaced by `DMS_EMAIL`/`DMS_PASSWORD`.
  Left on purpose: bare file names of library modules (`sectionArray`, `useDataLoader`, ...) as search
  handles, and bare names of copied TransportNY files, which each skill's file table maps to `examples/`.
- 2026-12-16: P1 done. 12 skills: ~236 outside links/paths fixed (now 0 links leave `skills/`; 184 links
  resolve inside it), plus ~60 bare library file names (`Card.jsx`, `sectionGroup.jsx`, …) reworded to
  module names. Copied 259 files (6.9 MB) into `examples/` (biggest: `plugins/wcdb/theme/` 4.4 MB without
  its `scripts/`; TransportNY `dms_design_system_v2/` 1.1 MB, a part of the 90 MB folder; Tessera
  `design_system_v2/` 612 KB). Facts inlined: the full theme-key table (every primitive's default keys,
  pattern-level `pages.*`/`datasets.*`/`auth.*` keys) in translating §3.2, the primitive catalogue in
  designing §2, sectionArray keys, in-page-nav keys (`navItemStyle`/`navItemActiveStyle` corrected), CLI
  entry, Fast Refresh rule, time-filter internals, data-model recap. Not resolvable (gone from every
  checkout): `card-shot.mjs`, `seed-tessera-pages.mjs`, `save-auth.mjs`, `build_cr_page.mjs`,
  `build_dashboard.mjs`, `build-now-airing-section.cjs`, the brand-keyed top-level `icons-*.mjs`; named
  without a path or described instead. Secrets: a dev login in transcribing-a-design-card-to-dms and in
  the copied `build_npmrds_home.mjs` replaced by `$DMS_EMAIL`/`$DMS_PASSWORD`; private emails in the
  copied WCDB and Tessera mockups replaced by `example.*` addresses.
- 2026-12-16: P4 done (lead). Link and secret checks above. Note for the owner: the dev account password
  removed here is already in the public repo's history (`skills/authenticating-the-dms-cli.md`, commit
  208b7176); changing that password is the fix. `examples/README.md`'s "Copied from" column keeps the
  original paths on purpose, as provenance. Task done; the follow-up (ship `skills/` in the package, serve
  it through the connector, the CLI/connector action table, `section_add` with full element data) is a new task.
