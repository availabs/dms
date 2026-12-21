# Observability E3: inefficiencies — database queries, Falcor routes, sync payloads

**Initiatives:** [plat_observability](../../../../../planning/initiatives/plat_observability.md) (primary), [mny_its_security_remediation](../../../../../planning/initiatives/mny_its_security_remediation.md) · **Status:** done · **Created by:** ssangdod@albany.edu · **Edited by:** —

**Project:** DMS library (dms-server) · **Topic:** dms-server · **Started:** 2026-12-15

## Objective

Answer **"are there obvious inefficiencies?"**: which queries, Falcor routes and sync calls cost the most, and which
requests do far more database work than they should (the N+1 pattern). E2 shows *that* a route is slow; E3 shows
*why*. Everything is recorded through the E1 writer (`documentation/telemetry.md`) and read through E2's read API
style.

Industry references: Postgres's `pg_stat_statements` (normalized statements with calls, time, rows, buffer use),
Datadog APM's per-endpoint "queries per request" and DB time share, PgHero's slow-query and missing-index views,
OpenTelemetry's `db.client.operation.duration`.

Binding decisions: T0 D1, D2 (raw 30 d; hourly 1 y; slow samples 30 d), D4 (≤ 0.1 ms p99 added per request, now
including the per-query work), §5 (real data; multi-tenant, SSR, sync). No user identity, and **no query parameter
values are ever stored** (they can hold content and personal data).

## Scope

**In:**
1. Per-query timing in the database adapters, keyed by a **fingerprint** (the SQL with literals stripped), for
   every config (DMS, auth, every DAMA pgEnv), Postgres and SQLite.
2. **Database work per request**: queries and DB ms attributed to the HTTP request that caused them, added to
   `http_metrics` (E2), so a route doing 400 queries stands out.
3. **Slow-query samples**: one row per query over a threshold, with its fingerprint, duration, rows, and the
   request's route and app. Never parameter values.
4. **Falcor route timing**: each router route pattern (`dms.data[{keys:app}].byId[{keys:ids}][{keys:attrs}]`)
   timed per call, with the number of paths asked and path values returned.
5. **Sync payloads**: bootstrap / delta / push by app: changes returned, `tooLarge` answers, revisions behind.
6. **`pg_stat_statements` snapshots** where the extension is installed: deltas every 10 minutes. It sees every
   statement on the database, workers and other clients included. Optional: everything else works without it.
7. **UDA result cache**: hits, misses and evictions per minute (the cache already counts them).
8. The `[graph]` console line per Falcor request: decided here (§7).
9. Read API and health-route additions: top fingerprints by total time, by calls; routes by queries per request;
   slow samples.

**Out:** forked DAMA workers (separate processes; their queries show in `pg_stat_statements` only); EXPLAIN plans
(B-later: an "explain this fingerprint" action on the Ops page); index advice (B4's digest may suggest); ClickHouse
query timing (a later pass, same fingerprint code).

## Current State

- **Adapters** (`src/db/adapters/postgres.js`, `sqlite.js`): every statement goes through `query(sql, values)` or
  `promise(sql, values)` on the adapter, or the same two on a `withTransaction` handle (`tx`, built in
  `withTransaction`). `getDb(name)` caches one adapter per config name. Many statements use `$N` parameters (so
  the SQL text repeats); UDA builds SQL with some literals inlined (filters, IN lists), so raw text has high
  cardinality.
- **Falcor routes**: `src/routes/index.js` collects every `*route*.js` (~65 route definitions: `dms.route.js`,
  UDA, DAMA) and builds one `Router.createClass(routeFiles)`; a router instance per request (`falcorRoutes`). Each
  definition is `{ route: '<pattern>', get | set | call }`, so wrapping the handlers once, at class creation, times
  every route with its pattern as the key.
- **Sync** (`routes/sync/sync.js`): `/sync/bootstrap`, `/sync/delta` (logs `[sync/delta] app=… → N changes`, and
  answers `tooLarge` past `maxChanges`), `/sync/push`.
- **UDA result cache** (`routes/uda/resultCache.js`): `stats()` with hit/miss counts; read only by the admin route
  `/admin/uda-cache`.
- **`pg_stat_statements`**: not referenced anywhere; whether production's Postgres has it in
  `shared_preload_libraries` is unknown (D-E3-1).
- **Per-request logging**: the `/graph` finish hook in `src/index.js` `console.log`s one `[graph] METHOD path [args]`
  line for every request (E2 §7).

## Proposed Changes

### 1. Query fingerprints and timing (`src/telemetry/db.js`)

A wrapper applied once per adapter in `getDb` (and to each `tx` handle): `query` / `promise` take a start time,
and on settle record:

```js
defineTable('db_metrics', {
  kind: 'aggregate',
  key: ['db', 'fingerprint', 'op'],         // config name; normalized SQL (≤ 300 chars); SELECT/INSERT/UPDATE/DELETE/DDL/OTHER
  measures: ['calls', 'errors', 'rows', { name: 'total_ms', type: 'real' }],
  histograms: ['duration'],
  retention: { raw: '30d', hourly: '1y' },
});
```

- **Fingerprint**: lower-cased keywords left as written; string literals → `?`, numbers → `?`, `$N` → `?`,
  `IN (?, ?, …)` / `VALUES (…), (…)` lists collapsed to one, whitespace collapsed, comments dropped, cut at 300
  characters (a hash of the full normalized text appended when cut). This is what PgHero and Datadog do; it turns
  UDA's inlined filters into one shape per query builder.
- **Cost**: normalizing is a few regex passes; a `Map` from raw SQL text to fingerprint (LRU, 5,000 entries) makes
  repeated `$N` statements a lookup. Benchmarked against D4 on the real-data rig, with a realistic query mix.
- `rows`: `rowCount` / `rows.length`. Errors counted, never their messages (E4 owns errors).
- `db`: the config name (low cardinality). Per-app attribution comes from the request (§2), not the SQL.

### 2. Database work per request

The E2 middleware opens an `AsyncLocalStorage` context per request (`{ queries, dbMs }`); the query wrapper adds to
it. At `finish`, `http_metrics` gets new measures (the writer adds the columns):

- `db_queries`, `db_ms` (sums), `db_queries_max` (the most in one request that minute), and a `db_queries`
  histogram, so "p95 queries per request" is a read away.

AsyncLocalStorage on Node 22+ (AsyncContextFrame) costs well under a microsecond per async hop; measured in the
benchmark with and without it.

### 3. Slow-query samples

```js
defineTable('slow_queries', {
  kind: 'append',
  columns: ['db', 'fingerprint', 'op', { name: 'ms', type: 'real' }, { name: 'rows', type: 'int' },
            'app', 'kind', 'route'],          // the request's, from the §2 context
  retention: { raw: '30d' },
});
```

Over `DMS_TELEMETRY_SLOW_MS` (default 500 ms), at most `DMS_TELEMETRY_SLOW_MAX` (default 100) per minute per
process; the rest counted as dropped. No parameter values, no full SQL beyond the fingerprint.

### 4. Falcor routes (`routes/index.js`)

Wrap each definition's `get` / `set` / `call` at `createClass` time:

```js
defineTable('falcor_metrics', {
  kind: 'aggregate',
  key: ['app', 'method', 'route'],          // the request's app (router.requestApp); the route PATTERN string
  measures: ['calls', 'errors', 'paths', 'values'],
  histograms: ['duration'],                 // until the handler's promise / observable settles
  retention: { raw: '30d', hourly: '1y' },
});
```

`paths`: path sets matched; `values`: path values returned (array length; nothing is serialized to measure it).
Response bytes stay E2's `bytes_out` on `/graph`.

### 5. Sync payloads (`routes/sync/sync.js`)

```js
defineTable('sync_metrics', {
  kind: 'aggregate',
  key: ['app', 'op'],                       // bootstrap | delta | push
  measures: ['calls', 'changes', { name: 'changes_max', agg: 'max' }, 'too_large',
             { name: 'behind_max', agg: 'max' }],   // revisions between `since` and the current revision
  histograms: ['duration'],
  retention: { raw: '30d', hourly: '1y' },
});
```

### 6. `pg_stat_statements` snapshots (`src/telemetry/pgStatements.js`, a job)

Every 10 minutes, under E1's job lease, on each Postgres DMS / DAMA database where
`SELECT 1 FROM pg_extension WHERE extname = 'pg_stat_statements'` answers: read `queryid, query, calls,
total_exec_time, rows, shared_blks_hit, shared_blks_read, temp_blks_written` for the top 500 by total time, subtract
the previous snapshot (kept in memory per database; a reset or restart restarts the deltas), and record the
deltas in `pg_statements` (`key: ['db', 'queryid', 'query']`, query cut at 300). Nothing is created or installed by
the server: installing the extension is an operator step (D-E3-1).

### 7. The `[graph]` line

Measured on the real-data rig (E2 §7). Proposal: off by default, since `falcor_metrics` and `slow_queries` now hold
what people read it for. `DMS_LOG_GRAPH=1` restores it for debugging. Decided: off by default (D-E3-2).

### 8. Reads

`read.js` gains `topQueries(db, { from, to, by: 'total' | 'calls' | 'p95' | 'rows', dbName? })`,
`topFalcor(db, { … app? })`, `requestLoad(db, { … })` (routes by p95 queries per request and DB-time share of
request time), `slowSamples(db, { … })`, `pgStatements(db, { … })`. `GET /dms-admin/_telemetry/health` takes
`section=queries|falcor|sync|slow|pg`. Holders of `all-sites` only (as E2); `app=` filters where rows carry an app.

## Decisions

- [ ] **D-E3-1** `pg_stat_statements` on production Postgres: add to `shared_preload_libraries` (needs a Postgres
  restart) and `CREATE EXTENSION` in the DMS and DAMA databases? Recommended: yes, at the next maintenance
  restart. E3 works without it; with it, worker and non-DMS queries show too. Owner asked about overhead
  (12-16): a few percent at most on very high rates of tiny queries, usually ~1–2% or less; about 6–10 MB of shared
  memory at `pg_stat_statements.max` 5000; leave `track_planning` and `track_io_timing` off. To be measured on the
  real-data rig (a pgbench run with and without) before the owner decides.
  **Left open (owner, 12-16).** E3 does not depend on it: slow-query samples, `db_metrics` and per-request query
  counts all come from the server's own database layer. What the extension adds on top:
  - queries from outside dms-server: DAMA workers in their own processes, ETL scripts, psql sessions, other apps
    on the same Postgres;
  - buffer and temp-file counts per query (`shared_blks_hit` / `shared_blks_read`, `temp_blks_written`), which tell
    whether a slow query needs an index or more memory;
  - execution time inside Postgres alone, without the network round trip or pool wait our timing includes.
  The `pg_statements` job ships either way and does nothing when the extension is missing.
- [x] **D-E3-2** The `[graph]` console line: off by default, `DMS_LOG_GRAPH=1` restores it. (Owner, 12-16.)
- [x] **D-E3-3** Slow threshold: 500 ms default, configurable with `DMS_TELEMETRY_SLOW_MS`. (Owner, 12-16.)

## Implementation (in progress, 2026-12-16)

Code, tests and docs written; test-telemetry-db 12/12 on SQLite and Postgres; existing suites pass (telemetry 19, telemetry-http 13, graph, workflow, controller, transactions 21;
test-sync's one failure is upstream's `notifyAll` rename in `src/index.js`, 76a2a5ed, not this work). Left: the SSR
half of the real-data run (E2 carries the same).

**Deviations so far:**
1. Instrumented where each statement is executed once: SQLite's `_execute` (adapter and `tx` both end there);
   Postgres `query`, `promise` and each `tx.query`. Statements on telemetry's own tables are skipped (cached per SQL
   text), so the writer doesn't count its own flushes.
2. Fingerprints also collapse per-app schemas (`dms_<app>.` → `dms_?.`), split tables (`data_items__…` →
   `data_items__?`) and DAMA view tables (`s12_v34` → `s?_v?`): otherwise one shape per site or dataset. The app
   comes from the request (§2). Statements over 8,000 characters are fingerprinted on their first 8,000.
3. `http_metrics` gets `db_queries`, `db_ms` and a `db_queries` histogram; the planned `db_queries_max` measure is
   the histogram's own `db_queries_max` column (the names collided).
4. `falcor_metrics` measures `returned`, not `values` (an SQL keyword). Off switch `DMS_TELEMETRY_FALCOR`.
5. `db_metrics.slow` counts every statement over the threshold, so samples dropped by the cap = `slow` − rows.
6. A handler that knows its site sets `req.telemetryApp` (telemetry/http.js `appOf` reads it first): `/track/visit`
   does, closing one of E2's attribution gaps.
7. Health route: `section=queries|falcor|load|sync|slow|pg` (`load` = routes by queries per request).
8. UDA cache deltas are four `process_metrics` measures (`uda_cache_queries / hits / misses / evictions`), only
   while the cache is on.
9. The writer gained `tally(name, key, measures, observations)`: count + observe on one key lookup. A statement's
   key carries a fingerprint of up to 300 characters, and building it twice cost a third of the wrapper's time
   (1.25 → 0.85 µs a statement). `db.js` and `falcor.js` use it.
10. `db.quiet(fn)` runs telemetry's own work untimed (the flush, `ensureTables`, the jobs). The name check alone
    missed the writer's `information_schema` column lookups, which name telemetry tables only in parameters.
11. The Docker harness's Postgres has no `pg_stat_statements` (it needs `shared_preload_libraries`), so the tests
    check the snapshot logic against a stand-in adapter; the real extension is checked on the real-data rig.
    A DAMA config isn't tested on its own: `getDb` instruments every adapter it opens, whatever its role.
12. `test-sync.js` has one failure on the current tree, not from this work: it expects
    `setNotifyChange(notifyChange)` in `src/index.js`, which upstream 76a2a5ed renamed to `notifyAll`.

## Real-data run (2026-12-16)

The E2 rig: a scratch Postgres (`postgres:16`, `pg_stat_statements` preloaded) restored from the garage backups of
`dms3` + `auth`, the server on the backup with telemetry on / off alternating, fresh process each, `dms perf run`
over 20 pages × 3 runs + an 8-click journey (180 visits a run). MitigateNY `MitigateNY_2025` (www.devmny.org) and
TransportNY `platform_docs` (www.devtny.org). The rig has no DAMA database, so UDA routes fail there.

(The CLI checkout's `node_modules/@availabs/dms` is an npm copy from 12-10 that lacks `static_app/appFiles.js`,
which the CLI now imports, so `dms perf` failed at start; the runs used a scratch copy linked to the current
library. `npm install` in `packages/dms-cli` fixes the checkout.)

**Cost** (E1 + E2 + E3 all on vs `DMS_TELEMETRY=off`):

| | server CPU on (s) | off (s) | pages |
|---|---|---|---|
| MitigateNY | 12.85, 12.84 | 12.37, 12.74 | warm 18–20 of 20 "no change" (the rest split both ways), click 6–7 of 7 |
| TransportNY | 10.18, 10.30 | 9.82, 9.90 | warm 19 of 20, click 17 of 17 "no change" |

CPU +2–4%: TransportNY was +5% with E2 alone and MitigateNY 0%, and off-vs-off runs differ by up to 3%, so the
wrapper's cost is inside run-to-run noise. Expected from the counts: about 2,950 statements a MitigateNY run at
0.85 µs ≈ 2.5 ms of CPU, against 12.8 s. `perf compare`'s journey total read about 1 s slower in both MitigateNY "on"
runs (6.2 vs 5.1 s); its per-step medians show no step slower (sum of step medians 3.46 / 3.74 s on, 3.71 / 3.25 s
off): a few outlier clicks (a 2.7 s `local_planning`, a 1.6 s `state_planning`) landed in the on runs. The writer:
at most 10,500 records a minute, 0 dropped, ≤ 45 `db_metrics` keys a minute, sampled record cost ≤ 22 µs max.

**First findings** (counts are both "on" runs of a site together: MitigateNY 5,891 statements, 38.9 s of
database time; TransportNY 2,458, 5.0 s):
1. **Batching works: no N+1 on `/graph`.** 1.6 statements per `/graph:get` on MitigateNY (p95 4.7, max 5), 2.5 on
   TransportNY (max 6); 16 ms / 5 ms of database time per request, 62% / 71% of the request.
2. **Two UDA filter statements over a split table cost 0.7–0.86 s each**: `SELECT count(*) numrows FROM (…
   dms_?.data_items__? WHERE app = ANY(?) and type = ANY(?) and (…))` (mean 736 ms) and `SELECT distinct
   data->>? as administering_agency FROM dms_?.data_items__? …` (684 ms): 17 s of the 38.9 s of database time in
   24 calls. Every slow sample is one of these (`/graph:get`). The next thing to look at for MitigateNY page time.
3. **`SELECT id, type, data FROM dms_?.data_items WHERE app = ? AND type LIKE ?`**: 127 ms mean, 28 calls, 9,000 rows.
   A pattern-wide `LIKE` read; `SELECT DISTINCT data->>? tags …` 202 ms × 12 likewise.
4. **`information_schema.tables` existence checks take 195 ms each** on a database with many schemas (7 calls
   MitigateNY, 1 TransportNY). Rare, but a cold path paying 0.2 s per check.
5. **631 lookups (two runs) in the legacy `dms.data_items` by id return 0 rows** (`… FROM dms.data_items WHERE id …`),
   1.6 ms each: a fallback that always misses on a per-app database. 152 on TransportNY.
6. `INSERT INTO dms.page_visits` is the biggest TransportNY statement by total time (5.2 ms × 230); `/track/visit`
   is 92% database time. Now attributed to its app (`req.telemetryApp`).
7. Work outside a request shows up as such: the task queue's `UPDATE dms.tasks …` claim (45 calls in a TransportNY
   run) counts in `db_metrics` and no route.
8. Falcor errors are counted: `uda…options…length` 210 / 366 and `uda.sources.byId` 282 / 438 failed on the rig
   (no `hazmit_dama` config there), matching the server log.

**`pg_stat_statements` on the rig:** `shared_preload_libraries` alone is not enough: until `CREATE EXTENSION
pg_stat_statements` in the database, the snapshot records nothing (as designed). With it, repeated snapshots record
deltas of statements seen before. The top-500 cut is by total time since the last stats reset: on the restored
`dms3` (1,203 statements) a test statement run 180 times ranked 657th and was left out. A statement that only
became heavy recently can stay below the cut; recorded here, not changed.

## Files Requiring Changes

- [x] `packages/dms-server/src/telemetry/db.js`: new; fingerprint, wrapper, the two tables
- [x] `packages/dms-server/src/telemetry/pgStatements.js`: new; the snapshot job
- [x] `packages/dms-server/src/telemetry/http.js`: the per-request context; the new `http_metrics` measures
- [x] `packages/dms-server/src/telemetry/jobs.js`: run the snapshot job each tick
- [x] `packages/dms-server/src/telemetry/read.js`, `routes.js`: the reads, `section=`
- [x] `packages/dms-server/src/db/index.js`: wrap each adapter in `getDb`; `tx` handles wrapped in the adapters' `withTransaction`
- [x] `packages/dms-server/src/routes/index.js`: wrap route handlers
- [x] `packages/dms-server/src/routes/sync/sync.js`: record bootstrap / delta / push
- [x] `packages/dms-server/src/telemetry/process.js`: UDA result-cache deltas into `process_metrics`
- [x] `packages/dms-server/src/index.js`: the `[graph]` line per D-E3-2
- [x] Tests: `tests/test-telemetry-db.js` (+ `-pg`; the snapshot logic runs against a stand-in on both, see deviation 11), `tests/bench-telemetry-db.js`; `package.json`; `npm test` chain
- [x] Docs: `documentation/telemetry.md`, `dms-server-env.md` (`DMS_TELEMETRY_DB`, `DMS_TELEMETRY_SLOW_MS`,
  `DMS_TELEMETRY_SLOW_MAX`, `DMS_LOG_GRAPH`, also `DMS_TELEMETRY_FALCOR`), `tests/CLAUDE.md`, `extension-points.md`
  (`req.telemetryApp`)

## Testing Checklist

- [x] Fingerprints: literals, numbers, `$N`, IN lists, VALUES lists, comments, whitespace collapse to one shape; two
  UDA filters on different values share a fingerprint; different tables don't; cut at 300 with a hash
- [x] Every path is timed: adapter `query` / `promise`, `tx.query` / `tx.promise`, SQLite and Postgres, a DAMA config;
  errors counted, never their message; no parameter value appears in any telemetry table
- [x] Per request: a route doing 5 queries shows `db_queries` 5 and its DB ms; concurrent requests don't mix counts
  (ALS); a query outside any request counts in `db_metrics` only
- [x] Slow samples: over the threshold sampled with the request's route and app; the per-minute cap
- [x] Falcor: a get, a set and a call keyed by pattern with paths and values; a throwing handler counts an error
  and still throws; results unchanged (the existing graph and workflow tests pass)
- [x] Sync: bootstrap, delta, push, a `tooLarge` delta, `behind_max`
- [x] `pg_stat_statements`: deltas between two snapshots; a stats reset doesn't produce negative deltas; absent
  extension → nothing, no error
- [x] `DMS_TELEMETRY_DB=off` removes the wrapper's work
- [x] `change_log` untouched
- [x] Budget (D4): the query wrapper + ALS adds ≤ 0.1 ms p99 per request on the real-data rig's query mix, and the
  fingerprint cache hit rate is recorded; `writer_stats` within budget with the extra keys
- [x] Real data (with E2's carried run): a MitigateNY and a TransportNY page load, SPA and SSR, each shows its top
  fingerprints and queries per request; the first findings recorded here. SPA done (below). SSR 12-19 (E2's run):
  `[ssr]` 0.62 queries / 0.9 ms of database per render under `mitigat-ny-prod` (p95 5.5 queries), 0.21 / 0.2 ms
  under `npmrdsv5`: the shared page data serves most renders; a first render of a host, 6.5 queries
