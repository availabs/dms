# Stage 4 platform gaps: what an agent-built app needs to run with no server code of its own

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** blocked:decision · **Created by:** amuro@albany.edu · **Edited by:** —

App side: [`planning/shared/tasks/completed/sf2e-stage4-closeout.md`](../../../../../planning/shared/tasks/completed/sf2e-stage4-closeout.md).
The aerth port moves its server code into an isolated plugin and its character rules into DMS. These are the
library changes that needs, plus gaps the port finds on the way.

## Items

- [x] **Local plugins in an app (`DMS_LOCAL_PLUGINS`).** Built 2026-12-14 (`store.js registerLocalPlugins`, started in `index.js` after installed plugins); first real use is the aerth plugin. A comma-separated list of plugin package folders (each a
  `package.json` with a `dms` manifest). The server reads the manifest as `dms plugin pack` would and registers the
  server part: isolated (T2) through the supervisor with the folder as its release, in-process otherwise. It's
  the developer's own code, so there's no install or consent step; the manifest is still validated, and an
  isolated one still runs sandboxed. Replaces `DMS_EXTRA_DATATYPES` for apps.
- [x] **Rule clause `user: '<field>'`** Built 2026-12-14: both judges, `tests/test-auth-user-field.js` (in `npm test`), `can.test.js`, sync test passes; guide and starter `AGENTS.md` updated. in the judge, server and client alike: the caller holds the listed
  permissions and the row's field holds their user id. Opt-in, beside `creator`. Kept identical by the sync test;
  a paragraph in `skills/writing-permission-rules.md` and the starter's `AGENTS.md`.
- [x] **SQLite sync ids:** Fixed 2026-12-14 in `sync/idb-store.js getItemsByIds` (tries both spellings, as `getItem` already did); checked in a browser 2026-12-16 (Testing checklist). `/sync/bootstrap` and `/sync/delta` return numeric ids on SQLite, the client keys
  IndexedDB by string, so `VITE_DMS_SYNC=1` shows blank sections after client navigation. Normalize to strings.
- [ ] Gaps found during the port (below). 2026-12-16: 14 and the "no such table" log fixed; later the same day 13,
  4 (second half), 5 and 15 fixed, and 16 except building a site row and its patterns from the CLI, which needs a
  decision (Questions for the owner).

## Gap log

Found while building the `aerth_table` isolated plugin (2026-12-14, `~/code/aerth_dms/plugins/aerth_table/`).

1. **Fixed: an isolated plugin on SQLite had no way to get a table for its own view.** `host.tables.create` was
   Postgres-only and `updateDamaView` refused any table on SQLite, so a plugin's source could have metadata but
   no rows. Now on SQLite `tables.create` makes `plugin_<name>__<table>` in the DAMA database
   (`isolation/pg.js createSqliteTable`), and `checkTable` accepts only tables with that prefix that exist
   (`isOwnedSqliteTable`). Test: "SQLite: tables.create makes the plugin a table it can set as its view's and
   write" in `tests/test-plugin-isolation.js`.
2. **Fixed: `host.auth.holdsSourcePermission` couldn't judge a pgEnv source.** The judge needs the site
   (`dms_app`) to find the site's `:dmsenv` row above the pgEnv; the synthetic request the host builds from a
   forwarded one carried no query. The proxy now records `requestApp(req)` with the request and `syntheticReq`
   sets `query.dms_app`. Test: "a forwarded request keeps its site (dms_app)".
3. **Fixed: `host.storage.read` failed for every plugin.** The storage backends answer a stream (local file,
   S3 body) and the host did `Buffer.from(stream)`. The host now collects the stream (capped at the storage
   limit). Test: "storage: what a plugin writes it reads back as bytes".
4. **Fixed (both halves): a starter app has no pgEnv, so a plugin can't own a source.** The aerth app's SQLite config had role
   `["dms","auth"]`; I added `dama` (the server then ran `dama init local` in the same file), attached pgEnv
   `local` with `scripts/attach-pgenv.js --apply`, and added the new env row (id 152) to the site's `dms_envs`
   with `dms raw update` (attach-pgenv created the row but didn't list it on the site). The starter should
   either ship a `dama` role on its config and an attached env, or attach-pgenv should list the row.
   Both done: the starter's config has `dama` (2026-12-14), and `attach-pgenv.js` lists the row on the site's
   `dms_envs` (2026-12-16, below).
5. **Fixed 2026-12-16: no CLI for a pgEnv source's grants.** `dms dataset grant <source> [--pg-env <name>]
   --group <g> | --user <id> --perms a,b | --remove` (`dms-cli/src/commands/dataset.js grant`): reads
   `auth_permissions`, changes one grantee, writes through the `uda.sources.update` call (what the Access page
   uses), and prints what the server holds afterwards. Works for internal sources too (by name). It refuses when
   the read came back trimmed (`(hidden)`: the caller lacks the editor verbs), so it never writes a partial list
   back. The CLI client now sends `X-DMS-App` (the browser's `dms_app`), so a pgEnv source is judged in the site.
   Tests: `dms-cli/test/run.js` Phase 3c (internal source); checked live on a starter (below) for a pgEnv source.
6. **Note: owning a source takes `metadata` and `tables` as well as `sources`.** A plugin that only wants a
   private key-value table needs `metadata` (createDamaSource/View, updateDamaView) and `tables` (create) at
   first start; nothing smaller exists.
7. **Note: a server-only local plugin must still declare `contributes`.** Without it `DMS_LOCAL_PLUGINS` refuses
   it ("the plugin contributes nothing"). `contributes: {dataTypes: ['aerth_table']}` satisfies it.
8. **Note: a plugin source lands in the "Sandbox" category**, which the datasets catalog hides by default; it is in
   the pgEnv's source list (`uda.local.sources`) but I did not check it in the datasets UI.
9. **Caveat: two servers on one SQLite file each run their own plugin process with its own memory.** A plugin
   that keeps state in memory (as `aerth_table` does, like the Durable Object it ports) diverges if two servers
   (here 3001 and 4872) serve the same app. No library fix proposed; one server per app.

Found while moving the aerth characters, session log and homebrew onto dataset rows (2026-12-14).

10. **Fixed: a dataset (`:data`) row was judged without its stored data.** `storedRows` (`routes/dms/dms.route.js`)
    gave split rows `{id, type}` only, so a `user:` clause on a `data` rule variant never matched on edit or
    delete. The controller's `getSplitRowsForWrite` (was `getSplitRowCreators`) now reads `id, created_by, data`,
    and the judge sees the stored row. A split row's empty edit is still judged (`assertDataWrite` skips the
    no-change pass for split types).
11. **Fixed: a create through `dms.data.create` was judged on `{}`.** `authorize` (`routes/auth/index.js`) now judges
    a create on the data being created, so `{perms, user: 'player_user_id'}` can say "a player may make a row
    naming themselves". Tests 10-11: the `data@player_named` section in `tests/test-auth-creator.js` (handover,
    the named player editing, GM-only field re-sent unchanged, self-naming refused, empty edits, creates,
    deletes); 25 passed. Also run: test-change-history 24, test-data-auth 67, test-auth-user-field 11,
    test-datatype-auth 8, test-delete-surfaces 48, test-falcor-refusals 6, test-auth-permissions 17,
    test-auth-reach 31, test-owner-delete 14, test-parent-id 93, test-graph, test-workflow, chat
    messageAuthor.server 15. `test-pattern-stub.js` has 3 failures that are there without these changes.
12. **Fixed: the browser's `can` couldn't ask about a dataset row.** `can()` (`dms-manager/auth/can.js`) takes
    `split` and passes it to the judge, so a rule with `appliesWhen: 'split'` applies; test in `can.test.js`
    (vitest `src/dms-manager/auth/`: 46 passed). Variants are not mirrored to the browser: an app passes the same
    rule object it declares in its format (aerth: `campaign.format.js` `VARIANT_RULES`).
13. **Fixed 2026-12-16: a rule can't make one value of a field GM-only** (e.g. clearing `deleted_at`): `when.valueNot` only
    matches "not equal to". Restoring a soft-deleted row is GM-only in the aerth UI only, so a player can clear
    `deleted_at` on their own character through the API.
    **Proposed fix (2026-12-16, not made):** a `value` matcher beside `valueNot` in `editRequirements`, the same line
    in dms-server `routes/auth/judge.js` and the client copy `dms-manager/auth/judge.js` (the sync test keeps them
    equal): `w.value === null` matches a cleared field (`null`, missing or `''`), any other value matches by `===`.
    The aerth rule then reads `edit: { fieldsFrom: 'rule', when: [{ key: 'deleted_at', value: null, perms: GM }],
    byKey: …, default: … }`. A test in `tests/test-auth-user-field.js` (a player soft-deletes their own character,
    cannot clear `deleted_at`, the GM can) and a line in `skills/writing-permission-rules.md`. Not made in this pass:
    `routes/auth/` belonged to another agent working at the same time, and the edit was refused there.
    **Made 2026-12-16** as proposed, as one shared helper `valueMatches(w, v)` beside `editRequirements` in both
    judges (in the sync test's list). Tests: 9 cases in `tests/test-auth-user-field.js` (20 passed), a `can.test.js`
    case (client `dms-manager/auth/` vitest: 48 passed, sync included). Documented in
    `packages/dms-skills/writing-permission-rules.md` and the starter's `AGENTS.md`. The aerth app still has to
    change its rule to use it.
14. **Fixed 2026-12-16: `apiLoad` `list` threw without `format.attributes`** (`api/proecessNewData.js` read
    `format.attributes.reduce`). A format with no attributes is now read as none; test `api/proecessNewData.test.js`.
15. **Fixed 2026-12-16: the auth routes find the site by `app`, not `project`** (`authScope`), so a script that
    sends only `project` is refused even as the site admin. Either should do. `authScope`
    (`auth/utils/permissions.js`) now takes either for both; a request naming both still has to name the same site.
    Doing so woke `coversProjects` ("`auth-users` in every project of the group"), which had called
    `authority({ project })` with no app and so never passed since site-scoped auth: alive, it let a user manager
    past the protected-group rule (`test-auth-users.js` caught it: "siteA Admin is protected"). It was deleted with
    its five `||` call sites in `auth/handlers/user.js`; behaviour is unchanged, as it never passed. Note added to
    `unified-auth-api.md`. Tests changed from "project alone is refused" to "project alone names the site":
    `test-auth-users.js` (31), `test-auth-platform.js` (15), new case in `test-auth-access.js` (14).
16. **Mostly fixed 2026-12-16: the CLI can't build a site from nothing**: no commands for a site row, datasets
    (env, source, view), groups, users, or a pgEnv source's grants; `raw create --data` reads no file; `dataset dump`
    fails for a non-admin ("Pattern 'Datasets' has no dmsEnvId"). The aerth seed
    (`~/code/aerth_dms/scripts/seed_app.mjs`) works around each with `raw create` and the server's routes.
    - Done: `raw create --data` takes a file or `-`; `dms group create`, `dms group add-user`, `dms user create
      --group <g> --password-file <f|->` (`src/commands/people.js`, the server's auth routes; no password flag);
      source grants (gap 5); `dataset dump` for a non-admin, by the stub fix below.
    - **Open: a site row and its patterns, envs, sources and views.** `raw create` does each row, but nothing
      makes a whole site: the browser's New site flow does it with `utils/tenantProvisioning.js`, the site
      templates in the theme and `patterns/registry.js stampSiteRow / stampPatternRow`, and `registry.js` imports
      the default theme (JSX), so the CLI can't load it; the server can't either (`routes/tenants/signup.js`
      says so). Needs a decision: Questions for the owner.

Packed into the app: `availabs-dms-server-0.1.0-next.1.tgz` and `availabs-dms-0.2.0-next.2.tgz` in
`~/code/aerth_dms/vendor` (both include the other uncommitted library work on the tree at the time).

- **Fixed 2026-12-14: one plugin socket per folder.** Every server run from the same app folder used
  `var/plugin-sockets/<name>/http.sock`, so a second dev server took the plugin's socket and the first server's
  proxy answered 403 "not from the server". Now `http.<pid>.sock`, with sockets of servers that are gone removed
  at start (`isolation/supervisor.js`). Not covered by a test (needs two server processes).

- **Fixed 2026-12-14: the starter's database config had no `dama` role** (`bin/dms-server.js`), so a starter
  app could not attach a pgEnv for its plugin's sources. Now `['dms', 'auth', 'dama']` on the same SQLite file.
- **Fixed 2026-12-14: plugin socket paths over the Unix limit** in deep folders (`listen EINVAL`); the supervisor
  falls back to a private 0700 folder under the host's `/tmp`.
- **Fixed 2026-12-14: the test guard dropped `loadConfig`'s options** (`tests/no-remote-dms.js`), so
  `test-config-dirs` failed under `npm test` and stopped the run; and the transaction guard now allows the isolated
  plugin's own `withTransaction` (`isolation/childDb.js`) and the race test that holds a client open.
  `npm test` passes in full.
- **Fixed 2026-12-16: a logged "no such table" when an isolated plugin first queried its source before creating
  it.** `createDamaView` fills in a default table name, so the view named a table that did not exist yet and the
  query failed in the SQLite adapter, which logs every failed query as a server error. `sourcesApi.js access` now
  checks the table exists (`sqlite_master` / `information_schema.tables`) and answers 409 "view N has no table yet",
  as it did for a view naming none; a plugin that makes its table on that answer (aerth's `kv.js` matches "has no
  table") starts with nothing logged. Test: the SQLite `tables.create` case in `tests/test-plugin-isolation.js`
  (28 passed).
- **Fixed 2026-12-16: `attach-pgenv.js` did not list the env row it makes on the site's `dms_envs`** (the second
  half of gap 4). `listOnSite` moved from the admin's attach route (`routes/tenants/pgEnvs.js`) into
  `dama/pgEnv.js`, with a dry-run flag, and the script calls it: the dry run says "to list", `--apply` lists it,
  a second run says "already listed". Checked on a fresh starter (env row #15 appended beside the datasets env);
  `tests/test-pgenv-auth.js` (31 passed) covers the route's use.
- **Fixed 2026-12-16: the datasets no-access pattern stub had no `dmsEnvId`**, so a user granted on the env row
  but not on the pattern found no sources (the CLI said "Pattern 'Data' has no dmsEnvId"). The stub
  (`routes/dms/dms.route.js`) now carries it: an id, and the env row is read under its own rule. The test that
  said the stub must not carry it now says it does (`tests/test-pattern-stub.js`: 26 passed, the same 3 failures
  as before this change). On a starter: a user in a group granted `view-source` on the env row only, reading the
  pattern as the stub, ran `dms dataset list` and `dms dataset dump` and got the source and its rows.
- **Fixed 2026-12-16: a starter's `/datasets` showed 0 datasets.** The server lists the Dashboard template's
  source (`uda.app+data.sources.length` is 1); the list hides a source with no category until "Show all"
  (`utils/lifecycle.js catalogVisibility`), and the template made it with none. The template source now has
  `categories: [['Examples']]` (`ui/siteTemplates.js`) and provisioning writes a template source's `categories`
  (`utils/tenantProvisioning.js`). Checked on a starter: with the category set, the list shows "1 datasets",
  the Examples category and a link to `internal_source/6`. `/datasets/source/6` renders empty because `source/`
  is the pgEnv route and that id names no pgEnv source; the list links internal sources to `internal_source/`.
  Not changed (a question below).
- **Note 2026-12-16: a local isolated plugin must declare `server: {}`** in its manifest even when it only has
  routes; without it `DMS_LOCAL_PLUGINS` refuses it ("an isolated plugin declares what its server entry
  registers"). The message says what to add.

## Questions for the owner

- ~~What is left open here is in files other owners hold … close this task or keep it open?~~ (2026-12-16) Done
  instead: all of them but one part of 16 were made the same day.
- **Gap 16, a whole site from the CLI** (2026-12-16): the browser's New site flow is the only thing that makes a
  site's patterns (templates in the theme, stamps from `patterns/registry.js`, which imports the default theme and
  so can't load in Node). Options: (a) split the stamps and `site_templates` into Node-safe modules the CLI can
  import and add `dms site create`; (b) leave it to the browser and `raw create` per row, as the aerth seed does.
  Which? If (a), it is its own task.
- **Uncategorized sources are hidden by default** (2026-12-16): a source made from the Create page without a
  category also vanishes from `/datasets` until "Show all". The template now sets one; should a catalog with no
  categorized sources at all show its uncategorized ones (or the Create page ask for a category)?
- `/datasets/source/<id of an internal source>` renders an empty page rather than "no such source". Worth a
  message, or leave it (nothing links there)?

## Testing checklist

- [x] A starter app runs an isolated plugin from a local folder; its routes answer through the proxy; editing the
  plugin and restarting picks up the change. 2026-12-16: a starter made from the working tree's packed packages
  (`~/.cache/dms-small-lib/app`, port 5320), a small isolated plugin `hello_iso` (routes, owns one source with a
  counter row) in a scratch folder, `DMS_LOCAL_PLUGINS=<folder>`, pgEnv `local` attached with `attach-pgenv.js`.
  `GET /dama-admin/local/hello_iso/hello?dms_app=app` answered `{"greeting":"hello v1","hits":1,"user":1}` through
  the proxy (sandboxed: bwrap, `pid: 2`), the count went up per call; the greeting changed to `v2` and the server
  restarted: `hello v2` on the next call. No "no such table" or other query error in the log after the fix above.
- [x] Judge tests for `user:` on server and client; the sync test passes. 2026-12-16: `tests/test-auth-user-field.js`
  11 passed; `dms-manager/auth/` vitest (sync, `can`, permissions) 46 passed.
- [x] A starter app with `VITE_DMS_SYNC=1` navigates between pages without blank sections. 2026-12-16: same app
  restarted with `VITE_DMS_SYNC=1`, signed in as the admin: the sync client started (IndexedDB `dms-sync`,
  skeleton and pattern delta, WebSocket), then Dashboard → Bakery → Dashboard → Bakery by clicking the nav: every
  page showed its sections (the chart and table; the hero and three anchored sections), none blank.
- [x] Gaps 13, 4 (second half), 5, 15, 16 (all but the site row) and the stub's `dmsEnvId`. 2026-12-16: server
  `npm test` passes in full; also run `test-pgenv-auth` 31, `test-pattern-stub` 26 (3 failures from before),
  `test-auth-users` 31, `test-auth-groups` 20 (2 failures from before, same without these changes),
  `test-user-passwords` 40, `test-auth-permissions` 17, `test-device-login` 13, `test-oauth` 29; client
  `dms-manager/auth/` vitest 48; dms-cli `test/run.js` 49; `create-dms-app/test.js` ok. Live on a starter made
  from the tree's packed packages (Dashboard template, port 5332, since deleted): the 0-datasets cause, the
  category fix, `attach-pgenv.js` dry run / apply / repeat, `dms group create` / `user create` / `group add-user`,
  a non-admin with env grants listing and dumping, and `dms dataset grant --pg-env local` (granted, removed, and
  refused with 403 to a user without `edit-source-permissions`).
