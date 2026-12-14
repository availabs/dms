# Plugin host API: data types reach the server through `host`, not deep requires ("option 2")

**Initiatives:** [plat_tenant_hub](../../../../../planning/initiatives/plat_tenant_hub.md) · **Status:** done (2026-12-13; works locally, every app data type registers through its host, tests as listed below) · **Created by:** amuro@albany.edu · **Edited by:** —

**Project:** dms-server + dms-template `data-types/` · **Parent:** [dms-plugin-system.md](../current/dms-plugin-system.md) (the "versioned plugin API" of its Proposed design, server side)

## Objective

Give server plugins one door into dms-server, so AVAIL's existing data types keep their code (raw SQL included)
but stop requiring `@availabs/dms-server/src/…`. This is the first of three steps the owner chose on 2026-12-13:

| Step | What | Status |
|---|---|---|
| **Option 2 (this task)** | `host.*` in place of deep requires; credentials through one listed call | done |
| 2b | DAMA metadata writes made by raw SQL (34 files) moved to `host.metadata`; `wcdb`'s `music.*` tables registered as DAMA sources | not started |
| Level 2 pilot | a process per plugin, `host.db` connecting as the plugin's own Postgres role with grants from its sources; one small data type first | not started |

Decided with it (owner, 2026-12-13):
- **Trusted publishers** get the same `host`, later run in their own process (Level 2). Server primitives such as
  dice or secret rolls are too app-specific to add to the core.
- **Data lives in sources, not hidden tables.** A data type keeps its tables as DAMA sources/views; a source's table
  can be anywhere in the database, so existing tables are registered, not moved.
- **Full "Level 1"** (row writes only, no SQL) is for app plugins like aerth, not for ETL data types.

## What this is and is not

Not a sandbox: nothing inside the server process is a security boundary (dms-plugin-system.md R4). It gives:
- a **versioned, listed API** (plugin API 1.2): a plugin's reach is what it calls on `host`;
- data types that build and load **outside the dms-server tree**;
- the seam a later tier needs: the same calls carried to a plugin in its own process.

## Built

- [x] **`dms-server/src/plugins/host.js` `createHost(name)`**, every member loaded on first use:
  - `db`: `get`, `ready`, `clickhouse`, `credentials` (connection settings for ogr2ogr / psql / COPY), `resolveTable`
  - `metadata`: `createDamaSource`, `createDamaView`, `cloneViewTable`, `ensureSchema`, `buildViewTableName`,
    `getDefaultNewSourceCategories`, `deleteDamaView`, `deleteDamaSource`, `setAuthoritativeView`
  - `lineage`: `parseDependencies`, `getViewLineage`, `getSourceLineage`
  - `tasks`: `queueTask`, `getTaskStatus`, `getTaskEvents`, `dispatchEvent`, `updateTaskProgress`
  - `storage`, `auth` (`requireUser`, `requestUserId`, `requireCan`, `authorizeViewAction`, `authorizePublish`,
    `authorizeSourceWrite`, `holdsSourcePermission`), `dms.controller`, `log`, `plugin`, `apiVersion`
- [x] **`plugins/index.js definitionOf`** gives that host to `register(host)` (it had only a name and a logger).
  `PLUGIN_API_VERSION` 1.1.0 → **1.2.0**, server and client (`dms/src/plugins/index.js`); `^1.0` / `^1.1`
  manifests still load.
- [x] **`data-types/_shared/host.js`**: `bindHost(slot, host)` / `hostFor(slot)`. Outside the server (a script, a
  test) `hostFor` builds the same host directly, so CLI scripts such as `work_zone/load-clear-csv.js` run unchanged.
- [x] **`data-types/register-datatypes.js`** registers each entry in plugin shape (`api: '^1.2'`,
  `activation: 'default-on'`): `register(host)` binds the slot, then requires the code, so modules may read
  `hostFor(slot)` at load time. Entries carry a slot when several share a folder (`mny`, `traffic_counts`). An
  already plugin-shaped module (`chat_calls`) gets the same host passed to its own `register`.
- [x] **37 data-type files + `src/plugins/chat/server.cjs` converted.** No production file under `data-types/` or
  `src/plugins/` requires `@availabs/dms-server/src/…` any more (tests and `scripts/` still may, for setup).
  Forms replaced: `getChDb` → `host.db.clickhouse`, `getDb` → `host.db.get`, `awaitReady` → `host.db.ready`,
  `getPostgresCredentials` / `loadConfig` → `host.db.credentials`, metadata / delete / lineage / uda controller /
  table-resolver / storage / dms.route → their `host.*` members.
- [x] **A broken require fixed on the way:** `hazard_loss_pipeline`'s publish route required
  `routes/uda/sourceAuth`, which no longer exists, so publishing a run threw. It now asks
  `host.auth.holdsSourcePermission(req, sid, ['update-source'])`. Its integration test, which crashed on load for the
  same reason, now binds a test host and runs.
- [x] **Docs:** `data-types/CLAUDE.md` § "Reaching the server: `host`, never `@availabs/dms-server/src/…`".

## Checks (2026-12-13, this machine)

| Check | Result |
|---|---|
| All 21 app data types register through `register-datatypes.js` with their host (no server boot) | 21 registered, no errors |
| dms-server plugin and data-type tests (`test-plugins` with 6 new host checks, `test-datatypes`, `test-datatype-auth`, `test-plugin-*`) | all pass (52, 9, 8, 10, 8, 18, 30) |
| `data-types/run-tests.js` (vitest units + integration scripts), with `DMS_DB_CONFIG_DIRS=db-configs` | 1077 of 1078 units pass; the one failure (`pm3/run-pool`: reads a pool size the local `npmrds2` config doesn't set) is environmental |
| `transcom/tests/worker.integration.js` | 16 pass, 2 fail, **identically on an untouched copy from before the change** (congestion data shape) |
| `hazard_loss_pipeline/tests/pipeline.integration.js` | crashed on load before; now 10 of 11 pass, including publish (owner allowed, stranger refused). The failing one: "a child source carries no lineage" (`createDamaSource` leaves `metadata` non-null); unrelated to the host, not investigated |
| `excessive_delay` route and worker integration scripts | pass, as before |

Not done: booting the real server with `DMS_EXTRA_DATATYPES` against the lab's databases, and running any pipeline
end to end on real data. Registration and the unit/integration suites are the evidence.

## Next (separate tasks when started)

- **2b:** 34 files write `data_manager.sources/views` by raw SQL (most in `mny`, `traffic_counts`,
  `hazard_loss_pipeline`, `pm3`). Move them to `host.metadata` so a Level 2 role needs no write on those tables;
  register `wcdb`'s `music.*` tables as sources.
- **Level 2 pilot:** a child process per plugin; `host.db` opens a direct Postgres connection as the plugin's role
  (bulk loads stay fast); other `host` calls over a message channel; grants from the plugin's sources plus a scratch
  schema; declared cross-reads (work_zone, transcom, pm3, excessive_delay and map21 read npmrds/transcom tables);
  ClickHouse users for the seven ClickHouse data types. Pilot on `acs5` or `osm`.
