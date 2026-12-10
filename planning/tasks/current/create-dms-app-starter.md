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

- [x] **An example plugin** (2026-12-10): `template/src/plugins/notes/`, a Notes pattern type with one row
      kind (`note`), a format with a permission list and server rules, routes, one list component and a
      theme. Written and run in an app made by `npm create dms-app@next` from the registry, then copied
      here. Checked in a browser against the real server:
      - Notes is offered under Add pattern; adding it mounts `/notes`
      - posting two notes, deleting one, reload: the rows persist
      - signed out: the page and its note render (also in the server's HTML), with no form
      - a create with no session sent straight to `/graph` is refused ("Sign in to do this")
      - `npm run smoke:npm` passes with the plugin in the template (24 files)
      Not checked: the rule's "your own notes" half (`creator: true`) with a second, non-admin user, and the
      permission list in the pattern's Access editor.
- [x] **A pattern's rules can be updated from an npm app** (2026-12-10): `npx dms-server formats [--apply]`
      (`npm run formats` in the template). The launcher sets up the same database as a start, finds the
      format files of the plugins in `src/plugins` (by each plugin's `dms.contributes.patterns`), and runs
      `register-formats.js`, which now finds the emitter in the app's installed `@availabs/dms`
      (`scripts/emit-formats.mjs` is published; `esbuild` is a declared dependency; `--extra <type>=<file>`
      names a type outright). Still server-side only: no client writes the table.
      Checked in an app made from the packed tarballs, server running: with `create` opened to
      `{ blank: true }` and registered, a signed-out create of a note was stored; with the original rule
      restored and registered, the same request got "Sign in to do this" (each within 33 s, no restart).
      The release test now runs the dry run, `--apply`, and a second run that must have nothing to write.
      Limits: a plugin with several pattern types must name files `<type>.format.js`
      (others are reported and skipped); the run writes the whole set, so a format file that is deleted
      has its row removed.
- [x] **The page's content in the document twice on the first load after adding a pattern** (fixed
      2026-12-10, `render/spa/dmsSiteFactory.jsx`). The first routes were built from this browser's saved
      snapshot of the site in preference to the site data the server rendered the page with. The snapshot is
      not rewritten when a pattern is added, so the next server-rendered load hydrated against routes without
      the new pattern, failed, and left the server's copy beside the client's. The server's data now comes
      first when the page was server-rendered. Checked in an app from the registry with the patched file:
      two more patterns added, first load of each showed one form and no hydration error (before: two forms,
      "Hydration failed"). This also affects dms-template's server-rendered sites; not checked there.
- [ ] The editor's icons (`/images/icons/*.svg`, finding 15 of `npm-packages-install-and-run.md`): the template
      has no `public/` folder, so those requests 404.
- [ ] Windows: `npm start` sets `NODE_ENV` in POSIX syntax.
- [ ] A fresh agent given only the new folder and one task (the plan's clean-room rule); so far the runs were
      scripted.
- [ ] `--static` variant, when the `static_app` pattern exists.

## Fresh-agent run (2026-12-10)

An agent given only an app from `npm create dms-app@next` (`@availabs/dms` 0.2.0-next.2) and its `AGENTS.md`
built a `reading_list` pattern (books by status), in about 15 minutes. It reported: site and admin created;
adds, a status edit, a delete and a reload as admin; signed-out read; signed-out create, edit and delete
refused by the server; a rule changed afterwards with `npm run formats -- --apply` taking effect in about 15 s;
`npm run build` passing. Not exercised: any rule clause as a non-admin user, because it could not create one.
These are the agent's observations; none is re-checked here.

What it had to find by reading library source (so, what the packaged docs must cover):

- [ ] The rule grammar (`[verbs]`, `{ perms, creator }`, `{ blank }`, `{ anyOf }`, `escape`, `noChange`, `owner`;
      no `read` op means open to everyone) — read from `dms-server/src/routes/auth/judge.js`
- [ ] The built-in grantees `public` and `authenticated`; "any signed-in user" is a grant, not a rule
- [ ] Editing a row with `apiUpdate`, and the props a route component receives
- [ ] How a component asks "may this user do this?" (the client judge is not exported from `@availabs/dms`)
- [ ] Unreadable rows arrive as `{ id: 'no-access' }` placeholders with the true total
- [ ] Where grants are made (`/list/manage_pattern/<id>/permissions`)
- [ ] The setup form is at `/list`; `/` on a new database shows a bare "404" (README and AGENTS.md say otherwise)

Blocked, large: **no way to make a second user with a known password on a machine with no mail.** "Add new"
takes only an email; "Reset password" says an email was sent and the log prints `generated pwd` with no value.

Reported as possible bugs (unverified): refused writes answer HTTP 500, with different messages for
create/edit and delete; hydration mismatch on `/`, `/list`, `/list/create` before the site exists; the new row
in the pattern list reads "undefined / ? / —" until reload; `/list/access` is an empty page; a banner on
`/auth/manage/users` says anyone signed in can manage users; `public: ["view-page"]` is seeded on a non-page
pattern; the "Blank" start option may still create a Pages pattern.

## Files

`packages/create-dms-app/**` (new).

## Progress log

- 2026-12-09 — built and run from its packed tarball; not committed or published.
- 2026-12-10 — published under `next` by the owner; `npm create dms-app@next` verified from the registry. Example Notes plugin added (not yet published: needs a new version).
