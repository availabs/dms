# The three packages install and run from npm (`@availabs/dms`, `dms-server`, `dms-cli`)

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** doing · **Created by:** amuro@albany.edu · **Edited by:** amuro@albany.edu

**Topic:** project maintenance / packaging · **Started:** 2026-12-09

## Objective

Stage 1 of `dms-template/planning/shared/agent-built-apps-master-plan.md`: someone with an empty folder and Node
installs the client, the server and the CLI from npm, starts the server on SQLite, opens the admin, signs in and
creates a page, reading no file outside that folder. Nothing is published by this task until the owner says so;
the work is checked with `npm pack` tarballs.

## Scope

**In:** what each package ships (`files`), how it is entered (`main`, `exports`, `bin`), its declared
dependencies, a zero-config server start, the licence (MIT), READMEs, a repeatable pack-and-install smoke test,
the publish command.

**Out:** docs for agents inside the packages (Stage 2), the starter template (Stage 3, source to live in this
repo as `packages/create-dms-app/`, owner 2026-12-09), `dms login` (in `dms-plugin-cli-install-activate.md`).

## Findings from the first clean-room run (2026-12-09)

Run in an empty scratch folder with tarballs from `npm pack`, Node 24.18, npm 11.16.

**It works.** With the fixes below, a three-line Vite config and a twenty-line `main.jsx`, the app built, the
library's own "New site" form came up at `/list`, creating a site and first admin through it worked, and the
home page and admin rendered signed in. Server on a new SQLite file.

**`npm publish` on dms-server was unsafe.** The package had no `files` list and its folder has no ignore file
of its own (the repo's `.gitignore` is one level up, where npm doesn't look). A pack swept in `var/` (14 GB),
`logs/` (2.5 GB), `.env.bak`, the SQLite files in `src/db/data/`, and would have included `tests/` and
`scratchpad/`. Stopped by hand at 287 MB. Fixed with an allowlist (below).

| # | Finding | State |
|---|---|---|
| 1 | dms-server: no `files` allowlist; a publish would have uploaded runtime data and `.env.bak` | **fixed**: `files`; now 415 files, 0.9 MB packed |
| 2 | dms: `main` was `dist/index.js`, a Babel build nobody runs (Babel isn't installed in the package; the source uses `import.meta.env`, CSS and `.tsx` imports, which that build can't handle) | **fixed**: ships source; `main` and `exports` → `src/index.js`, `./map`, `./src/*` |
| 3 | dms: no `files`; the tarball carried `cli/`, `tests/`, `CLAUDE.md` (1,661 files) | **fixed**: 743 files, 1.6 MB packed |
| 4 | dms: imports with no declared dependency: `d3-scale`, `d3-format`, `d3-shape`, `d3-interpolate`, `falcor`, `@lexical/html`, `@lexical/markdown`, `jszip` | **fixed**: declared, at dms-template's versions |
| 5 | dms: 13 `lodash/<fn>` imports in `ui/components/graph_new/` that only resolved through dms-template's `lodash` → `lodash-es` alias | **fixed**: `lodash-es/<fn>` |
| 6 | dms: `vite` and `express` are imported by the SSR setup only | **fixed**: optional peer dependencies |
| 7 | cli: no licence, no `files` | **fixed** |
| 8 | Licence fields said GPL-3.0-only (since 2026-09-25) | **fixed**: MIT (owner); `LICENSE.md` in each package |
| 9 | dms-server: no `bin`; started as `node node_modules/@availabs/dms-server/src/index.js` | **fixed** (Phase 2): `dms-server` launcher |
| 10 | dms-server: no zero-config start. Needed a config file plus `DMS_DB_CONFIG_DIRS`, `DMS_DB_ENV`, `DMS_AUTH_DB_ENV`; the fallback names `dms-sqlite` / `auth-sqlite` have no shipped config | **fixed** (Phase 2): SQLite in `.dms/` |
| 11 | dms-server: the shipped test configs are auto-loaded: it initialised `dama-sqlite-test` and wrote a SQLite file inside `node_modules/@availabs/dms-server/src/db/data/` | **fixed** (Phase 2): test configs not shipped; the release test checks nothing is written in `node_modules` |
| 12 | dms-server: `JWT_SECRET` falls back to a fixed development string | **fixed** (Phase 2): the launcher generates `.dms/secret` |
| 13 | dms-server install: 491 MB, 80 s. `gdal-async` (optional) is 274 MB; `playwright-core` and `puppeteer-core` are regular dependencies | open: decide what a default install needs |
| 14 | npm 11 does not run install scripts by default (`allow-scripts` warning for `better-sqlite3`, `sharp`, `gdal-async`). `better-sqlite3` still had its binary here; check on a machine with no prebuilt | open |
| 15 | dms: the Lexical editor references icons at `/images/icons/*.svg`, and two theme files reference `/themes/…svg`; the host app is expected to serve them (dms-template's `public/`) | **mostly fixed** (`starter-first-hour-fixes.md` § E): the icons ship in the package. Left: the default logo mark `/themes/tessera/tessera-mark-v6.svg` (owner's call) and `scissors.svg` (exists nowhere) |
| 16 | No README in any of the three packages | **fixed** (Phase 4) |
| 17 | The app needs `@source "../node_modules/@availabs/dms/src";` in its CSS for Tailwind to see the library's classes; one 404 on first load (not yet identified, probably the favicon) | **fixed**: the preset and the template's CSS; the favicon 404 is gone (the template's `index.html` names an empty icon, 2026-12-16) |
| 18 | Client bundle: a 2.27 MB main chunk without dms-template's `manualChunks` | open: move the chunking into the preset |
| 19 | Not tried: SSR, the islands entry (`@dms-host/*` aliases), `falcor` / `avl-falcor` / `yjs` aliases dms-template sets for SSR, the CLI against the scratch server, Postgres | open |

**Design note: ship source, not a build.** The library is written for Vite (`import.meta.env`, CSS imports,
TSX, code splitting by `import()`), and every site already consumes its source. Shipping the source keeps one
tested path; a separate compiled artifact is what had gone stale since March. `"type": "module"` was not added:
`src/patterns/declarations.test.js` uses `require`, and Vite doesn't need it. Revisit before `latest`.

## Phases

### Phase 1: Safe, installable tarballs — DONE (2026-12-09, not committed)
- [x] `files` allowlists on all three; verified with `npm pack --dry-run --json` (no config with credentials,
      no `.env`, no data files)
- [x] dms entry points at source; undeclared dependencies declared; `lodash/` imports fixed
- [x] MIT in every manifest, licence text in each package
- [x] Clean room: install → build → New site form → site + admin created → home and admin render

### Phase 2: Zero-config server — BUILT 2026-12-09 (not committed); open items below

Owner's answers, 2026-12-09: `.dms/` and `.env`; `enforce` by default; localhost by default; the `DMS_VAR_DIR`
helper; `gdal-async`, PDF export and the perf runner opt-in; server render by default.

**Design note: where `.dms/var` is the default.** The owner asked for `.dms/var` as `DMS_VAR_DIR`'s default.
It is the launcher's default. A server started directly (`node src/index.js`) with the variable unset still
uses `<package>/var`: the production containers mount their volume there (`deploy.sh` `CONTAINER_VAR_PATH`,
the Dockerfile's `VOLUME /app/var`), so changing that default would make them write outside the volume. To be
confirmed with the owner.

Built:
- [x] `bin/dms-server.js` (the `dms-server` command): `.env`, SQLite in `.dms/`, generated secret, `DMS_VAR_DIR`,
      `HOST`, `DMS_AUTH_MODE`, server render in an app folder, `DMS_APP_ROOT`, site name; flags `--port --host
      --dir --no-ssr --help`. Starts `src/index.js` as a child with the header-size flag.
- [x] `src/utils/var-dir.js` and the eleven folder defaults through it; unset paths identical (tested).
- [x] `HOST` passed to `listen` when set; `DMS_APP_ROOT` for the SSR root; with it, the render setup loads from
      the app's installed `@availabs/dms`. Without it both behave as before.
- [x] PDF renderer loaded on the first export (`src/pdf/index.js`), so the server starts without it.
- [x] `gdal-async`, `puppeteer-core`, `pdf-lib`, `playwright-core` are optional peer dependencies. The three
      image builds name them explicitly (dms-template `Dockerfile`, `Dockerfile.ssr`, `dms-server/Dockerfile`).
      **Not built or run: verify on the next image build that GIS upload and PDF export still work.**
- [x] Test configs out of the tarball (`src/db/configs/.npmignore`; a `files` negation did not do it).
- [x] `@availabs/dms/vite`: the preset (aliases for `avl-falcor`, `falcor`, `yjs`, `lodash`; SSR `noExternal`).
- [x] `tests/test-launcher.js` (7 cases, in `npm test`); `documentation/dms-server-env.md` rows for `HOST`,
      `DMS_VAR_DIR`, `DMS_APP_ROOT`.

Clean room, second run (tarballs, empty folder, one `package.json` with both packages; 346 MB, 85 s):
- [x] `npx dms-server`: created `.dms/`, rendered the New site form on an empty database, site and admin
      created through it, home and admin render signed in. One process, one port.
- [x] `npm run build` (client, then server bundle) and `NODE_ENV=production npx dms-server`: pages and hashed
      assets served.
- [x] Hot reload. Finding 22 fixed: Vite's reload socket wanted port 24678, which another dev server on the
      machine held; `mountSSR` now takes a free port when it is taken (`freePort` in `setup.mjs`). Checked in
      the app made from the starter: a CSS edit reached the open page with no reload.
- [x] Finding 24 (a 404 at `/auth/login` in production) was the test's own mistake: that build ran without
      `VITE_DMS_APP`. The starter writes it to `.env`; sign-in after a production build works.
- [x] **Finding 23, traced 2026-12-16, fixed the same day in the `ui` Table (`starter-first-hour-fixes.md`, second-run list):** signed in, `/list` logs "A tree hydrated
      but some attributes of the server rendered HTML didn't match". The diff React prints is in the admin's pattern
      list (`patterns/admin/components/patternList.jsx` → the UI `Table`): the server renders the table theme's
      classes (`flex flex-col overflow-x-auto …`, `bg-[var(--t-well)]`, `sticky top-0 grid`) and the first client
      render has none (`className="undefined undefined"`, `bg-white`). So the client's table theme is not the
      server's at hydration. Belongs to the admin pattern / `ui` Table; filed for their owner in
      `starter-first-hour-fixes.md` (second-run list). dms-template's own `/list` showed no hydration message on
      the same day (local SSR check below), so it is the starter's theme set.
- [x] **Finding 25:** fixed by `starter-first-hour-fixes.md` § E: new sites start public (the page type's
      `defaultGrants`). Checked again 2026-12-16 in an app from the packed packages: a new Simple Site's `/` reads
      signed out.
- [x] **Finding 26, 2026-12-16:** `npm audit` in a new app (packed packages of the day) reported 18 (6 moderate,
      11 high, 1 critical). Changed:
      - **vite** (critical): the template pinned `~7.2.7` (dms-template's version); now `~7.3.8`, the fixed 7.3
        patch, still Rollup. The app built with it.
      - **nodemailer** 6 → `^10.6.7` and **sharp** 0.33 → `^0.35.6` (dms-server, optional dependencies; high).
        Each was run in a scratch folder against the exact calls the server makes: `sendEmail` through the
        server's own `auth/utils/email.js` to a local fake SMTP server (sent, subject seen); sharp's `metadata`,
        SVG at a density, `resize` contain/inside, `extend`, `flatten`, `png`, `avif().toFile` (all as before).
        Both need Node 20+; the images use 22.
      - **extract-zip** (high, no fix exists): removed from dms-server. The GIS upload's `extractZip`
        (`dama/upload/routes.js`) now reads with `yauzl` (what extract-zip wrapped, now a direct dependency),
        never makes a symbolic link, and refuses an entry that lands outside the folder. Test:
        `tests/test-extract-zip.js` (2, in `npm test`).
      - **Not done: dms-server's `package-lock.json`** still names the old versions; this task may not run
        `npm install` there. `npm install --package-lock-only` in `packages/dms-server` refreshes it; the Docker
        builds run `npm install`, which follows `package.json`.

      Left, and why:
      - `exceljs` 4.4.0 (dms) → `archiver`, `archiver-utils`, `zip-stream`, `glob`, `rimraf`, `unzipper`, `uuid`:
        exceljs is the latest and unmaintained; no fix. Replacing the Excel export is its own task.
      - `@lexical/headless` 0.39 (dms) → `happy-dom`: fixed only in Lexical 0.54, which means moving all 17
        Lexical packages and the editor with them. Not safe as a side change.
      - `read-excel-file` 6.0.3 (dms-server) → `unzipper` 0.12.5: fixed in read-excel-file 9 (ESM, new parser);
        the server's Excel reader has a workaround for 6.0.3's behaviour, so the move needs its own testing.
      - `@availabs/dms`, `dms-server`, `dms-cli`, `dms-mcp` are listed only as depending on the above.
      - dms-template's own `data-types/osm` and `npmrds_raw` still require `extract-zip` (named in the
        Dockerfile); not library code.
- [x] Run 2026-12-16: the full dms-server `npm test` (1201 checks, 0 failed, before the dependency changes; the
      changed parts re-run after); a dms-template client build and SSR build (into a scratch folder, not `dist/`);
      SSR in dms-template on a new local SQLite database (redirect to the setup form, site created, `/` and
      `/list` server-rendered with no hydration message, `/no/such/page` 404, no request to a remote host).

The design as proposed:

Findings 9–14, plus two found while designing:

- **20.** Eleven runtime folders default to `<package>/var` or `<package>/logs` (uploads, plugins, CSS, PDF
  exports, delete and tenant backups, the host id, perf, request logs). Installed from npm that is inside
  `node_modules`, so a reinstall deletes them. Six have their own variable (`DMS_PLUGINS_DIR`, `DMS_CSS_DIR`,
  `DMS_PERF_DIR`, `DAMA_ETL_DIR`, `DMS_DELETE_BACKUP_DIR`, `DMS_TENANT_BACKUP_DIR`); five don't.
- **21.** `src/index.js:497` mounts SSR by importing `../../dms/src/render/ssr2/express/setup.mjs`, a path into
  the sibling package that only exists in the repo.

**The rule: zero-config lives in one new file, and `src/index.js` does not change what it does.** A launcher,
`bin/dms-server.js`, fills in what is missing and then loads `src/index.js`. Every existing deployment starts
`node src/index.js` (the Dockerfile's `CMD`, `npm start`, `deploy.sh`), never the launcher, so nothing changes
for them. The 35 `process.env.DMS_DB_ENV || 'dms-sqlite'` fallbacks stay as they are.

What `npx dms-server` does, in the folder it is run from:

1. Loads `./.env` if there is one. A variable already set in the shell wins.
2. **Database.** Only if neither `DMS_DB_ENV` nor `DMS_AUTH_DB_ENV` is set: creates, if missing,
   `.dms/db-configs/local.config.json` (`sqlite`, roles `dms` + `auth`, `../data/dms.sqlite`, per-app) and sets
   `DMS_DB_CONFIG_DIRS`, `DMS_DB_ENV=local`, `DMS_AUTH_DB_ENV=local`. If either is set it touches none of this.
3. **Secret.** If `JWT_SECRET` is not set: reads `.dms/secret`, or generates 32 random bytes into it (mode
   0600). Never printed.
4. **Runtime files.** Sets `DMS_VAR_DIR=.dms/var` if not set. This needs the one change inside `src/`: a helper
   `varDir(name)` that the eleven places call, returning `DMS_VAR_DIR/<name>` when set and today's path when
   not. The six existing variables still win.
5. **Listening.** Sets `HOST=127.0.0.1` if not set, and `src/index.js` passes `HOST` to `listen` when it is
   set (unset: all interfaces, as today). A new server with no site lets the first visitor create the site and
   become its admin, so it should not be reachable from the network by default.
6. **Auth mode.** Sets `DMS_AUTH_MODE=enforce` if not set. The server's own default is `log`, where a refused
   write is logged and allowed; a new app should have its rules enforced from the first day.
7. Prints the folder, the database file, the URL, and "open the app and create your site" when the database
   has no site. Flags: `--port`, `--dir`, `--host`, `--help`.

```
my-app/
  .env                    optional; the app's own settings
  .dms/                   created on first run; the template's .gitignore lists it
    db-configs/local.config.json
    data/dms.sqlite
    var/                  uploads, plugins, css, backups, host id
    secret
```

**Server render is the default (owner, 2026-12-09: "ideally the default start runs in server render mode").**
With `DMS_SSR` set the server is already the whole app in one process: in development it embeds Vite (hot
reload) and renders each page; in production it serves the built bundles (`render/ssr2/express/setup.mjs`). So
`npx dms-server` is the app's one command and one port, with no separate `vite` process, no API host setting
and no cross-origin requests. Added to the launcher:

8. **Server render.** If the folder is an app (it has `index.html` and `src/entry-ssr.jsx`), sets `DMS_SSR=1`
   unless `DMS_SSR` is set (`--no-ssr` for the API alone). A folder that isn't an app gets the API only.
9. **The app's folder.** Sets `DMS_APP_ROOT` to the working folder. `src/index.js` computes the root as five
   folders above itself (dms-template's root); it reads `DMS_APP_ROOT` first when set. `DMS_DIST_DIR` resolves
   against it as it does now.
10. **The site's name.** `DMS_APP` / `DMS_TYPE` from the environment or `.env` (the template writes them);
    if unset, the `package.json` name with underscores, and `site`.
11. **Production.** `NODE_ENV=production` serves `dist/client` and `dist/server/entry-ssr.js`; the template's
    `npm run build` makes both (dms-template's `build:ssr`).

What this needs beyond the launcher:

- Finding 21: load the SSR setup, and Vite, from the app's own `node_modules` (resolved from `DMS_APP_ROOT`), so
  the server and the page use one copy of the library; fall back to the repo path when it is not installed.
- The Vite preset (`@availabs/dms/vite`) moves into this phase: SSR needs the aliases dms-template sets by hand
  (`avl-falcor` to its source, the `falcor` shim, one `yjs`) and its `ssr.noExternal` list.
- The template needs `src/entry-ssr.jsx` (21 lines in dms-template).

**Not yet known, so tried before building:** SSR has not run from the tarballs. A clean-room run first:
the scratch app plus `entry-ssr.jsx` and the aliases, started with `DMS_SSR=1`: does an empty database reach
the New site form, does creating the site work, does hot reload work, does a production build serve.

Also in this phase, outside the launcher:

- The tarball stops shipping `*-test*.config.json` (finding 11): a `files` exclusion, no code change. Tests in
  the repo are unaffected.
- Finding 21: import the SSR setup as `@availabs/dms/src/render/ssr2/express/setup.mjs`, falling back to the
  relative path in the repo. Only if SSR is in scope for the first release; otherwise filed.

Not in this phase: the install weight (finding 13), Postgres setup help.

**For the owner to decide:**

1. The folder name: `.dms/` (hidden, like `.git`) or a visible `dms-data/`.
2. `enforce` as the launcher's default auth mode (proposed: yes).
3. Localhost-only as the launcher's default (proposed: yes; `--host 0.0.0.0` to open it).
4. `DMS_VAR_DIR` with one helper touching eleven files in `src/` (proposed), or the launcher sets the six
   existing variables and the other five keep writing inside `node_modules`.

Tests: the launcher in an empty temp folder (creates the files, second run reuses them, a set `DMS_DB_ENV`
means no `.dms/`); `varDir` unset returns each of today's eleven paths exactly.

### Phase 4 (brought forward): Publishing — READY, waiting on the owner's `npm login` (2026-12-10)

- [x] Versions: `@availabs/dms` 0.2.0-next.0, `@availabs/dms-server` 0.1.0-next.0, `create-dms-app`
      0.1.0-next.0. Each has `publishConfig` (`tag: next`; the scoped two also `access: public`), so `latest`
      on `@availabs/dms` stays 0.1.12.
- [x] `scripts/npm-release.mjs` (`npm run smoke:npm`, `npm run publish:npm`): packs the three, refuses a
      tarball with settings, databases or runtime files, makes an app from the packed starter in a temp
      folder, builds it, starts it in development and production and checks `/list` is server-rendered and
      that nothing was written inside `node_modules`. With `--publish` it requires `npm whoami` and a clean
      tree, then publishes those same tarballs. Smoke run passed 2026-12-10 (84 s).
- [x] READMEs for `@availabs/dms` and `@availabs/dms-server` (finding 16). The dead Babel `build` and
      `publish-it` scripts are removed.
- [x] **`@availabs/dms-cli` runs from npm (finding 27), built 2026-12-10, not yet published.** It stays its
      own package (owner, 2026-12-10), at `packages/dms-cli` (moved out of `packages/dms/cli` the same day; every file naming the old path was updated). Its six imports of the library's source now go
      through the package name (`@availabs/dms/src/utils/type-utils.js`, `utils/descendants.js`,
      `api/datasetRows.js`), with `@availabs/dms` as a peer dependency. `dms plugin` loaded the server's
      manifest rules by a repo-relative path; it now loads `@availabs/dms-server` on first use (optional
      peer). Checked: CLI tests 42/42 in the repo; from a packed tarball beside `@availabs/dms@next`,
      `dms --help` runs and `dms plugin validate` asks for the server package when it is missing. Not
      checked: a data command against a server from the packed copy.
- [x] Published 2026-12-10: `@availabs/dms-cli` 0.1.0-next.0 and `create-dms-app` 0.1.0-next.1 (with the
      Notes example). From the registry: a new app has the example and builds; the published CLI, installed
      in it, ran `dms site tree` and `dms raw list "notes|note"` against a running app and returned the site's
      four patterns and the note.
- [x] `@availabs/dms` 0.2.0-next.1 depends on `@availabs/dms-cli`, so every app has `npx dms`
      (`create-dms-app` 0.1.0-next.2 tells agents so in `AGENTS.md`). Release test passed with it and
      `npx dms` runs in the app it made. Not yet published.
- [x] `npm run publish:npm` now includes the CLI and skips any version already on the registry.
- [x] Published by the owner 2026-12-10. The registry takes about 3 to 5 minutes to make a new version
      available (it answers the upload with 202 and shows a `0.0.0-stage` placeholder meanwhile); an
      `npm create` in that window fails with ETARGET and leaves a stale entry in the local npm cache
      (`--prefer-online` gets past it).
- [x] Run from the registry in an empty folder: `npm create dms-app@next my-app` (347 MB installed), build,
      then development and production starts each served a server-rendered `/list` and `/auth/login`.
      Site creation and sign-in in a browser were not repeated on the registry copy (same files as the
      tarballs that passed).
- [ ] Because these were first publishes, `latest` on `create-dms-app` and `@availabs/dms-server` also points
      at the pre-release. Harmless now; the first stable release moves it.

### Phase 3: What the app needs from the package — PARTLY DONE (the preset is built in Phase 2; the editor's icons, finding 15, and bundle chunking, finding 18, are open)
A Vite preset (`@availabs/dms/vite`: Tailwind source, chunking, the SSR aliases), the editor's icons. Findings
15, 17, 18, 19.

### Phase 4: Smoke test and release — NOT STARTED
`scripts/smoke-npm.mjs`: pack the three, install in a temp folder, start, create a site through the API,
build the client; run before every publish. READMEs. One publish command, `next` tag. Then the owner publishes.

## Files changed so far

| File | Change |
|---|---|
| `package.json`, `packages/dms/package.json`, `packages/dms-server/package.json`, `packages/dms-cli/package.json` | licence MIT; `files`; dms `main` / `exports`, dependencies, optional peers |
| `packages/dms/LICENSE.md`, `packages/dms-server/LICENSE.md`, `packages/dms-cli/LICENSE.md` | new, copies of the repo's |
| `packages/dms/src/ui/components/graph_new/**` (10 files) | `lodash/<fn>` → `lodash-es/<fn>` |

## Testing checklist

- [x] `npm pack --dry-run` on each package lists no secrets, data or logs
- [x] Clean-room install, build, site creation and sign-in (headless Chrome, scratch folder)
- [x] dms-template still builds after the `lodash-es/<fn>` change (2026-12-16: client and SSR bundles, into a
      scratch folder). Its graph sections were not opened in a browser: the local check had a new database with
      no graph on it.
- [x] The library's test suites: dms-server `npm test` all passed (above); dms-cli 46/46. The client package's
      vitest run is the other session's (it touches the page pattern); not run here.
- [x] SSR and the CLI from the tarballs (2026-12-16): the release test serves `/list` server-rendered in
      development and production, and `npx dms` (the packed CLI) read the site, wrote grants and rows as two
      different users in an app made from them.
- [x] A machine with no prebuilt `better-sqlite3` (2026-12-16): installed with an empty npm cache on Node 24,
      for which `better-sqlite3` 11.10 has no prebuilt binary: npm 11 warned about install scripts and still ran
      them, and node-gyp compiled it (needs Python, make and a C++ compiler). Without a compiler the install would
      fail; the dms-server README now says so.

## Progress log

- 2026-12-09 — created with the first clean-room run; Phase 1 done in the working tree, nothing committed or published.
- 2026-12-09 — Phase 2 built after the owner's design review; second clean-room run passed with server render. The starter (`create-dms-app-starter.md`) then passed a third run from its packed tarball.
- 2026-12-10 — `dms-server formats` added (0.1.0-next.1; details in `create-dms-app-starter.md`). `@availabs/dms` 0.2.0-next.1 now also ships `scripts/emit-formats.mjs` and declares `esbuild`. Release test passed with the new step. Not yet published: registry still shows `@availabs/dms` next = 0.2.0-next.0 and `create-dms-app` next = 0.1.0-next.1.
- 2026-12-10 — published and checked from the registry: `@availabs/dms` 0.2.0-next.1, `@availabs/dms-server` 0.1.0-next.1, `create-dms-app` 0.1.0-next.2. A fresh `npm create dms-app@next` app installs them, `npm run formats` lists 21 rows to write, `npx dms` runs. Next release: `@availabs/dms` 0.2.0-next.2 (hydration fix above). `packages/dms` `npm test` points at a `test.js` that does not exist.
- 2026-12-16 — findings 23 (traced), 25, 26 and the "Not run" checks done (see Phase 2 and the Testing checklist). Audit 18 → the exceljs / Lexical / read-excel-file chains left, with reasons. dms-server lockfile not refreshed.
