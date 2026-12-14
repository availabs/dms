# Plugin host 2b: DAMA metadata writes go through `host.metadata`

**Initiatives:** [plat_tenant_hub](../../../../../planning/initiatives/plat_tenant_hub.md) · **Status:** done (2026-12-13; works locally, every raw write to `data_manager.sources` / `views` in the app's data types and the wcdb plugin converted, tests as listed below) · **Created by:** amuro@albany.edu · **Edited by:** —

Follows [plugin-host-api.md](./plugin-host-api.md) ("option 2"). Next: a Level 2 pilot (one small data type,
`acs5` or `osm`, in its own process under its own Postgres role); see `../current/dms-plugin-system.md`.

## Why

A plugin that can write `data_manager.sources` / `views` with SQL can rewrite any source on the server: its
grants, its table name, its metadata. Under Level 2 a plugin runs with its own Postgres role, which can be given
its sources' tables but must not get write access to the metadata tables. So every metadata write goes through
the host, which sets only the columns a plugin may set. Without Level 2 it still buys consistency: one code path,
the same checks a source made in the datasets admin gets.

## What changed

### Library (dms-server `src/dama/upload/metadata.js`, exposed on `host.metadata`; plugin API 1.2)

| Call | Does | Refuses |
|---|---|---|
| `updateDamaView({ view_id, …, db? })` | sets the given columns of a view: table placement, `version`, `view_dependencies` (checked to name views), `statistics`, `metadata` (whole), dates, urls | the view's source, owner, task; `statistics.auth` |
| `mergeDamaViewMetadata({ view_id, patch, db? })` | `{ ...metadata, ...patch }`, returns the result | |
| `updateDamaSource({ source_id, …, db? })` | `display_name`, `description`, `categories`, `update_interval`, `metadata` (whole), `statistics` | `name`, `type`, `auth_permissions`; a stored `statistics.auth` is kept whatever is sent |
| `mergeDamaSourceMetadata({ source_id, patch, unlessHas?, db? })` | the same merge; `unlessHas: 'columns'` writes only when the key is absent | |

The merge is a top-level merge on both databases (Postgres `||`; SQLite reads and writes through the caller's
connection). A key set to null is stored as null on both; SQLite's `json_patch`, which some data types used,
deleted it.

### Data types (dms-template `data-types/`) and the wcdb plugin

- About 60 raw writes in 33 files converted, with the transaction kept (`db: tx`). Sixteen files carried a copy
  of a read-merge-write helper (`mergeJsonColumn`); each copy now calls the host.
- `traffic_counts/TMAS/data_loaders/delete_source.js` (a CLI script) uses `deleteDamaSource`. **Behaviour change:**
  it now drops the view tables and refuses a source other views were built from; it used to delete the rows only.
- wcdb: `src/plugins/wcdb/host.js` holds the host its `register(host)` receives (manifest `api: ^1.2`).
- wcdb's six `music.*` tables are registered as DAMA sources (`music/sources.js`, run once per start after the
  schema): type `wcdb_music`, one view per table whose table is the existing `music.<table>`, columns from the
  catalog, no `public` grant. Nothing is moved or copied.
- `data-types/CLAUDE.md`: never write the metadata tables with SQL; the columns example uses the host.

Reading the metadata tables with SQL is unchanged and allowed. Writing a plugin's own data tables stays raw SQL.

## Checks (this machine)

| Check | Result |
|---|---|
| `test-dama-metadata-writes` (new, 8 tests), SQLite and Postgres in Docker | 8/8, 8/8 |
| dms-server `test-plugins`, `test-datatypes`, `test-datatype-auth`, `test-plugin-routes`, `test-plugin-rows` | all pass |
| All 21 data types register through the host | no errors |
| `data-types/run-tests.js` | 1076/1078 units; the 2 failures and 2 integration-script failures are the same as before this change (`pm3/run-pool` pool setting; hazard "child source carries no lineage"; transcom congestion shape ×2) |
| `acs5` unit test | its fake database matched the old SQL text; taught the host's statements, 20/20 |
| wcdb music registration, Postgres in Docker, run twice | 6 sources created, then 0; all private |

Not done: running any pipeline against real data, booting a production-shaped server with `DMS_EXTRA_DATATYPES`
and the installed wcdb release, or the music registration on the WCDB database (it runs on the next start of a
server that has the wcdb plugin and a readable LibreTime library).
