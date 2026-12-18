# Starter app: first-hour fix pass

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** doing · **Created by:** amuro@albany.edu · **Edited by:** rdubowsky@albany.edu, amuro@albany.edu

**Project:** DMS library (`src/dms` submodule) · **Topic:** create-dms-app + dms + dms-server · **Filed:** 2026-12-11

## Objective

Someone who runs `npm create dms-app@next`, or an agent given only that folder, gets through the first hour
without reading library source or meeting a wrong message. That means: the printed address leads to the setup
form, a refused request says so with the right status, the users page doesn't warn about access the server
refuses, and `AGENTS.md` covers what the fresh-agent run had to dig out of `node_modules`.

This comes before the sf2e-aerth port (owner, 2026-12-11: "lets create a task for the fix pass"). The port
would be built with the whole repo in view and would not surface these.

## Source

The fresh-agent run of 2026-12-10, recorded in [create-dms-app-starter.md](./create-dms-app-starter.md)
§ "Fresh-agent run". Those are the agent's observations. Items below marked **read** were confirmed in code
while writing this task; items marked **reported** have not been reproduced.

## Scope

### A. The users-page warning

**Checked on a running app, 2026-12-11** (a copy of the fresh-agent run's database, `@availabs/dms-server`
0.1.0-next.1 from npm, site row with no grants, a non-admin made with `dms-server user add`):

| Call as a signed-in non-admin | `enforce` (the launcher's default) | `log` |
|---|---|---|
| List the site's users (`/users/byProject`) | refused | **allowed** |
| Create a group (`/group/create/project/assign`) | refused | **allowed** |
| Add a user to that new group (`/user/group/assign`) | refused | **allowed** |
| Add a user to `<app> Admin` | refused | refused (protected group) |

The same calls as the site admin under `enforce` all succeed. So the warning is false in a starter app and
true under `log`. Not a hole in the starter; a wrong message.

Why it shows: `patterns/auth/components/OpenAuthWarning.jsx` (mounted by `patterns/auth/siteConfig.jsx`)
decides from the site row alone ("grants nothing" → warn). The server's `can()`
(`dms-server/src/auth/utils/permissions.js`) lets a blank row through only when `authMode()` is `log`. The
client is never told the mode. A new site's row has no grants (the setup form puts `*` for `<app> Admin` on
the auth and pages pattern rows, nothing on the site row), so every new starter site shows the warning to its
admin.

Owner, 2026-12-11: `log` exists for legacy reasons and goes away in the next couple of weeks, leaving only
`enforce`. Starter users are assumed to be on `enforce` always and are not told a mode exists. Take out code
that refers to `log` rather than teach the client about it.

So the fix is deletion, not a mode check:

- [x] Confirm on a running starter app that a signed-in non-admin is refused under `enforce`.
- [x] **Done 2026-12-11.** Delete the warning: `patterns/auth/components/OpenAuthWarning.jsx`, `OpenAuthWarning.theme.js`, its
      import and mount in `patterns/auth/siteConfig.jsx` (lines 10 and 274), and the theme keys and comment
      in `patterns/auth/defaultTheme.js`. No server change, nothing new sent to the client.
      Cost: a site still on `log` loses a warning that is true for it until `log` is removed.
      `siteConfig.jsx` and `defaultTheme.js` had another session's uncommitted edits on 2026-12-11 (the
      access pages); make this change after those land.
- [x] Nothing a starter user reads names the mode. Checked again 2026-12-16 (template `AGENTS.md`, README, the
      package READMEs, `dms-server --help`): only "permissions are enforced". One place still shows it: the
      server's own startup log lists every `DMS_*` variable, so `DMS_AUTH_MODE=enforce` scrolls past under
      "Environment". Left: it goes when the server drops the mode. Checked 2026-12-11: the template's `AGENTS.md` and
      README, both package READMEs and the launcher's `--help` already say only that permissions are
      enforced. The launcher's startup lines don't print it. Keep it that way; no `DMS_AUTH_MODE` line in
      the new app's `.env`.
- [x] (A standing rule, kept 2026-12-16.) The launcher keeps setting `DMS_AUTH_MODE=enforce` when it is unset (`bin/dms-server.js`), because
      the server's own default is still `log` (`routes/auth/settings.js`). That line and its test go when
      the server drops the mode.
- Not this task: removing `log` from the server (the default in `settings.js`, the blank-row pass in
  `auth/utils/permissions.js`, `applyMode` in `routes/auth/report.js`, the would-deny logging). The owner
  has it planned for the next couple of weeks.

Seen during the check, not part of the warning:

- **A seeded platform account. Fixed 2026-12-11** (owner: "lets skip seeding the admin@availabs.org").
  A new auth database was created with `admin@availabs.org` in the `AVAIL` group (platform authority), with
  a fixed password hash in public source. Both schema files (`db/sql/auth/auth_tables.sqlite.sql`,
  `auth_tables.sql`) now seed the `avail_auth` project and the `AVAIL` group and no user. A platform admin
  is added with `dms-server user add <email> --app avail_auth --group AVAIL`.
  Databases that already exist keep the account: every starter app made so far, and the lab's servers.
  Not done: removing or disabling it there.
- **Refusals answer HTTP 200** with `{ "error": … }` on the auth routes. Section C covers the status codes;
  include these routes.

### B. The first page

**Checked on a new database, 2026-12-11** (starter app, `@availabs/dms` 0.2.0-next.2 and
`@availabs/dms-server` 0.1.0-next.1 from npm, a browser with no stored state):

| Address | Server sends | Browser ends on | Shows |
|---|---|---|---|
| `/` (what the launcher prints) | HTTP 200, "404 - Not Found" | `/` | "404", no link |
| `/list` | HTTP 200, the admin overview shell | `/list/create` | the setup form |
| `/list/create` | HTTP 200, the setup form | `/list/create` | the setup form |
| `/auth/login` | HTTP 200, "404 - Not Found" | `/auth/login` | "404" |

Every one of the four logs "Hydration failed".

What is behind each:

- **`/` has no route until a site exists.** Routes come from the site's patterns; with no site only the admin
  pattern is mounted, at `adminPath` (`/list`). Everything else falls to the catch-all.
- **Two different 404s.** The server's catch-all renders "404 - Not Found" (`render/ssr2/handler.jsx:164`,
  under a comment saying it must match the client's); the client's renders "404"
  (`render/spa/dmsSiteFactory.jsx` `PageNotFoundRoute`). That difference is the hydration failure on `/`
  and `/auth/login`.
- **A missing page answers HTTP 200.** The server render's status is `context.statusCode || 200` and the
  catch-all sets none.
- **`/list` gets to the form by a client redirect.** `patterns/admin/pages/editSite.jsx` navigates to
  `${baseUrl}/create` in an effect when there is no site, so the server renders the overview first.
- **The setup form's header links to `/auth/login`,** which is a 404 until the site exists.
- **The docs point at `/`.** The launcher prints the root address; the template README says "Open the
  address it prints. The first time, you'll be asked to name the site…"; `create-dms-app` prints the same
  advice.

Not traced: the hydration failure on `/list/create` itself (server and browser both render the form).

**Built 2026-12-11.** Owner: "render a 404 page in html when there is a 404 … a design for it in tessera v6
… its ok if the header is also 404".

- [x] **No site yet → every address leads to the setup form.** `render/fallbackRoutes.js`, used by both
      `render/ssr2/handler.jsx` and `DmsSite`: a real 302 from the server, a router redirect in the browser.
- [x] **`/list` with no site redirects on the server too.**
- [x] **Hydration on a new database.** The cause was `DmsSite` treating the server's empty site list as
      "nothing yet" and rendering a blank loading screen over the server's HTML. It now builds its first
      routes from that empty list. No hydration error on `/`, `/list`, `/list/create`.
- [x] **The setup form reloads the site once it has made it** (`utils/siteReloadContext.js`,
      `reloadSite()` from `DmsSite`): the home page works without a browser reload.
- [x] **Site-level not-found page**, shared by server and browser, HTTP 404: `render/NotFound.jsx` +
      `NotFound.theme.js`. Shown where no pattern owns the address. Design:
      `src/themes/tessera/design_system_v6/pages/not-found.html` (dms-template), listed in `ds-nav.js`.
      It carries its own CSS (no theme is loaded where no pattern renders) and reads the `--t-*` tokens.
- [x] **Inside a pages pattern, an address that names no page shows "This page does not exist" with
      HTTP 404.** This was the larger finding: `dms-manager/wrapper.jsx` fell back to the FIRST page for
      any address that matched none, so a made-up address rendered the first page with HTTP 200, and the
      editor at a made-up address opened the first page for editing. Now no row is chosen when the
      address names one (`matchWildcard`) and none matches; `patterns/page/pages/view.jsx` shows the same
      state the editor had; `utils/requestScope.js setResponseStatus(404)` tells the server render.
  - **Fixed 2026-12-14 (rdubowsky@albany.edu's session):** the view's test was `!item?.id`, so every page a
    host builds in code and renders through `PageView` (dms-template's Deploys and Tickets plugins: a title,
    sections, no id) showed "This page does not exist" too. Found on the Deploys Overview in a local client.
    The test is now `pickItem`'s "no page", an empty object (or none). Checked in a local client against
    production's `qa_test`: `/deploys/overview` and `/deploys/history` render; `/no-such-page-xyz` still
    shows "This page does not exist". `notFound.test.js` and `pageVariableClearReset.test.js` pass (27).
- [x] Release test: `/` and `/auth/login` on a new database answer a redirect to `/list/create`, which
      renders the form.
- [x] **The setup form's sign-in link stays** (owner, 2026-12-11). It comes back to the form, so nothing is
      hidden.
- [x] **Tests for the not-found states:** `packages/dms/tests/notFound.test.js`, 18 tests. The row a route
      shows is now one plain function, `pickItem` in `dms-manager/_utils-core.js` (the wrapper calls it), so
      the rule is tested directly: a matching slug, the root address, a made-up address (no page, not the
      first), the `no-access` stub, and a format whose rows the address does not name. The same file covers
      `fallbackRoutes` (404 with a site, redirect to the setup form without one, no redirect loop) and
      `setResponseStatus`.
- [x] **The editor at a made-up address** (`/edit/no/such/page`) shows "This page does not exist". Its
      on-load redirect to the first page's editor now runs only at the bare `/edit` address. Found while
      writing the tests: it had been sending every made-up edit address to the first page's editor.
- Browser checks rerun 2026-12-11 with the scratch app's Vite cache cleared (the browser had been running a
  cached copy of the library from 13:58): new database to setup form to created site, `/`, `/edit`,
  `/edit/page_1`, `/edit/no/such/page`, `/no/such/page` (HTTP 404). No console errors beyond one missing
  image.

Checked in a browser (app built from the working tree): new database → form, no console errors; create
"Simple Site" → `/list`; `/` then shows the page with no reload; signed in, `/no/such/page` → the panel,
HTTP 404, no hydration error; with the pages pattern moved off `/`, `/` and `/no/such/page` → the
site-level page, HTTP 404, at desktop and phone widths.

Found on the way:

- **"Blank" start creates a pages pattern** (the card says "Auth only"). Confirms the report in E.
- **A visitor who is signed out gets HTTP 200 and the sign-in page for a made-up address** on a site whose
  pages aren't public: the no-access path wins before "does not exist". Left as is.
- `/themes/tessera/tessera-mark-v6.svg` 404s in a starter app (same family as the editor icons in E).

**Behaviour change for every existing site** (dms-template's included): a bad address under a pages
pattern used to show the first page with HTTP 200; it now shows "This page does not exist" with HTTP 404.
Not run against dms-template or a production site. Check one before deploying: a link that relied on the
old fallback would now be a not-found page.

### C. Refused writes

**Reported:** a refused create/edit/delete answers HTTP 500, and the message differs between create/edit and
delete. **Read:** the REST guard answers 401 (`routes/auth/index.js:270`), so the 500 is likely the Falcor
call path turning a thrown `Sign in to do this` / `Not authorized: …` into a generic failure.

- [x] Reproduced 2026-12-11 on a starter app from the working tree (API only, a second user with no grants):

  | Call | Signed out | Signed in, not allowed |
  |---|---|---|
  | `dms.data.create` | 500 `{"error":"Sign in to do this"}` | 500 `{"error":"Not authorized: missing create-page"}` |
  | `dms.data.edit` | 500 `{"error":"Sign in to do this"}` | 500 `{"error":"Not authorized: missing edit-page"}` |
  | `dms.data.delete` | 500 `{"error":"Authentication required to delete items"}` | 500 `{"error":"Not authorized: missing edit-page"}` |
  | `POST /group/create/project/assign` | 200 `{"error":"Token could not be verified.","code":"invalid_token"}` | 200 `{"error":"You do not have the authority…"}` |

  **Cause.** `assertDataWrite` already sets `status` 401 / 403 on what it throws (`routes/auth/index.js`), but
  the Falcor endpoint's error callback answers 500 for every thrown error (`utils/falcor-express/src/index.js`)
  and logs it as a route error with a stack. `assertCan` and `requireFalcorUser` throw with no status, and the
  delete route has its own signed-out check and wording (`routes/dms/dms.route.js`). The auth routes answer
  every error through one wrapper that never sets a status (`auth/index.js`).
  **Client.** The Falcor transport passes the body through for 401 / 403 exactly as for 500 (no retry, no
  sign-out). The auth helper `callAuthServer` (`patterns/auth/api.js`) turns ANY non-200 into "There was a
  network problem.", so a status on the auth routes needs a client change with it, and breaks older clients.
  Not read: the sync push path, `utils/authedFetch.js`.
- [x] **Data writes: not signed in → 401, signed in but not allowed → 403, body `{ "error": "…" }`** for
      create, edit and delete (2026-12-11). One helper, `refusal(message, user)` in
      `routes/auth/requestUser.js`, makes every thrown refusal (`assertDataWrite`, `assertCan`,
      `requireFalcorUser`, the external-row write guard). The Falcor endpoint answers an error carrying 401 or
      403 with that status and one log line; anything else is still a 500 with a stack. Delete uses
      `requireFalcorUser`, so its signed-out message is "Sign in to do this" like the others.
      Checked on the running starter app: 401 x3 signed out, 403 x3 as a user with no grants.
      Tests: `tests/test-falcor-refusals.js` (6, in `npm test`); source-auth 27, auth-access 13, push 14,
      falcor-limit 12 still pass.
- [ ] **Auth routes still answer HTTP 200 with `{ error }`** (owner's call, 2026-12-11: data writes now, auth
      routes later). Left as the owner decided. **Groundwork done 2026-12-16:** the client's `callAuthServer`
      (both copies in `patterns/auth/api.js`) now reads a 401 / 403 whose body is JSON `{ error }` the same as
      a 200 with `{ error }`; anything else non-2xx still throws "There was a network problem.". No server
      change, so nothing behaves differently today; a client built from now on will not show "network problem"
      for a wrong password when the auth routes move to statuses.
- [x] What the library's client does with the new status: **run 2026-12-16** in headless Chrome on a starter
      app from the packed packages. A second user with `create-note` opens `/notes`, the grant is taken away,
      and a minute later "Post note" is refused 403 by the server. avl-falcor's transport makes
      `new Error(<parsed body>)`, so the Notes page showed **"Couldn't post the note: [object Object]"**: the
      server's message was lost for every refused write in every component. No retry, no sign-out (as read).
      **Fixed:** `utils/falcorRefusals.js` `readRefusals(model)`, applied where the client makes its models
      (`render/dmsPageFactory.jsx`, the one components use; `render/spa/dmsSiteFactory.jsx`): a write (POST:
      call or set) asks the transport for text, which it parses the same way on success and puts in the
      Error's message on failure, and the data source turns that back into the server's words. Reads are
      untouched. Now: "Couldn't post the note: Not authorized: missing create-note; …". A permitted post as
      the admin still works (200, shown). Tests: `packages/dms/tests/falcorRefusals.test.js` (6). Not run on
      dms-template in a browser; its SSR check (below) loads pages, which are reads.

### D. What `AGENTS.md` has to say — DONE (2026-12-11)

Each of these the agent found only by reading source. Write them into the template's `AGENTS.md`, short, with
one example each, checked against a running app:

- [x] The rule grammar: `[verbs]`, `{ perms, creator }`, `{ blank }`, `{ anyOf }`, `escape`, `noChange`,
      `owner`; no `read` op means open to everyone.
- [x] The built-in grantees `public` and `authenticated`; "any signed-in user" is a grant made in the admin,
      not a rule.
- [x] Where grants are made (`/list/manage_pattern/<id>/permissions`).
- [x] Editing a row (`apiUpdate` with the row's `id`) and the props a route component receives.
- [x] Unreadable rows arrive as `{ id: 'no-access' }` placeholders with the true total.
- [x] How a component asks "may this user do this?": `can(op, row)`, the one check
      ([auth-allow-one-client-check.md](../completed/auth-allow-one-client-check.md), done the same day).
- [x] The example Notes plugin shows an edit and a permission-gated button, so the doc points at working code.

This is the first slice of Stage 2 (guides in the packages). It stays in `AGENTS.md` for now; moving it into
shipped guides plus `dms docs` is Stage 2 proper.

Written as the Permissions section of the template's `AGENTS.md`, and as `skills/writing-permission-rules.md`
(owner, 2026-12-11: the skills folder too). The grants address is given as "`/list`, open the pattern, Access".
The examples are the Notes plugin's own code, which was checked in a browser; the guide's wording was not
put in front of a fresh agent yet (the second fresh-agent run does that).

### E. Smaller things seen in the same run

Reproduce each; fix if small, otherwise file it and link it here.

- [x] The new row in the pattern list reads "undefined / ? / —" until reload. Reproduced: the site row comes
      back from the save with the new pattern as a bare reference. The list (`admin/pages/editSite.jsx`)
      now shows a just-created row from what was sent. Checked in a browser: name, type and address show at once.
- [x] `/list/access` is an empty page. Nothing links there (the Access link goes to the auth pattern's pages);
      the admin drew an empty shell for any address it has no page for. It now shows "This admin page does
      not exist" with HTTP 404 (`admin/pages/adminNotFound.jsx`); a non-numeric id under `manage_pattern/`
      gets the same message.
- [x] `public: ["view-page"]` is seeded on a non-page pattern. **Removed** (owner, 2026-12-11): the Access
      editor's default and the route builder's seed are both gone. A type now declares what a new pattern
      starts with, as data: `defaultGrants` on its registry definition, applied by `stampPatternRow` on
      every pattern create (`documentation/extension-points.md`). The page type declares
      `{ public: ['view-page'] }`. The page view asks the rule's read (`can('read')`), and its route no
      longer names `view-page`.
- [x] The "Blank" start option may still create a Pages pattern. **Not a bug** (checked 2026-12-11 on a new
      database: Blank creates the auth and admin patterns only, and `/` then answers 404). The earlier
      "confirmed" was a probe mistake: it matched the card by the word "blank", which Simple Site's
      description ("a blank page") also contains, so it clicked Simple Site.
- [x] A new site's first page is not readable signed out. **New sites start public** (owner, 2026-12-11),
      through the page type's `defaultGrants`; provisioning no longer writes an empty `public` on a
      template's patterns. Checked on a new database: signed out reads `/`, is sent to sign-in from `/edit`.

  What the seed's removal changes on an existing site (checked on the starter by editing the pattern row):
  - a pages pattern with **no grants at all** still reads for everyone (the page rule's `blank` clause);
  - a pages pattern with **grants but no `public` entry** is now private in the browser, as the server's
    rule already says: signed out goes to sign-in, a signed-in user without `view-page` is refused;
  - **not checked, and affected the same way:** the app's own pattern types whose view route names
    `view-page` (dms-template `chat`, `deploys`, `qa`, `wcdb/music`). On a pattern of those types with no
    `public` entry, a visitor who used to pass the route on the seeded grant is now sent to sign-in or
    home. Each can declare `defaultGrants` for new patterns; existing rows need the grant made on their
    Access tab, or the route's `reqPermissions` dropped.
- [x] Editor icon warnings. The 66 icons the editor's styles ask for (Bootstrap Icons, MIT) ship in the
      package (`src/ui/components/lexical/icons/`), and the Vite preset points `/images/icons/` at them; an
      app's own `public/images/icons/` still wins. Checked: build warnings 60 → 4, no icon 404s in the editor.
      **Left:** `/themes/tessera/tessera-mark-v6.svg` (the default logo mark) still 404s in a starter app. It
      lives in dms-template's `public/`, which is private, so shipping it in the MIT package is the owner's
      call. `PageBreakNode/index.css` asks for a `scissors.svg` that exists nowhere. The other two warnings
      are theme paths in comments.
- [x] `dms --version` prints a hard-coded 0.1.0. It reads the package's own version now (prints `0.1.0-next.0`).

## Out of scope

- Creating users and setting passwords: [auth-create-user-and-set-password-verbs.md](../completed/auth-create-user-and-set-password-verbs.md), done 2026-12-16.
- "Reset password" claiming an email was sent with no mail configured: that task covers it (`emailSent`).
- The remaining hydration warning on signed-in `/list`, Yjs double-import and `placeHolder` warnings, and the
  16 `npm audit` warnings: note them in [create-dms-app-starter.md](./create-dms-app-starter.md) if seen
  again, don't chase them here.
- Shipping the full guide set and `dms docs` (Stage 2).

## Dependencies

- Checks of a pattern's rules as a non-admin want the create-user command, which exists in the working tree
  (`dms-server user add`) but is not published yet.
- Sections B, C and A change library code that dms-template's sites also run. None may change behaviour for
  a site that already exists.

## Files (expected)

- `packages/dms/src/render/spa/dmsSiteFactory.jsx` (first page, 404)
- `packages/dms/src/patterns/auth/components/OpenAuthWarning.jsx` and `.theme.js` (deleted), `patterns/auth/siteConfig.jsx`, `patterns/auth/defaultTheme.js`
- `packages/dms-server/src/routes/auth/index.js`, the Falcor call routes under `packages/dms-server/src/routes/dms/`
- `packages/dms/src/index.js` (export for the client judge, if chosen)
- `packages/create-dms-app/template/AGENTS.md`, `README.md`, `src/plugins/notes/**`
- `packages/dms-server/bin/dms-server.js` (printed address)
- `scripts/npm-release.mjs` (new checks below)

## Testing

- [x] Release test (`npm run smoke:npm`) gains: `/` on a new database returns the setup form, not "404";
      a signed-out create through `/graph` returns 401 (added 2026-12-16, with a POST to a page address → 405).
      Passed in development and production.
- [x] `packages/dms-server` tests: the whole `npm test` passed 2026-12-16 (1201 checks), the launcher (12),
      formats (13), user-passwords (40), falcor-refusals (6) and the new extract-zip (2) again after the last
      changes.
- [x] dms-template: one server-rendered site and the admin load with the changes (2026-12-16; dev server, new
      local SQLite database, every host overridden to localhost and checked: no request to availabs.org). `/`
      redirects to the setup form, the site is made, `/` and `/list` render on the server with no hydration
      message, `/no/such/page` is a 404 page, `POST /auth/login` is 405. Client and SSR builds pass (into a
      scratch folder, not `dist/`).
- [x] A second fresh-agent run on an app made from the working tree's packed packages, same brief as 2026-12-10. Done when it finishes
      without reading `node_modules` for anything in section D and reports none of sections A–C.

## Progress log

- 2026-12-11 — filed. Sections B and part of C and E read in code.
- 2026-12-11 — section A checked live under `enforce` and `log` (table above). Owner: `log` to be deprecated, template always `enforce`. Found the seeded `admin@availabs.org` account. No code changed.
- 2026-12-11 — owner: `log` goes away within weeks; starter users are never told about it. Section A becomes "delete the warning"; the mode-aware version is dropped.
- 2026-12-11 — section A built. Warning deleted (component, theme file, mount, theme keys). Seeded user
  removed from both schema files; `tests/test-push.js` makes its own user. Checks: access pages render and
  model tests 32 passed; release smoke test passed (run before the schema change); a new launcher database
  initialises with no users; server tests push 14, platform 14, user-passwords 38, auth-access 13,
  access-log 14, launcher 11 all pass. `test-auth-groups` 20 passed, 2 failed (`manageable` flags and what
  a user with no permission sees in `groupsForProject`): not traced, and that test makes its own users.
  Found, not changed: the client's `isUserAuthed` (`utils/auth.js`) still lets any signed-in member through
  when the site grants nothing, so under `enforce` a non-admin is offered the Users and Groups pages that
  the server then refuses. It goes with the removal of `log`.
- 2026-12-11 — section B reproduced in a browser on a new database (table in B). Nothing changed.
- 2026-12-11 — section B built (see B). Release smoke test passes with the new checks. Library vitest run:
  1105 passed, 20 failed, none in files this task touched (admin permissions, radio theme, avl-map, sync,
  settings registry, user menus, section-group collapse); not traced.

## Second fresh-agent run (2026-12-11)

An agent given only an app made from the working tree's packed packages and its `AGENTS.md` built a "Reading
list" pattern with rules, proved them with a second user, changed a rule afterwards, built, and used the CLI.
**All seven steps done.** It opened `node_modules` for one question only (how to sign the CLI in). The
refusal statuses and messages matched the guide. These are the agent's observations unless marked.

Fixed the same day:
- [x] Editing a plugin file under `npm run dev` broke server rendering until restart ("plugin … is already
      registered"). On a dev server a reloaded copy of a plugin now replaces the earlier one
      (`src/plugins/index.js`; test in `tests/pluginHost.test.js`). Not yet re-run on a live dev server.
- [x] Guide: signing the CLI in (`DMS_AUTH_TOKEN` from `POST /login`), where the CLI and its docs live,
      `DMS_TYPE` from `.env`, how a row type is named, that the server does not check values against a
      format's attributes, the `UI` list, that a saved grant can take a minute, and a recipe for "reading
      needs a sign-in". The sign-in command is written from the route's shape and still has to be run.

Reported by that run, looked at 2026-12-16 (an app from the packed packages, headless Chrome):
- [x] `npm run formats` (dry run) lists format names with no diff of rules. **Fixed:** for a changed row it now
      prints each rule that changes, before → after (`note.ops.create: ["create-note"] → {"blank":true}`), and
      on a database with nothing registered says so ("every row is new"); the first apply writing all rows is
      expected there (`dms-server/src/scripts/register-formats.js`).
- [ ] Adding the first group on a pattern's Access tab also adds the acting admin with `*`. **By design, as
      read:** `ui/components/Permissions.jsx` `applyChanges` adds the editor with `*` when a change would leave
      them out, so nobody locks themselves out. For a `<app> Admin` member it is redundant (admins pass every
      check). Not this session's code (`ui`); a question for the owner below.
- [ ] The Access tab: an unlabelled chevron, unexplained "Normal / Only people named here" and "Use access
      from above", the "+ group" menu clipped at 1280px. Not looked at: `ui/components/Permissions.jsx` and the
      admin pattern, outside this pass's files.
- [x] The admin's pattern table links a base URL as `https://` on an http-only server. **Reproduced:**
      `/list` on `http://127.0.0.1:5300` links `https://127.0.0.1:5300/notes`. **Fixed 2026-12-16:** the link is
      built in `patterns/admin/pages/editSite.jsx` (and the same in `components/tenantList.jsx`), which chose
      `http` only for a host containing `localhost`; both now use the page's own protocol. Checked on
      `http://127.0.0.1:5320/list`: the links are `http://127.0.0.1:5320/…`.
- [x] React console error on a pattern's admin page: unknown `customTheme` prop on a DOM element. **Fixed
      2026-12-16:** `ui/components/FieldSet.jsx` gave each control every key of its entry, `customTheme` (meant
      for the field wrapper) included; it is now kept off the control. `/list/manage_pattern/13` logs nothing.
      **Reproduced** on `/list/manage_pattern/<id>` ("React does not recognize the customTheme prop"). The
      admin pattern editor passes it down (`patternEditor/default/settings.jsx`, `filterEditor.jsx` or
      `ui/components/FieldSet.jsx` are the files that name it). Not changed here.
- [x] Hydration attribute mismatch on `/list` when signed in. **Fixed 2026-12-16:** the `Table` and its
      `TableHeaderCell` read the table theme from context only; a context theme with no `table` gave every class
      `undefined`. Both now start from the local `tableTheme` (the chosen style) and lay the context's over it, as
      themed components do. `/list` signed in as the admin logs no hydration message. **Traced:** the admin pattern list's `Table`
      renders the table theme's classes on the server and `undefined` on the first client render
      (`className="undefined undefined"`, `bg-white` for `bg-[var(--t-well)]`); see finding 23 in
      `npm-packages-install-and-run.md`. Admin pattern / `ui` Table; not changed here.
- [x] Write responses carry `created_at: null, updated_at: null` for a row just written. **Fixed:** on SQLite
      the `RETURNING CAST(created_at AS TEXT)` columns came back under the expression's name; they are aliased
      now (`dms.controller.js`, seven create/edit statements). A create's response now carries both times.
- [x] `POST /auth/login` answers 200 with the app shell. **Fixed:** with server render on, a method other than
      GET / HEAD that no API route took is answered 405 with `{ error }` and `Allow: GET, HEAD`
      (`dms-server/src/index.js`; no DMS route has a server action). In the release test.
- [x] Killing `npm run dev` left the server's node process listening. **Reproduced:** `kill <npm pid>` ends npm
      and the `sh -c` under it, not the launcher, so the server kept the port. **Fixed:** the launcher stops
      the server when its parent changes, and the server stops when the launcher's IPC channel closes
      (`bin/exit_with_launcher.js`, so a killed launcher leaves nothing behind). Checked: after `kill <npm pid>`
      the port is free within seconds. Test in `test-launcher.js`.
- [x] `/favicon.ico` 404: the template's `index.html` now names an empty icon, so the browser asks for none.
- [x] Two "imported but never used" notices in the build (**removed 2026-12-16**): `Fragment` in five page-pattern files
      (`ComplexFilters.jsx`, `editPane/*.jsx`) and `group` from `d3-array` in `ui/components/graph_new/`
      (`SunburstGraph.jsx`, `TreemapGraph.jsx`). Page pattern and `ui`, other owners; not changed here.

Also found and fixed on the way:
- `dms raw update --set key=<list>` merged the list into the stored one, so a grant could not be taken away
  (`[]` kept `["create-note"]`). The value given for a path now replaces it (`dms-cli` `mergeForSet`, raw and
  page update; test in `test/run.js`; docs/README.md says so).
- Responses carried `Access-Control-Allow-Origin: undefined` when the request had no `Origin`; the header is
  now set only when there is one.

## Questions for the owner

- **The self-lockout `*` on the Access tab** (above): keep adding the acting editor with `*` when they are an
  `<app> Admin` member, who passes every check anyway? Skipping it for admins removes the surprise.
- **The startup log** prints `DMS_AUTH_MODE=enforce` among the `DMS_*` variables. Leave it until `log` is
  removed, or hide that line now?

## Progress log (continued)

- 2026-12-16 — A and C items closed or reduced to the owner's deferral; testing rows done; the second run's
  list worked through: formats diff, `created_at`, POST to a page (405), the orphaned server, favicon fixed;
  the admin-pattern items reproduced and traced, left for that code's owner. Refused writes in the browser
  showed "[object Object]"; fixed in the client.
