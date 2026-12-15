# Observability E1: the telemetry foundation (schema, buffered writer, retention, off switch, backup exclusion)

**Initiatives:** [plat_observability](../../../../../planning/initiatives/plat_observability.md) · **Status:** built · **Release:** review — owner review and commit; deploy dms-server; ssangdod adds the garage dump exclusion (D5) · **Created by:** ssangdod@albany.edu · **Edited by:** —

**Project:** DMS library (dms-server) + deploy · **Topic:** dms-server · **Started:** 2026-12-15

## Objective

Build the shared base that every later observability task (E2–E6, B1–B7) writes through, so none of them has to solve storage, batching, retention or backups again:

1. a `telemetry` schema in the DMS database (D1), with an SQLite equivalent;
2. a buffered in-process writer: record in memory in O(1), write once a minute, never await on a request;
3. retention and rollup jobs that apply D2's periods;
4. an off switch and bounded memory;
5. the writer's own health, recorded in a table and readable by the AVAIL group, which also proves the budget;
6. telemetry data kept out of the nightly backups and the preview-stack seeds (D5: ssangdod);
7. a realistic test rig: a site restored from garage's backup, which E2+ reuse for their budget checks.

E1 adds no metric anyone asked for. E2 (server health) is the first real user of it.

Design source: [observability-design.md](./observability-design.md) (T0). Decisions that bind this task: D1 `telemetry` schema · D2 retention as drafted · D4 budgets (server ≤ 0.1 ms p99 added per request, flush ≤ 50 ms per minute) · D5 the backup change is ssangdod's · §5 test on real data, in multi-tenant, SSR and sync modes.

## Scope

**In:**
- `sql/dms/telemetry.sql` + `telemetry.sqlite.sql`: the schema and the writer's own table. Each later task adds its own table to these files.
- `src/telemetry/`: the writer (counters, histograms, appended rows), the job runner (retention, rollup), the off switch, writer stats, and the AVAIL-only status route.
- Wiring in `src/db/index.js` (init) and `src/index.js` (activate, route, flush on shutdown).
- Purging an app's telemetry when its tenant is deleted (`routes/tenants/delete.js`).
- The backup exclusion: the garage nightly dump and `deploy/stacks.mjs`.
- Tests on SQLite and on Postgres (`tests/postgres-docker.js`), plus a micro-benchmark for the budget.
- Documentation: `documentation/telemetry.md` (how to add a table and a metric), and a row in `documentation/extension-points.md` if plugins may record.

**Out:**
- Any request, process, database, error or event metric (E2–E5).
- Reading or charting the data, beyond the writer's own status (E6).
- Exporting anywhere (B6).
- The client: E1 changes nothing in the browser.

## Current State

- **The pattern to copy:** `src/access-log/index.js`. `record()` counts into a `Map` keyed by the row's identity and never throws. A timer (`unref`'d) flushes every 60 s as chunked multi-row upserts of 200 rows. `MAX_PENDING` (20,000 keys) forces an early flush. A failed flush merges its batch back for the next try. Old rows are pruned at most once a day, on a flush. `DMS_ACCESS_LOG=off` turns it off. Writes start only after `registerAccessLogRoutes` runs (`active`), so a script or test that loads a guard never opens the DMS db: the local fallback config `dms-sqlite` can point at production.
- **The tables:** created by `sql/dms/change_log.sql` (Postgres: `dms.access_log`) and `change_log.sqlite.sql` (SQLite: plain `access_log`; SQLite has no schemas). Added to old databases by `migrate_dms_core*.sql`, which `src/db/index.js` runs on every boot for the `dms` role (`runMigrationFile`; it skips `ADD COLUMN`s that already exist on SQLite).
- **Server wiring:** `src/index.js` registers the analytics collector before the hosted sites (line ~71), the JWT middleware at ~183, and the access-log route right after it (~186). There's no SIGTERM handler in `src/index.js`, so a deploy's restart loses whatever access-log counted since the last flush.
- **Multi-tenant:** a hub's tenants share one DMS database. Per-app content is in `dms_<app>` schemas, and the shared logs in `dms.*` carry an `app` column. `routes/tenants/delete.js` deletes a tenant's rows from `dms.change_log` and `dms.page_visits` and drops `dms_<app>`, but keeps `dms.access_log` and `dms.tasks` as an audit record.
- **Backups:** the nightly production dumps are full `pg_dump -Fc` of the content and auth databases, run on garage; the command is not in this repo. `deploy/stacks.mjs:264` `SKIP_DATA` skips the data of five `dms` tables when seeding preview stacks. Its filter (line 324) matches `TABLE DATA dms <name>` lines in the archive's table of contents, so it only covers the `dms` schema.
- **Tests:** plain `npm test` runs `tests/test-sqlite.js`, which per memory can reach production. Run single files (`node tests/test-…js`) with `NODE_OPTIONS="--require ./tests/no-remote-dms.js"`, and Postgres tests via `node tests/postgres-docker.js run tests/…`.

## Proposed Changes

### 1. Schema

Postgres, in the DMS database:

```sql
CREATE SCHEMA IF NOT EXISTS telemetry;

-- The writer's own health: one row per process per minute
CREATE TABLE IF NOT EXISTS telemetry.writer_stats (
  minute       TIMESTAMPTZ NOT NULL,   -- start of the minute
  host         TEXT        NOT NULL,   -- os.hostname()
  pid          INTEGER     NOT NULL,
  recorded     BIGINT      NOT NULL,   -- record() calls this minute
  keys         INTEGER     NOT NULL,   -- distinct keys held at flush
  rows_written INTEGER     NOT NULL,
  dropped      BIGINT      NOT NULL,   -- over the key cap, or lost after a failed retry
  flush_ms     REAL        NOT NULL,   -- wall time of the flush
  max_block_ms REAL        NOT NULL,   -- the longest synchronous slice of the flush
  record_p99_us REAL,                  -- sampled cost of record()
  PRIMARY KEY (minute, host, pid)
);
```

SQLite gets the same tables with a `telemetry_` prefix (`telemetry_writer_stats`), TEXT timestamps and JSON text where Postgres uses arrays. One `tableName(db, name)` helper hides the difference, as `access-log`'s `tableOf` does.

New file pair `sql/dms/telemetry.sql` / `telemetry.sqlite.sql`, run by a new `initTelemetry()` in `src/db/index.js` for the `dms` role, after `initDmsTasks` and before the migrations. Everything uses `IF NOT EXISTS`, so it's idempotent and an old database picks it up on the next boot.

Conventions every later table follows (written down in `documentation/telemetry.md`):
- An `app` column on everything an app's report may show (`''` = not attributable, as in `access_log`).
- A time column named `minute` for aggregates (or `ts` for appended rows), with an index on `(app, minute)` or `(app, ts)`.
- No foreign keys, no triggers, nothing that the sync or `change_log` code touches.
- OpenTelemetry names for metrics (`http.server.request.duration` → table `http_metrics`, columns noted in the doc).

### 2. The writer (`src/telemetry/index.js`)

API, for E2–E5:

```js
const telemetry = require('../telemetry');

// Aggregated: one row per key per minute per process. Measures are summed; a histogram's buckets are added.
telemetry.count('http_metrics', { app, method, route, status_class }, { requests: 1, errors: 0 });
telemetry.observe('http_metrics', { app, method, route, status_class }, 'duration', ms);   // fixed buckets
// Appended: one row each (errors' samples, product events). Capped per minute.
telemetry.append('events', { app, user_id, name, props, ts });
// Declared once per table, at require time:
telemetry.defineTable('http_metrics', { kind: 'aggregate', key: [...], measures: [...], histograms: ['duration'],
                                         retention: { raw: '30d', hourly: '1y' } });
```

Rules, each one there to keep requests fast:
- **`record` is O(1) and synchronous.** It builds a key string, then does a `Map` lookup and a few additions. No I/O, no `await`, no `JSON.stringify` of user data, and it never throws (a `try` that counts a failure in `dropped`).
- **Minute buckets, insert-only.** Counts go into the current minute's map. At each minute boundary the closed minute is swapped out and written as plain `INSERT`s keyed by `(minute, host, pid, …key)`. No two processes ever write the same row, so there's no upsert and no lock contention. Several dms-server processes and containers just add rows; reports `SUM` over them.
- **Histograms:** fixed bucket bounds (OpenTelemetry's default explicit bounds in ms: 0, 5, 10, 25, 50, 75, 100, 250, 500, 750, 1000, 2500, 5000, 7500, 10000, +∞), plus `sum`, `count`, `min` and `max`. Stored as `bigint[]` (Postgres) or JSON text (SQLite), with a `bounds_v` column so the bounds can change later. Percentiles are estimated from the buckets at read time, which is how Prometheus and Datadog do it.
- **Bounded memory:** at most `DMS_TELEMETRY_MAX_KEYS` keys per table per minute (default 10,000), with further keys folded into one `__overflow__` key and counted in `dropped`. `append` is capped per table per minute (default 5,000). High-cardinality values (raw URLs, ids) are never keys: the caller passes route templates, and the doc says so.
- **The flush never blocks the event loop for long:** rows are written in chunks of 200, with `await setImmediate` between chunks. One DB connection is used at a time (sequential, never a burst that takes the pool from requests), with `SET LOCAL statement_timeout = '5s'` on Postgres. Measured: `flush_ms` and `max_block_ms` go into `writer_stats`.
- **Failure:** a failed flush keeps its rows for **one** retry at the next minute, then drops and counts them. Unlike access-log, telemetry is allowed to lose data; it must never pile up.
- **Activation:** as in access-log, nothing touches a database until `telemetry.activate()` is called (from `src/index.js`) or a test passes a db (`_reset({ db })`). Scripts and tests that load a module which records only count in memory, capped.
- **Shutdown:** `telemetry.flushNow()` on `SIGTERM`/`SIGINT`, with a 3 s cap, so a deploy doesn't lose the last minute. Added as a shared shutdown hook in `src/index.js`. Access-log's `flush` can join it: it has the same problem today, and it's a one-line addition.

### 3. Jobs: retention and rollup (`src/telemetry/jobs.js`)

- Runs every 10 minutes on an `unref`'d timer, but does real work only when due: rollup hourly, retention daily.
- **One runner per database:** on Postgres, `pg_try_advisory_lock(hashtext('dms_telemetry_jobs'))`, so with several processes only one does it. SQLite has one process.
- **Rollup (aggregate tables with `hourly` retention):** sums each closed hour's minute rows (all hosts and pids together) into `<table>_hourly`. Histogram arrays are added element by element. The rollup is idempotent: an `(hour, …key)` primary key with `ON CONFLICT DO NOTHING`, plus a high-water mark per table in `telemetry.job_state`.
- **Retention:** `DELETE … WHERE minute < now() - <raw>` in batches of 10,000 rows (`ctid IN (SELECT … LIMIT)` on Postgres), with a pause between batches, so it never holds a long lock. Periods come from each table's `defineTable`. `DMS_TELEMETRY_RETENTION_SCALE` exists for tests only.
- **Partitioning:** not in E1. Measure first: at a few hundred route keys, `http_metrics` is about 0.5 M rows a day across processes, which batched deletes handle. If E5's `events` grows past that, it gets monthly partitions in E5 (dropping a partition replaces the delete). Recorded here so it isn't forgotten.

### 4. Off switch and settings

| Variable | Default | Effect |
|---|---|---|
| `DMS_TELEMETRY` | `on` | `off`: `record`, `observe` and `append` return at once; no timers; jobs don't run |
| `DMS_TELEMETRY_MAX_KEYS` | `10000` | per table per minute |
| `DMS_TELEMETRY_MAX_APPEND` | `5000` | per table per minute |
| `DMS_TELEMETRY_FLUSH_MS` | `60000` | tests shorten it |
| `DMS_TELEMETRY_USER_IDS` | `on` | `off`: the writer blanks every identifying column (`user_id`, `user_email`, or declared `identifying: true`) to `NULL` before the row is held in memory, for every table; a table declared `links: true` (the session-to-user link) stores nothing. Session ids are kept. Owner, 2026-12-15 |

Later tasks add per-feature switches (`DMS_TELEMETRY_HTTP=off`, …) through the same helper.

**The user-id key (owner, 2026-12-15).** Whether events carry user identity is one switch, enforced in one place: the writer. Any column named `user_id` in a `defineTable` is marked identifying; with `DMS_TELEMETRY_USER_IDS=off` it's blanked when the row is recorded, so no table, retention period or backup can hold one. Nothing else changes: counts, sessions and reports still work, just without a person attached. E5 builds on it:
- the status route and the Ops page footer show the switch's state;
- the tracker's config (E5) gets no `user_id` when it's off, so the browser never sends one; the collector also drops any `user_id` it receives;
- an app may turn it off for itself only (a per-app setting that can narrow the server key, never widen it), so a client that doesn't want identified events can opt out. That per-app half is E5's.

### 5. Writer status route

`GET /dms-admin/_telemetry/status`, for the platform group (`AVAIL`) only (`isPlatformAdmin`, as access-log does for `_none`). It returns: on/off, the tables defined with their retention, the current minute's key counts, the last 60 `writer_stats` rows for this process, the last job runs, and the row count per table. It's the first thing E6's Ops page shows, and it's how the budget is checked on a live server.

### 6. Multi-tenant, SSR, sync (§5 of T0)

- **Multi-tenant:** the writer is server-wide. Every row a later task writes carries the app the request resolved to (callers pass it; E2 reuses access-log's `appOf` rules: the row's app, else the source env's, else the site the request names). `writer_stats` and E2's process metrics are server-wide, with no app.
- **Tenant delete:** `telemetry.purgeApp(app)` deletes the app's rows from every table that has an `app` column. `routes/tenants/delete.js` calls it in step 3, inside its transaction, next to `change_log`. Unlike `access_log`, telemetry isn't an audit record, and E5's events name users, so it goes with the tenant. The backup that the delete takes first (step 1) leaves telemetry out.
- **SSR:** SSR renders run in the same process, so whatever E2 records about them goes through the same writer. Nothing extra in E1.
- **Sync:** writes are plain SQL on the DMS adapter: they never pass through the controller, `dms.data` guards, `change_log` or the WebSocket broadcast. A test asserts `change_log`'s max revision is unchanged after a flush.

### 7. Backups (D5, ssangdod)

- **Garage nightly dump:** add `--exclude-table-data='telemetry.*'` to the content database's `pg_dump`. The schema and empty tables stay, so a restored server starts normally, and `initTelemetry()` recreates anything missing. First step: find the job on garage and record in this doc where it lives and how it's deployed.
- **Preview stacks:** `deploy/stacks.mjs` line 324's filter covers only `TABLE DATA dms <name>`. Extend it to skip `TABLE DATA telemetry <anything>` as well, and list the schema next to `SKIP_DATA` with a comment.
- **Tenant backups** (`routes/tenants/delete.js` step 1): don't copy telemetry (see §6).
- **Check:** restore a dump into a scratch Postgres, start a scratch dms-server on it, and confirm the `telemetry` tables exist, are empty, and get written.

### 8. The realistic test rig (reused by E2+)

Test sites are too light to show a cost; real sites are much heavier (owner, 2026-12-14). E1 sets up the rig once and documents it in `scratchpad/verify/` (the verify kit) and in `documentation/telemetry.md`:
- Restore the newest garage backup of the content and auth databases into a local Postgres (the same backups preview stacks seed from; never production). Start a scratch dms-server on it (own port, `DMS_DB_ENV` checked first; never the owner's `:5173` stack), plus a second Vite on 5199, per the local browser repro setup.
- Pick two heavy sites, MitigateNY and one TransportNY site, plus one hub tenant for multi-tenant mode.
- Run the `perf/` tool against them in SPA and SSR mode, with `DMS_TELEMETRY=on` and `off`. E1 records only `writer_stats`, so the two runs should match. That run is the baseline every later task compares against.
- A preview stack (`npm run deploy -- <site> --preview`) is the fallback when a local restore is too big.

## Implementation (2026-12-15)

Built and tested. 18 checks pass on SQLite (`npm run test:telemetry`, now in `npm test`) and on Postgres
(`npm run test:pg:telemetry`, a fresh Docker container); `test-schema-drift` and `test-transaction-guard` pass.

**Live check.** A scratch dms-server (copy in the scratchpad, SQLite `cli-test` config only, port 3457): booted
clean, created `telemetry_job_state`, `telemetry_writer_stats` and `_hourly`, wrote one `writer_stats` row per
minute, the status route answered 401 signed out; SIGTERM at 17:26:05 printed `[shutdown]`, wrote the minute in
progress and exited.

**Deviations from the plan above:**
1. **No `telemetry.sql` / `initTelemetry()`.** The schema and `job_state` are in `migrate_dms_core.sql` / `.sqlite.sql`,
   which run on every boot, fresh or existing, so the schema-drift guard stays satisfied with no baseline change.
   Every other table's DDL is generated from its `defineTable()` spec on the first flush: one source of truth for
   columns, in both dialects.
2. **Tables evolve.** The benchmark found it: adding a measure to an existing table broke every flush
   (`CREATE TABLE IF NOT EXISTS` adds no column). `ensureTables` now adds the missing columns (nullable). The INSERT
   cache is keyed by the column list for the same reason (it used to key on the count). Both have a regression test.
3. **A lease row instead of `pg_advisory_lock`.** The jobs pause between batches; a session lock would pin a pooled
   connection for the whole run. One conditional `UPDATE` on `job_state` (`runner`, 15-minute lease) works on both
   databases.
4. **Rollup sums in JS**, not SQL: histogram arrays add element by element with the same code on both databases.
5. **Postgres inserts take one `jsonb` parameter per 500-row chunk** (`jsonb_to_recordset`, JSON arrays → `BIGINT[]`).
   With `$N` parameters a 10,000-key flush kept the event loop busy 58–65 ms (pg serialises each of ~300,000
   parameters); now 21 ms.
6. **The flush budget is event-loop time, not wall time.** `writer_stats` records both: `busy_ms` (the budget) and
   `flush_ms` (wall, mostly waiting on the database, while requests run). Connecting, `BEGIN` and `COMMIT` count as
   waiting.
7. **Raw tables have no primary key**, so a shutdown flush of a partial minute plus the rest of that minute are two
   rows that sum correctly. The rollup's idempotence comes from the high-water mark committed with its insert.
8. **Preview stacks needed no filter change** (see Files).

**Left for others:** the garage dump exclusion (D5, ssangdod); the real-data `perf/` baseline and the multi-tenant
run move to E2 (proposed), where per-request recording starts.

## Files Requiring Changes

- [x] ~~`telemetry.sql` / `telemetry.sqlite.sql`~~ → the schema and `job_state` went into `migrate_dms_core.sql` / `.sqlite.sql` (see Implementation, deviation 1)
- [x] ~~`src/db/index.js` `initTelemetry()`~~ → not needed: the migration runs on every boot for the `dms` role
- [x] `packages/dms-server/src/telemetry/index.js`: new; writer, `defineTable`, `count`/`observe`/`append`, `activate`, `flushNow`, `purgeApp`, `_reset`
- [x] `packages/dms-server/src/telemetry/histogram.js`: new; bounds, bucket add, percentile estimate
- [x] `packages/dms-server/src/telemetry/jobs.js`: new; rollup, retention, advisory lock, `job_state`
- [x] `packages/dms-server/src/telemetry/routes.js`: new; `GET /dms-admin/_telemetry/status`
- [x] `packages/dms-server/src/index.js`: activate, the route, the shared SIGTERM flush (telemetry + access-log)
- [x] `packages/dms-server/src/routes/tenants/delete.js`: `purgeApp` in step 3; leave telemetry out of the tenant backup
- [x] `packages/dms-server/tests/test-telemetry.js` (SQLite) and `test-telemetry-pg.js` (Postgres); `package.json` scripts `test:telemetry`, `test:pg:telemetry`, and `test-telemetry.js` added to the `test` chain
- [x] `packages/dms-server/tests/bench-telemetry.js`: new; the record-cost and flush-cost benchmark
- [x] `deploy/stacks.mjs` (root repo): a comment only. `restorePlan` restores just `dms` and the apps' schemas, so `telemetry` never enters a seed
- [ ] garage's nightly backup job (outside this repo): `--exclude-table-data='telemetry.*'`
- [x] `documentation/telemetry.md`: new; `documentation/extension-points.md`: a row if plugins may record

## Testing Checklist

Unit and integration, SQLite and Postgres:
- [x] Schema is created on a fresh db and on an existing one (boot twice: no errors, no red "Query error" lines)
- [x] `count`/`observe`/`append` before `activate()` touch no database (a test with no db and the `no-remote-dms` guard)
- [x] One minute's counts are written once, as one row per key per process; two simulated processes produce two rows that sum correctly
- [x] Histogram buckets add correctly; the percentile estimate is within one bucket of the true value on a known distribution
- [x] Key cap: the 10,001st key folds into `__overflow__` and `dropped` counts it; the append cap likewise
- [x] A failed flush retries once, then drops and counts; memory stays bounded over 1,000 failed minutes
- [x] `DMS_TELEMETRY=off`: no timers, no writes, `record` returns at once
- [x] `DMS_TELEMETRY_USER_IDS=off`: a row recorded with a `user_id` is held and written with `NULL`; `on` keeps it
- [x] With it off, a session id is kept, a `links: true` table stores nothing, a declared identifying column is blanked; on, the link is kept (owner 2026-12-15)
- [x] Rollup: an hour's minute rows sum into `_hourly`; running it twice changes nothing
- [x] Retention deletes in batches; with a scaled clock, only rows past their period go
- [x] Two processes on one Postgres: only one runs the jobs (a lease row, not an advisory lock; deviation 3)
- [x] `purgeApp` removes an app's rows from every table with `app`, and nothing else
- [x] Sync: `change_log`'s max revision is unchanged after a flush and after the jobs
- [x] SIGTERM flushes the current minute (access-log too) within 3 s
- [x] Status route: 401 signed out, 403 for an app admin, 200 for `AVAIL`

Budget (D4), on the realistic rig (§8):
- [x] Benchmark: `record` ≤ 0.1 ms p99 (expected microseconds) with 10,000 live keys → **2.2 µs** p99 (count + observe), Postgres and SQLite
- [x] Flush of 10,000 keys: ≤ 50 ms of event-loop time, no synchronous slice over 5 ms (`max_block_ms`) → Postgres **21 ms** busy (wall ~170 ms, waiting on the db), longest slice **≤ 3 ms**, five runs. SQLite: 72 ms busy (in-process; dev and tests only, reported not judged)
- [ ] `perf/` on MitigateNY and a TransportNY site, SPA and SSR, telemetry on vs off, on a backup-restored site → **moved to E2** (proposed): E1 records nothing per request, so on vs off differs only by a once-a-minute timer whose cost is measured directly above. E2's request middleware is the first thing the rig can show
- [ ] Multi-tenant: a hub tenant's run writes nothing under another app → **E2** (E1 writes no per-app rows; `purgeApp` and app scoping are unit-tested)

Backups:
- [ ] Garage job located; its location recorded here; exclusion added → ssangdod (D5)
- [ ] A restored dump has the `telemetry` tables, empty; the server writes to them → after D5's exclusion is live
- [x] A preview-stack seed skips `telemetry` data
