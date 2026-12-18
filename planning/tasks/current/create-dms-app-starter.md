# `create-dms-app`: the starter template

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** doing · **Created by:** amuro@albany.edu · **Edited by:** amuro@albany.edu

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
- [x] The editor's icons (`/images/icons/*.svg`, finding 15 of `npm-packages-install-and-run.md`): fixed in
      `starter-first-hour-fixes.md` § E (the icons ship in `@availabs/dms` and the Vite preset serves them).
      Left there: the default logo mark and a `scissors.svg` that exists nowhere.
- [x] Windows: `npm start` sets `NODE_ENV` in POSIX syntax. **Fixed 2026-12-16:** `"start": "dms-server --production"`;
      the launcher's new `--production` flag sets `NODE_ENV=production` itself, the same on every system.
      `test.js` checks the start script sets nothing; the release test's production start passed. Not run on
      Windows.
- [x] A fresh agent given only the new folder and one task (the plan's clean-room rule). **Passed 2026-12-16**:
      see "Third fresh-agent run" below.
- [ ] `--static` variant, when the `static_app` pattern exists. **Not done (2026-12-16), not small:** the
      `static_app` pattern exists now (Add pattern offers "Static app"), but a `--static` starter is a second
      template: which files it drops (React, Vite, the build), what `npm run dev` becomes without an
      `index.html` app, and how the first static app is made (the setup form, then `npx dms publish`). That
      is a design for the owner, not a flag. See Questions for the owner.

## Fresh-agent run (2026-12-10)

An agent given only an app from `npm create dms-app@next` (`@availabs/dms` 0.2.0-next.2) and its `AGENTS.md`
built a `reading_list` pattern (books by status), in about 15 minutes. It reported: site and admin created;
adds, a status edit, a delete and a reload as admin; signed-out read; signed-out create, edit and delete
refused by the server; a rule changed afterwards with `npm run formats -- --apply` taking effect in about 15 s;
`npm run build` passing. Not exercised: any rule clause as a non-admin user, because it could not create one.
These are the agent's observations; none is re-checked here.

What it had to find by reading library source (so, what the packaged docs must cover):

All seven were written into the template's `AGENTS.md` (Permissions) and `skills/writing-permission-rules.md`,
or fixed, by `starter-first-hour-fixes.md` (§ D and § B, 2026-12-11); the second fresh-agent run of 2026-12-11
needed `node_modules` for none of them.

- [x] The rule grammar (`[verbs]`, `{ perms, creator }`, `{ blank }`, `{ anyOf }`, `escape`, `noChange`, `owner`;
      no `read` op means open to everyone) — read from `dms-server/src/routes/auth/judge.js`
- [x] The built-in grantees `public` and `authenticated`; "any signed-in user" is a grant, not a rule
- [x] Editing a row with `apiUpdate`, and the props a route component receives
- [x] How a component asks "may this user do this?" (the client judge is not exported from `@availabs/dms`)
- [x] Unreadable rows arrive as `{ id: 'no-access' }` placeholders with the true total
- [x] Where grants are made (`/list/manage_pattern/<id>/permissions`)
- [x] The setup form is at `/list`; `/` on a new database shows a bare "404" (fixed: every address redirects to
      the setup form while there is no site)

Blocked, large (**resolved** by [auth-create-user-and-set-password-verbs.md](../completed/auth-create-user-and-set-password-verbs.md): `npx dms-server user add`): **no way to make a second user with a known password on a machine with no mail.** "Add new"
takes only an email; "Reset password" says an email was sent and the log prints `generated pwd` with no value.

Reported as possible bugs (unverified): refused writes answer HTTP 500, with different messages for
create/edit and delete; hydration mismatch on `/`, `/list`, `/list/create` before the site exists; the new row
in the pattern list reads "undefined / ? / —" until reload; `/list/access` is an empty page; a banner on
`/auth/manage/users` says anyone signed in can manage users; `public: ["view-page"]` is seeded on a non-page
pattern; the "Blank" start option may still create a Pages pattern.

## Third fresh-agent run (2026-12-16): Recipes, one task, judged by hand

**Setup.** The working tree was packed with `scripts/npm-release.mjs --keep` (TMPDIR on the home volume; the
smoke test passed in development and production). The tarballs carry today's changes: `falcorRefusals`
(`@availabs/dms`), `site_set_name` (cli, mcp, skills), `valueMatches` (dms, dms-server), `--production`
(dms-server, create-dms-app). App `kitchen` made from the packed `create-dms-app` with
`DMS_PACKAGE_SOURCE` in `~/.cache/dms-fresh-run/`; the only harness change to the folder was `PORT=5340` in
`.env`. Run: `claude -p --model sonnet --setting-sources project --strict-mcp-config --mcp-config .mcp.json
--permission-mode bypassPermissions`, working directory the app folder only, MCP = the app's own `dms` server,
`Read`/`Edit` denied on `~/code/**` and `~/.claude/**`. Brief, in full: a "Recipes" feature (title,
ingredients, steps); any signed-in user adds; only the author or an admin edits or deletes; signed-out
visitors read all; set up the site and first admin, make a second ordinary user and check the rules as each
user and signed out; ports 5340-5349 only; passwords into `.dms/test-users.json`, `chmod 600`; stop any
server it started.

**Numbers.** 48 tool calls (49 turns), 6 failed calls (its own script bugs), 435 s, $0.67, `claude-sonnet-5-5`.
No connector tool used, no skill opened: `AGENTS.md` (loaded through `CLAUDE.md`) was enough for the rules.
Nothing read outside the folder except its own scripts in `/tmp`.

**What it built.** `src/plugins/recipes/` copied from Notes and registered in `src/plugins/index.js`: one
row kind `recipe`, rule `owner: ['ancestor:pattern', 'self']`, `escape` site `*`, no `read` op,
`create: ['create-recipe']`, edit and delete `{ perms: ['create-recipe'], creator: true }`; `create-recipe`
granted to `authenticated` on the pattern's Access tab; `npm run formats -- --apply`; `npm run build` passed.
Site "Kitchen" (Simple Site) made through the setup form, second user with `npx dms-server user add
--password-stdin`, both passwords in a 0600 file.

**Judged here** (a fresh server on 5340, direct `/graph` calls with each user's token, then headless Chrome):

| Who | Call | Status |
|---|---|---|
| signed out | create / edit / delete | 401 "Sign in to do this" ×3 |
| signed out | list length, page HTML | 4 rows, both recipes in the server-rendered HTML |
| cook (ordinary) | create; edit, delete own | 200 |
| cook | edit, delete the admin's | 403 "Not authorized: missing create-recipe as the row's creator" ×2 |
| admin | create; edit cook's; delete own | 200 |
| cook | `created_by: 1` in a row's data | 200, but the `created_by` column stays 2 and cook keeps the row: not a takeover |

Browser: signed out sees both recipes and no buttons; cook sees the form and Edit / Delete on their own
recipe only; admin sees Edit / Delete on both. No console errors. Shots: scratchpad
`fresh_run/shots/recipes_{signed_out,cook,admin}.png` (session scratchpad, not kept).

**Where it spent its time** (by cost):

1. **Admin steps with no command: 33 of 48 calls, about 5 of 7 minutes.** Making the site, adding the
   pattern and granting `create-recipe` to `authenticated` exist only in the browser admin. It installed
   `puppeteer-core` into `/tmp`, and the grant took 18 calls of coordinate clicks and screenshots on the
   Access tab. A `dms` / connector way to create the site, add a pattern and make a grant (the server
   already judges them) would remove most of this run.
2. **Making the site: read library source.** `AGENTS.md` says only "the first page is a form", so it grepped
   `node_modules/@availabs/dms/src/patterns/admin/pages/createSite.jsx` to learn the fields (3 calls). The
   one `node_modules` source read of the run; nothing from section D of `starter-first-hour-fixes.md` was
   needed.
3. **Guessed the Access address.** It tried `/list/manage_pattern/6/access` (shows the overview), then
   clicked through to `/permissions`. `AGENTS.md` says "`/list`, open the pattern, Access" with no address.
4. **Stopping the server: `pkill -f "dms-server"`.** That matches every process on the machine whose command
   line names dms-server, not only its own. A server on port 3001 that was listening before the run was gone
   after it; not proven to be this kill, but likely. `AGENTS.md` could say to start with `npm run dev &` and
   stop by that pid (killing the npm pid now stops the launcher).
5. **The example's theme is unreadable on the default dark theme.** Ingredients and steps are
   `text-gray-700` on near-black, copied from Notes (`recipeBody: 'text-sm text-gray-700 …'`). The example
   should use the theme's tokens.
6. It met the known self-lockout `*` (admin added with `*` on the first group grant) and reported it as the
   admin UI's behaviour; owner question in `starter-first-hour-fixes.md`.

## Files

`packages/create-dms-app/**` (new).

## Progress log

- 2026-12-09 — built and run from its packed tarball; not committed or published.
- 2026-12-10 — published under `next` by the owner; `npm create dms-app@next` verified from the registry. Example Notes plugin added (not yet published: needs a new version).
- 2026-12-16 — Windows start fixed (`--production`), icons and the D-list closed by `starter-first-hour-fixes.md`.
  Also in the template: `vite` `~7.3.8` (audit), an empty icon link so the browser stops asking for
  `/favicon.ico`. Open: the fresh agent given only the folder (run by the lead after this pass) and `--static`.
- 2026-12-16 — third fresh-agent run (Recipes, one brief, sonnet, folder only): passed; rules hold for admin,
  a second user and signed out. Findings above (admin steps only in the browser, the `pkill`). Left open:
  `--static` (owner question).

## Questions for the owner

- **`--static`:** what should a static-only starter contain, and is it a flag on `create-dms-app` or a second
  template? (Open item above.)
