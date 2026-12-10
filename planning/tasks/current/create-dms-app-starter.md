# `create-dms-app`: the starter template

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** doing · **Created by:** amuro@albany.edu · **Edited by:** —

**Topic:** project maintenance / packaging · **Started:** 2026-12-09

## Objective

Stage 3 of `dms-template/planning/shared/agent-built-apps-master-plan.md`: `npm create dms-app my-app`, then
`npm run dev`, gives a working DMS app on SQLite with nothing else set up. The template's source lives in this
repo (owner, 2026-12-09), as `packages/create-dms-app/`, so it is versioned and tested with the library.

## Scope

**In:** the create script, the template's files, its README and agent instructions, a test, a clean-room run.

**Out:** the docs that ship inside the packages and `dms docs` (Stage 2); publishing.

## Current state (2026-12-09, built, not committed)

```
packages/create-dms-app/
  index.js          copies template/, names the package, writes .env (VITE_DMS_APP, VITE_DMS_TYPE), npm install
  test.js           the files it writes
  template/
    package.json    dev: dms-server · build: client + server bundles · start: production
    vite.config.js  react(), tailwindcss(), dms() from @availabs/dms/vite
    index.html · gitignore (written as .gitignore)
    src/App.jsx · main.jsx · entry-ssr.jsx · index.css · themes.js · plugins/index.js
    README.md · AGENTS.md · CLAUDE.md (points at AGENTS.md)
```

- The template depends on `@availabs/dms` and `@availabs/dms-server` at the `next` tag.
  `DMS_PACKAGE_SOURCE=<folder of npm-pack tarballs>` makes a new app use those files instead, for testing
  before anything is published.
- `AGENTS.md` says only what is true today: how to run and check, where things are, the rules, where the
  library's source is. It does not point at guides that don't ship yet.

## Clean-room run, from the packed tarball (2026-12-09)

- [x] `create-dms-app "Field Notes"`: 17 files, install 85 s
- [x] `npm run dev`: New site form, site and admin created, pages render signed in
- [x] Hot reload: a CSS edit reached the open page without a reload
- [x] `npm run build`, `npm start`: sign-in page, sign in, home page
- [x] `node test.js`

## Open

- [ ] **An example plugin** (one pattern type with one row kind, a format, an auth rule and a themed view).
      Not written: it has to be built and run against the real registration API, not sketched. It is also the
      first thing the sf2e port needs, so it is the next piece of work.
- [ ] The editor's icons (`/images/icons/*.svg`, finding 15 of `npm-packages-install-and-run.md`): the template
      has no `public/` folder, so those requests 404.
- [ ] Windows: `npm start` sets `NODE_ENV` in POSIX syntax.
- [ ] A fresh agent given only the new folder and one task (the plan's clean-room rule); so far the runs were
      scripted.
- [ ] `--static` variant, when the `static_app` pattern exists.

## Files

`packages/create-dms-app/**` (new).

## Progress log

- 2026-12-09 — built and run from its packed tarball; not committed or published.
