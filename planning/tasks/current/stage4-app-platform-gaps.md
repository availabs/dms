# Stage 4 platform gaps: what an agent-built app needs to run with no server code of its own

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** doing · **Created by:** amuro@albany.edu · **Edited by:** —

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
- [x] **SQLite sync ids:** Fixed 2026-12-14 in `sync/idb-store.js getItemsByIds` (tries both spellings, as `getItem` already did); browser check pending. `/sync/bootstrap` and `/sync/delta` return numeric ids on SQLite, the client keys
  IndexedDB by string, so `VITE_DMS_SYNC=1` shows blank sections after client navigation. Normalize to strings.
- [ ] Gaps found during the port (below).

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
4. **Open: a starter app has no pgEnv, so a plugin can't own a source.** The aerth app's SQLite config had role
   `["dms","auth"]`; I added `dama` (the server then ran `dama init local` in the same file), attached pgEnv
   `local` with `scripts/attach-pgenv.js --apply`, and added the new env row (id 152) to the site's `dms_envs`
   with `dms raw update` (attach-pgenv created the row but didn't list it on the site). The starter should
   either ship a `dama` role on its config and an attached env, or attach-pgenv should list the row.
5. **Open: no CLI for a pgEnv source's grants.** Set through the UDA falcor path
   `uda.<env>.sources.byId.<id>.auth_permissions` as the owner (what the datasets Access page writes). A
   `dms dataset grant` command would make this scriptable.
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
13. **Open: a rule can't make one value of a field GM-only** (e.g. clearing `deleted_at`): `when.valueNot` only
    matches "not equal to". Restoring a soft-deleted row is GM-only in the aerth UI only.
14. **Open: `apiLoad` `list` throws without `format.attributes`** (`api/proecessNewData.js` reads
    `format.attributes.reduce`). Callers that ask for columns through `filter.attributes` must pass
    `attributes: []`.
15. **Open: the auth routes find the site by `app`, not `project`** (`authScope`), so a script that sends only
    `project` is refused even as the site admin. Either should do.
16. **Open: the CLI can't build a site from nothing**: no commands for a site row, datasets (env, source, view),
    groups, users, or a pgEnv source's grants; `raw create --data` reads no file; `dataset dump` fails for a
    non-admin ("Pattern 'Datasets' has no dmsEnvId"). The aerth seed (`~/code/aerth_dms/scripts/seed_app.mjs`)
    works around each with `raw create` and the server's routes.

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
- **Open: a logged "no such table" when an isolated plugin first queries its source before creating it.**

## Testing checklist

- [ ] A starter app runs an isolated plugin from a local folder; its routes answer through the proxy; editing the
  plugin and restarting picks up the change.
- [ ] Judge tests for `user:` on server and client; the sync test passes.
- [ ] A starter app with `VITE_DMS_SYNC=1` navigates between pages without blank sections.
