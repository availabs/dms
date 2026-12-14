# Stage 4 platform gaps: what an agent-built app needs to run with no server code of its own

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** doing · **Created by:** amuro@albany.edu · **Edited by:** —

App side: [`planning/shared/tasks/current/sf2e-stage4-closeout.md`](../../../../../planning/shared/tasks/current/sf2e-stage4-closeout.md).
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

## Testing checklist

- [ ] A starter app runs an isolated plugin from a local folder; its routes answer through the proxy; editing the
  plugin and restarting picks up the change.
- [ ] Judge tests for `user:` on server and client; the sync test passes.
- [ ] A starter app with `VITE_DMS_SYNC=1` navigates between pages without blank sections.
