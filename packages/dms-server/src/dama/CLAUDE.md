# DAMA — Data Manager subsystem

DAMA is the dms-server subsystem that owns **external datasets** — Postgres-backed sources, views, per-view physical tables, the long-running task queue that builds them, and the dataType plugin system that lets app code register custom workers and routes.

DMS content (sites, patterns, pages) lives in `data_items`. DAMA content (datasets) lives in `data_manager.sources` / `data_manager.views` with row data routed to per-view physical tables in `gis_datasets.*`. The two systems share the same dms-server process, the same auth, the same Falcor router — but the schemas are separate and a pgEnv is configured for one role at a time (`role: "dama"` vs `role: "dms"`).

---

## Directory layout

```
src/dama/
├── datatypes/         # plugin registry: registerDatatype, mountDatatypeRoutes
│   ├── index.js       # the registry itself
│   └── pmtiles.js     # built-in datatype (always loaded)
├── tasks/             # database-backed task queue (replaces pg-boss)
│   ├── index.js       # queueTask, registerHandler, polling loop
│   ├── host-id.js     # host-isolation: one server only runs its own tasks
│   └── worker-runner.js
├── lineage.js         # view lineage reads (view_dependencies + metadata.produced_by)
├── rules/             # source rules: table rules installed on every view's table (see below)
├── delete.js          # deleteDamaView / deleteDamaSource: drops tables, refuses broken lineage
├── upload/            # file upload + ETL pipeline (CSV, GIS, internal_table)
│   ├── index.js       # mountUploadRoutes
│   ├── metadata.js    # createDamaSource, createDamaView, ensureSchema
│   ├── routes.js      # /dama-admin/:pgEnv/{upload,publish,...}
│   ├── workers/       # csv-publish, gis-publish, internal-table-publish
│   └── analyze*.js    # column-type inference, header analysis
├── tiles/             # /dama-admin/:pgEnv/tiles/:viewId/:z/:x/:y/t.pbf
│   └── tiles.rest.js
└── storage/           # local FS / S3 backend for uploaded files
    ├── index.js
    ├── local.js
    └── s3.js
```

---

## Core data model

### `data_manager.sources`

One row per logical dataset (e.g. "FEMA NFIP Claims", "WCDB FM Now Playing"). Columns of note:

| Column | Type | Used for |
|---|---|---|
| `source_id` | SERIAL PK | All references |
| `name` | TEXT UNIQUE | Display name. Auto-suffixed `_2`, `_3`, … on collision (see `metadata.js#createDamaSource`). |
| `type` | TEXT | DataType identifier — matches the plugin name registered via `registerDatatype` (e.g. `now_playing_stream`, `fima_nfip_claims_v2_enhanced`, `csv_dataset`). The client-side `damaDataTypes[type]` is keyed on this. |
| `categories` | JSONB | `[[<top>, <sub>]]` for grouping in the UI. |
| `metadata` | JSONB | **Cross-DAMA contract** — see "metadata.columns contract" below. `metadata.isEditable` says whether the source's rows can be edited, the same flag an internal source carries at `data.metadata.isEditable`: `createDamaSource` writes `false` unless the caller passes a value, an author turns it on from the admin page (needs a primary key), and a source with no value or no metadata reads as not editable. **Who may write the rows** (`uda.data.create/edit/delete`, `routes/uda/rowWriteAuth.js`): `edit-source-data` on the source (or `<app> Admin`); refused otherwise under `DMS_AUTH_MODE=enforce`. `metadata.rowOwnership = { column, columns? }` adds row owners: a user whose auth id is in the row's `column` may **edit** that row's `columns` (all but the PK and `column` when absent), never create or delete. It is server-owned, kept on a generic metadata write, and set only by `uda.sources.rowOwnership.set` (`edit-source-permissions`). See `planning/tasks/current/external-source-row-ownership.md`. |
| `statistics` | JSONB | Per-source state: auth grants (`auth: { users: { [user_id]: '10' }, groups: {} }`), plus plugin-specific keys (e.g. `webhook_secret`, `acr_project_id`, `backfill: { … }`). |
| `user_id` | INT | Creator. |

### `data_manager.views`

One row per **versioned snapshot** of a source. Most plugins create exactly one view per source on provision; CSV/GIS upload creates a new view per re-upload.

| Column | Type | Used for |
|---|---|---|
| `view_id` | SERIAL PK | |
| `source_id` | INT FK → sources | |
| `table_schema` | TEXT | Default `gis_datasets` (settable for ClickHouse routing — see below). |
| `table_name` | TEXT | Default `s{source_id}_v{view_id}_{source_name_slug}` (e.g. `s42_v17_traffic_counts`). The slug is `nameToSlug(source.name)` truncated to 40 chars to keep the full identifier under Postgres's 63-char limit. Falls back to `s{source_id}_v{view_id}` when the source has no name. Existing tables created before this convention keep their original names — this only affects views created from now on. |
| `data_table` | TEXT | Convenience: `{schema}.{name}`. |
| `metadata` | JSONB | Per-view: tile config, `schema` tag, etc. **Distinct from the source's metadata** — view metadata is per-snapshot (e.g. tile sources change between uploads), source metadata is the contract. |
| `etl_context_id` | INT | **DEPRECATED — do not write.** Legacy pointer into `data_manager.etl_contexts`, which nothing writes anymore. Record the producing task as `metadata.task_id` instead. (Not to be confused with the `{ etl_context_id, source_id }` *route response* field, which is live and IS the task id — see "Response contract".) |
| `view_dependencies` | INT[] | The exact view_ids this view was built from. `createDamaView` refuses ids that don't exist. |

**Lineage lives on views** (`lineage.js`). A source is only metadata about its views: two views of
one source can be built from entirely different sources (DLS 858's views 1647 and 2398 share 2 of 6
input sources). So a pipeline records `view_dependencies`, plus `metadata.produced_by = {view_id,
output, stage}` naming the parent's **run view**, on every output view. A run view's outputs, and
any source-level "inputs" or "products", are derived on read (`getViewLineage`,
`getSourceLineage`, Falcor `views.byId[id].lineage` / `sources.byId[id].lineage`) and never
stored on a source.

### Per-view physical tables

Each view has its own physical table at `{table_schema}.{table_name}`. The schema is whatever the producing worker decided — DAMA doesn't constrain it.

For DAMA's column-aware UI to work against a view, the **source's** `metadata.columns` must accurately describe the columns the view's table actually has.

#### ⚠ One schema per source — ALL views of a source must have exactly the same columns

`metadata.columns` is a property of the SOURCE, so one list describes every view. This is a hard
constraint, and the consequence is the part worth internalising:

**Changing a dataType's column structure requires a NEW SOURCE** — not a new view, not an `ALTER`.
There is nowhere else for the new column list to live. Two views of one source with different columns
is a broken source, not a versioned one: the column-aware surfaces apply the source's list to
whichever view is bound, so a mismatch renders columns empty or drops them **silently, with no error**.

Put the other way round: **a source is the unit of schema; a view is the unit of vintage.** Reruns,
per-year snapshots and republished versions are views. Anything that adds, removes or renames a column
is a source.

This was previously a parenthetical here and was read past — hence the promotion.

### `data_manager.tasks` and `data_manager.task_events`

The task queue. See "Tasks" below.

---

## metadata.columns contract

This is the single most important thing for any new dataType plugin. **Whenever you create a per-view table, you must also write a column descriptor list to the source's `metadata.columns`.** Without it, DataWrapper, the built-in Table page, the column-aware filter UI, and any downstream UDA-driven page section have no idea what the table looks like and silently render nothing useful.

### Shape

```js
metadata.columns = [
  { name: 'received_at',   display_name: 'Received At',   type: 'TIMESTAMPTZ', desc: null },
  { name: 'title',         display_name: 'Title',         type: 'TEXT',        desc: null },
  { name: 'score',         display_name: 'Score',         type: 'INTEGER',     desc: 'ACR confidence (0-100)' },
  { name: 'raw',           display_name: 'Raw',           type: 'JSONB',       desc: 'Full untouched ACR payload' },
  // …
];
```

| Field | Required | Notes |
|---|---|---|
| `name` | yes | Must match the physical column name. |
| `display_name` | yes | Header text in the Table page; falls back to `name` if missing but always set it. |
| `type` | yes | Bare Postgres type (`TEXT`, `TIMESTAMPTZ`, `INTEGER`, `JSONB`, etc.). No constraints (`NOT NULL`, `PRIMARY KEY`) — those go in the CREATE TABLE, not here. |
| `desc` | optional | Tooltip / metadata-page description. |

### How to write it

JSONB merge so future writes don't clobber other top-level metadata keys (e.g. tile config that the worker sets later):

```js
await db.query(
  `UPDATE data_manager.sources
   SET metadata = COALESCE(metadata, '{}'::jsonb) || $1::jsonb
   WHERE source_id = $2 AND (metadata IS NULL OR NOT (metadata ? 'columns'))`,
  [JSON.stringify({ columns, schema: 'my_schema_tag_v1' }), source_id]
);
```

The `AND … NOT (metadata ? 'columns')` guard means a re-run of provisioning won't clobber a hand-edited column list. Drop it if you want re-runs to be authoritative.

### Curated default vs. all columns

Plugins that have many columns (e.g. now_playing's ~50) typically write a **curated default** to `metadata.columns` — the 10-20 worth surfacing in the Table page — and keep a `JSONB raw` column for the full payload. The physical table still has every column; `metadata.columns` only controls what's visible by default. See `src/plugins/now_playing/schema.js` for a worked example with `COLUMN_METADATA` (curated) and `ALL_COLUMN_METADATA` (full).

### Reference implementations

- `dama/upload/workers/csv-publish.js#L137-L154` — CSV inference path (columns derived from the inferred `tableDescriptor`).
- `dama/upload/workers/gis-publish.js#L253-L267` — GIS path (columns from ogr2ogr's reported types).
- `src/plugins/now_playing/routes.js#POST /streams` — fixed schema written at provision (no inference needed).

---

## Plugin system (`datatypes/`)

External plugins get loaded at boot via `DMS_EXTRA_DATATYPES` (an env var pointing at a CommonJS bootstrap module). The bootstrap calls `registerDatatype(name, definition)` for each plugin.

### Plugin definition shape

```js
{
  workers: {
    'my_plugin/publish': async (ctx) => { /* ... */ },
  },
  routes: (router, helpers) => {
    router.post('/publish', async (req, res) => { /* ... */ });
  },
}
```

A definition can also carry `schedulables` (cron-scheduled runs, see `data-types/CLAUDE.md`),
`rules` (source-rule templates, see "Source rules" below), `longRoutes` (`['POST /path']`: routes that run past the
server's 30 s request timeout; the core names none itself) and `start(helpers)` / `stop()` (the data type's own
background work, e.g. a warm-load: `start` runs once every route is mounted).

**As a plugin** (`planning/tasks/current/dms-plugin-system.md`): the module may instead export
`{ name, version, api, activation, register(host) }`, where `register` returns the definition above
(`src/plugins/index.js` `definitionOf`; dms-template's `src/plugins/now_playing` is the first). Its `package.json` carries the manifest
under a `dms` key (`validateManifest`).

### Mount path

`registerDatatype('my_plugin', def)` → routes mount at `/dama-admin/:pgEnv/my_plugin/*`. The `:pgEnv` segment is mandatory and is what callers (admin UI, plugin pages) use to pick which DAMA database to operate on.

Every plugin router gets `writeGate` (`datatypes/auth.js`) in front of it: a write (anything but GET / HEAD /
OPTIONS) needs a signed-in user unless the plugin lists the route in `openRoutes: ['POST /path/:id']`.
`enforce` refuses an anonymous write (401); `log` lets it through with one `would-deny route` line. The route then checks its own permission with the helpers below.
`registerDatatype(name, def, { authMode: 'enforce' })` runs that data type's whole router under `enforce`
whatever `DMS_AUTH_MODE` says (an `AsyncLocalStorage` scope, `routes/auth/settings.js withEnforcedAuth`, so the
helpers' own checks bite too). Plugins installed at run time get it; compiled-in data types follow the server's mode.

Forked workers and the spawned tools (`ogr2ogr`, `zip`, `tippecanoe`) get `tasks/worker-env.js workerEnv()`: an
allow-list (process basics, `DMS_`, `DAMA_`, `AWS_`, `PG`, `GDAL_`/`PROJ_`/`CPL_`/`OGR_`, `LC_`) minus the server's
signing secrets, never `{ ...process.env }`. A worker needing another variable names it (`declared`).

### Worker `ctx`

Passed to every worker handler:

| Field | Type | Notes |
|---|---|---|
| `task` | row from `tasks` | `task.task_id`, `task.descriptor` (whatever was in `queueTask`), `task.source_id`. |
| `pgEnv` | string | DB env name. |
| `db` | adapter | `db.query(sql, params)`. `db.type === 'postgres' \| 'sqlite'`. |
| `dispatchEvent` | fn | `(type, message, payload?) => Promise`. Writes to `task_events`. Type strings double as the polling key — keep the legacy `<datatype>:<EVENT>` format if a client is already polling. |
| `updateProgress` | fn | `(progress: 0..1) => Promise`. Drives the UI progress bar. |

### Route `helpers`

Passed to every `routes` registration:

| Helper | Signature | Purpose |
|---|---|---|
| `queueTask(descriptor, pgEnv)` | `→ Promise<taskId>` | Enqueue a task. `descriptor.workerPath` is the only required field; everything else surfaces as `ctx.task.descriptor.*` in the worker. |
| `getTaskStatus(taskId, pgEnv)` | `→ Promise<row>` | |
| `getTaskEvents(taskId, pgEnv, sinceEventId?)` | `→ Promise<rows>` | |
| `dispatchEvent(taskId, type, message, payload?, pgEnv)` | `→ Promise` | Out-of-band event from a route (rare). |
| `createDamaSource(values, pgEnv)` | `→ Promise<sourceRow>` | Inserts into `data_manager.sources`; auto-suffixes on name collision. Sets default `auth` grant if `user_id` is provided. Adds `isEditable: false` to `metadata` when the caller set none, so a new source's metadata is never NULL. |
| `createDamaView(values, pgEnv)` | `→ Promise<viewRow>` | Inserts a view, auto-derives `table_schema = 'gis_datasets'` and `table_name = 's{source_id}_v{view_id}'`. Override after the fact via UPDATE if you need different naming. |
| `ensureSchema(db, schemaName)` | `→ Promise` | `CREATE SCHEMA IF NOT EXISTS` on Postgres; no-op on SQLite. |
| `deleteDamaView(pgEnv, viewIds, {cascade, db, authorize})` | `→ Promise<result>` | Delete views and drop their tables; see "Deleting" below. |
| `getViewLineage(pgEnv, viewIds)` / `getSourceLineage(pgEnv, sourceIds)` | `→ Promise<Map>` | Derived lineage reads (`lineage.js`). |
| `authorizePublish(req, res, sourceId)` | `→ Promise<caller \| null>` | For a route that creates a source or adds a version: no `sourceId` → `create-source` on the named datasets pattern; a `sourceId` → `create-view` or `update-source` on it. `caller.id` is the owner (null for an anonymous call `log` let through). Follows `DMS_AUTH_MODE` as for a route that was open (`requireCan({ open: true })`). |
| `authorizeSourceWrite(req, res, {sourceId, viewId}, perms)` | `→ Promise<caller \| null>` | `perms` on an existing source, or on the view's own source when `viewId` is given. With neither, only `enforce` refuses. Same mode rules. |
| `requireUser(req, res)` | `→ user \| null` | Answers 401 and returns null when nobody is signed in. |
| `requireCan(req, res, { source \| view \| env \| pattern, verb, fields?, app?, open? })` | `→ Promise<user \| null>` | Answers 401/403 unless the user may do `verb` (one verb or any of a list) to the subject: a source or view by id on `req.params.pgEnv` (or `env`) — judged on the pgEnv's own row, under the `:dmsenv` row of the site the request names (`?dms_app=` / `X-DMS-App`; `dama/pgEnv.js`), the env itself (`env: true` — `create-source` is asked of the site's `:dmsenv` row for the pgEnv), or a pattern row (`pattern: { app, id }`). One guard for every subject; `routes/auth/index.js`. |
| `authorizeViewAction(req, res, viewId, perms, bodySourceId)` | `→ Promise<{user, sourceId} \| null>` | Same, judged on the source the **view** belongs to (not the body's `source_id`); for routes that act on a view's files (downloads, PM tiles). |
| `requestUserId(req)` | `→ id \| null` | The caller's id, from the token. Use it instead of a body `user_id`. |
| `holdsSourcePermission(req, sourceId, perms)` | `→ Promise<boolean>` | Whether the caller holds one of `perms` on the source, **without answering the request**: for what a reply carries (a secret only an editor sees). Judged as reads are (`DMS_AUTH_MODE`). |
| `getDb(pgEnv)` | `→ adapter` | Direct DB handle. |
| `loadConfig(pgEnv)` | `→ config` | The raw db config JSON. |
| `storage` | `{ write, read, getUrl }` | Local FS or S3 abstraction. |

`createDamaSource` and `createDamaView` also take `values.db` (run on a `withTransaction` `tx`).
`createDamaSource` takes `authPermissionsFrom: sourceId` (copy a parent's permissions).
`createDamaView` takes `produced_by` (validated, stored at `metadata.produced_by`).

### Response contract

Routes that queue a task **must** return `{ etl_context_id, source_id }`. `etl_context_id === task_id` — the legacy admin-UI poll loop hits `/dama-admin/:pgEnv/events/query?etl_context_id=…` and that path still works.

---

## Reads (`DMS_AUTH_MODE`)

> **2026-11-03 — nine auth flags became one.** `DMS_AUTH_MODE` (`log` | `enforce`) chooses what a
> refusal does, and it is the only one left. The per-surface flags this file used to name —
> `DMS_READ_AUTH_MODE`, `DMS_SOURCE_AUTH_MODE`, `DMS_DATA_AUTH_MODE`, `DMS_UDA_GATE`,
> `DMS_WRITE_GATE` — are gone, and so is the `legacy` value (`log` already refuses nothing, and
> says what it would have refused). Enforcement is now all surfaces or none. `DMS_AUTH_IMPL`
> (`kind` | `row`) survived until 2026-11-04, when row auth was deleted and left nothing to choose
> between. See `src/routes/auth/settings.js`.

Reads of a source (the catalog, source and view rows, data rows, color domains, vector tiles) are judged by
`routes/auth` (`canRead` → `authorize({ verb: 'read' })`) under the source rule the env format declares
(`dmsEnv.format.js` `rules.source.ops.read`): a source whose own grants name no one is readable by
anyone (a source is narrowed only by something on the source — `reach: { inherit: false }` in its
`auth_permissions` narrows it to its own grantees; `view: false` is the older spelling, still read the
same way and never migrated); otherwise `view-source`, or any source permission that implies reading it, on the
source's effective grants: its own, spread over its env's. An external source is judged FROM THE PGENV:
its own grants are `data_manager.sources.auth_permissions`, and the grants above it are the `:dmsenv` row
of the site the request names (`dms_app=<app>`, added to every request by `tagFalcorRequests`) whose
`data.pgEnv` is the pgEnv. The auth layer builds the source's (or view's) row in memory, parented to that
env row (`routes/auth/owners.js snapshotFor`, `dama/pgEnv.js`); nothing is stored in DMS for a pgEnv's
sources or views. A request naming no site is REFUSED (`no site named`), and so is one from a site with
no env row for the pgEnv (`not attached`; `scripts/attach-pgenv.js` creates the row). `${app} Admin` of
the requesting site always reads, unless the source or its env says `reach: { override: false }`.
A source (or env) whose reach is limited is judged on its grants alone and enforced under every mode;
see `documentation/admin-permissions.md` "Reach" (planning/tasks/current/auth-reach.md). A datasets pattern lends nothing of its own: its grants were swept onto
the env row it points at (`scripts/sweep-datasets-grants.js`, rule 2).

**A pgEnv source's grants are the pgEnv's, shared by every app on it** (owner, 2026-11-12). `uda.sources.update`
and the `sources.byId` set write `auth_permissions` to the column like any other key, and the write drops
the auth layer's cache of that pgEnv, so it is read at once on the same server (another server reads it
within 30 s). A plugin that writes `data_manager` by direct SQL needs nothing after it. From 2026-11-05 to
2026-11-12 every source and view was instead mirrored as a DMS row per site (`dama/mirror.js`, deleted):
`scripts/retire-pgenv-mirror.js` removes the rows that left behind
(`planning/tasks/current/pgenv-auth-without-mirror-rows.md`).

**The catalog.** `uda[app+<pattern>].sources` (`getSiteSources`) returns the pattern's internal sources;
a pgEnv's sources are listed from the pgEnv (`uda[<pgEnv>].sources`), which the client's datasets list
reads beside the internal env.

- `log` (default): nothing refused; each read `enforce` would refuse is logged once per user / source / kind
  per ten minutes as `[auth] would-deny read …`. Secret keys in `statistics` (`*_secret`, `*_token`) are
  already left out for readers without `update-source`.
- `enforce`: a refused read answers null / 0 / an empty catalog entry (never an error), the catalog lists
  only readable sources, and `auth_permissions` is trimmed to the caller's own entries for anyone without
  `edit-source-permissions` / `update-source`.

**New sources are private by default** (creator `*`, `public: []`), so a public page charting one goes blank
under `enforce` unless the source grants `public: ['view-source']`. Read a site's would-deny log before
switching it to `enforce`. Grants are cached per app and per pgEnv for 30 s.

**Vector tiles are exempt from `enforce`**: they stay at `log` (`mode: 'log'` in `tiles.rest.js`), so would-denies
still log as kind `read tiles` but no tile is refused. MapLibre fetches tiles without the token, so enforcing would
judge every map viewer anonymous and blank editors' maps of private sources. The cost: anyone who knows a view
id can read a private source's geometry and any `cols=` through its tiles. To move tiles under `enforce` later,
send identity with tile requests (a short-lived token added in `AvlMap`'s `transformRequest`, all map screens
go through it) and drop the `mode: 'log'`.

## Tasks

`dama/tasks/` is a Postgres-backed task queue. The polling loop runs per-pgEnv (default 5s, override with `DAMA_TASK_POLL_INTERVAL`).

### Lifecycle

1. Route calls `helpers.queueTask({ workerPath, sourceId?, ...descriptor }, pgEnv)`. Inserts a row in `data_manager.tasks` with `status='queued'`, `host_id=<this server>`.
2. Polling loop sees the queued task, runs `UPDATE … SET status='running' … RETURNING …` (row-level locking, no double-claim).
3. Worker runs (`handlers[workerPath](ctx)`) and either resolves with a result (saved to `tasks.result`, `status='done'`) or throws (`status='failed'`, error message saved).
4. Throughout, the worker calls `dispatchEvent` and `updateProgress` to write to `task_events` for client-side polling.

### Host isolation

Every task row carries `host_id`. The polling loop only claims tasks whose `host_id` matches this server's. So if you have two dms-server instances pointing at the same DAMA pgEnv, each only runs the tasks it queued — safe even before adding a load-balancer-aware queue.

### When to use a worker vs. a synchronous route

Use a worker when the operation:
- Takes longer than ~5s,
- Needs progress reporting,
- Should survive a brief client disconnect,
- Or pages through external APIs (e.g. backfills).

Use a synchronous route when the operation is sub-second and the response IS the result (e.g. `now_playing/streams/:id` admin info, webhook ingest).

---

## ClickHouse auxiliary storage (DAMA only)

A DAMA pgEnv config can carry an optional `clickhouse: { ... }` sub-object. When a view's `table_schema` starts with `clickhouse.` (e.g. `clickhouse.npmrds_raw`), DAMA's read path swaps the adapter to a ClickHouse client; the meta lookup (sources, views) still goes to PostgreSQL.

Scope:
- ClickHouse is **read-only auxiliary storage for view rows**. Source/view metadata always lives in PostgreSQL.
- DMS content (`dms.data_items`, split tables) never lives on ClickHouse.
- Write paths aren't implemented — ClickHouse views are populated by out-of-band ingestion.

See `dms-server/CLAUDE.md#ClickHouse auxiliary storage` for config shape.

---

## Deleting views and sources (`delete.js`)

There is one Delete, and it drops tables (owner decision 2026-10-02). The old keep-tables "soft"
delete left 1.3 TB of orphan tables on hazmit_dama. The recoverable path is the **Archive**
lifecycle category, which deletes nothing.

- `deleteDamaView` / Falcor `uda.views.delete [env, viewId, {cascade}]`, and `deleteDamaSource` /
  `uda.sources.delete [env, sourceId, {cascade}]` (`hardDelete` is an alias).
- **Refused:**
  - while a view outside the delete lists a member in `view_dependencies` (`has_dependents`);
  - while a member is its source's authoritative view (`authoritative`; skipped when the whole
    source goes);
  - while a run view has outputs, unless `cascade`, which deletes those too (`has_outputs`).
- **Drops by `pg_class.relkind`** (TABLE, VIEW, materialized view, foreign table), never with
  CASCADE, so a Postgres object that still depends on the table stops the delete. A table another
  surviving view also names is kept.
- **Postgres drops and row deletes share one transaction.** ClickHouse tables and storage files go
  after the commit; their failures come back as warnings.
- **The Falcor calls need a signed-in user** with `delete-source` on every source the delete touches.

## Source rules (`rules/`)

Table rules an author attaches to a DAMA source on the datasets **Rules** page
(`/<datasets>/source/:id/rules`, linked from the Admin page). The server installs each rule on
**every** table behind the source, as a trigger or column default. Task:
`planning/tasks/current/datasets-source-rules.md`.

- **Core rules:**
  - `auto_number`: an identity default on an integer ID column, with the sequence set past
    `max(id)`. Removing it keeps the default.
  - `point_from_lat_lon`: a `BEFORE INSERT OR UPDATE OF <lat>, <lon>` trigger that rebuilds the
    geometry column. It handles POINT, MULTIPOINT and GEOMETRY columns of any SRID, with optional
    bounds. Out-of-range coordinates fail the write with SQLSTATE `check_violation`.
- **Stored** at `data_manager.sources.metadata.rules` = `[{ id, key, params, addedBy, addedAt }]`.
  Only `setSourceRule` writes it. `updateSource` keeps the stored value on a generic metadata
  write (`SERVER_OWNED_METADATA_KEYS`, with `authority`).
- **Status is read from the catalog** (`pg_trigger`, `information_schema`), never from metadata,
  so a hand-dropped trigger or a version without the rules shows as `missing`.
- **Routes:**
  - `uda[env].sources.byId[id].rulesInfo` (GET): what can be attached, what is, per-table status,
    and the newest table's columns.
  - `uda.sources.setRule` `[env, sourceId, {id, params, replaceKey?} | {id, key}, enable]` (CALL).
  - `uda.sources.backfillRule` `[env, sourceId, key]` (CALL).
  - Both calls need `update-source`, and report their outcome as a value at
    `sources.byId[id].rulesCall = {ok, error}` instead of throwing. The falcor HTTP client turns a
    500's JSON body into `new Error(<object>)`, so a thrown message reaches the page as
    `"[object Object]"`.
- **One transaction.** `setSourceRule` locks the source row (`FOR UPDATE`), validates every
  table, then runs all the DDL and the metadata write in one `withTransaction`.
- **Versions.** `ensureSourceRules(db, viewId)` installs whatever a table is missing. It runs at
  the end of `gis-publish` / `csv-publish` (reported in the FINAL event, never fatal) and on the
  external write path (`resolveEditableTable`, cached per process), which covers plugins and
  duplicated views.
- **Writing a rule** (core in `rules/`, or an app's through `registerDatatype({ rules })`): the
  spec contract is the header of `rules/registry.js`. The safety rule: a template may put only
  identifiers that passed `quoteIdent` (plain identifiers only) and numbers that passed
  `sqlNumber` into SQL text. Never interpolate a string param.
- **Tests:** `npm run test:pg:source-rules`, against PostGIS (`DMS_TEST_PG_IMAGE`).

`gis-publish` creates `ogc_fid` as `INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY`.
Before 2026-10-16 it was a plain `INTEGER PRIMARY KEY`, so every add-a-row on an editable GIS
source failed its NOT NULL. Those older tables get the `auto_number` rule.

## Common pitfalls

- **"relation `data_manager.sources` does not exist"** on a brand-new pgEnv — the config is missing `"type": "postgres"` (or has it set wrong), so `initDama` never ran. See `dms-server/CLAUDE.md#Database Configs`. The strict config loader now throws at load time when `type` or `role` is missing.
- **"webhook URL points at localhost"** on the create page — `DMS_PUBLIC_URL` isn't set in the deploy env. Without it, the server falls back to `http://localhost:${PORT}` which external services can't reach.
- **Forgetting to write `metadata.columns`** — the per-view table gets created and rows insert fine, but the Table page renders an empty grid and DataWrapper-driven sections show "no columns." The CSV/GIS workers handle this for you; custom dataType plugins must do it explicitly.
- **`table_schema` mismatch** — `createDamaView` sets `table_schema='gis_datasets'` by default. If your worker writes the table somewhere else, UPDATE the view row before relying on `data_table` downstream.
- **Mixing source `metadata` and view `metadata`** — they're both JSONB but different. Source metadata is the schema (columns); view metadata is per-snapshot (tile sources, dependencies, schema-version tag).
- **JSONB array stringification** — `node-postgres` serializes JS arrays as PG array literals (`'{{"x"}}'`), which doesn't cast to JSONB. Always `JSON.stringify(value)` before passing into a `$N::jsonb` slot. `metadata.js` already does this for the canonical fields.
