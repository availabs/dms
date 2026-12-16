# Telemetry: how DMS observes itself

`packages/dms-server/src/telemetry/` is the one place metrics and events are recorded and stored. Every
observability task (initiative `plat_observability`: server health, inefficiencies, errors, product events) writes
through it, so none of them handles storage, batching, retention or backups itself.

Design and decisions: `planning/tasks/current/observability-design.md` (T0) and
`observability-e1-telemetry-foundation.md` (E1, this module).

## The rule: never slow anything down

Observing a request must not make it slower; that would defeat the purpose (owner, 2026-12-14). So:

- `count`, `observe` and `append` are **synchronous, O(1) and never throw**: a key string, a `Map` lookup, a few
  additions. Measured: about 2 µs per call at p99 with 10,000 live keys (budget D4: 100 µs).
- **Nothing is written on the request path.** A timer writes each closed minute once, inside one transaction. The
  writing runs in chunks of at most about 3 ms of event-loop time, and a worst-case flush (10,000 keys) keeps the
  event loop busy about 21 ms in total (budget: 50 ms a minute). Postgres gets each chunk as one `jsonb` parameter.
- **Memory is bounded** (`DMS_TELEMETRY_MAX_KEYS`, `DMS_TELEMETRY_MAX_APPEND`); a failed flush is retried once,
  then dropped and counted. Telemetry may lose data; it must never pile up.
- **Never a raw URL or id as a key.** Keys are low-cardinality: a route template (`/dms-admin/:app/access-log`),
  an app, a status class. Anything else belongs in an `append` table.

Check it with `npm run bench:telemetry` (add `--pg` against the Docker harness) whenever the writer changes, and
on a live server with `GET /dms-admin/_telemetry/status` (holders of `all-sites` on the site the request names): `writer_stats` holds the writer's own cost
every minute.

## Adding a metric

Declare the table once, at require time, next to the code that records it:

```js
const telemetry = require('../telemetry');

telemetry.defineTable('http_metrics', {
  kind: 'aggregate',
  key: ['app', 'method', 'route', 'status_class'],          // text unless { name, type: 'int' }
  measures: ['requests', 'errors',                          // int sums unless { type: 'real', agg: 'max' | 'min' }
             { name: 'bytes_max', type: 'int', agg: 'max' }],
  histograms: ['duration'],                                 // fixed OpenTelemetry buckets, in ms
  retention: { raw: '30d', hourly: '1y' },                  // hourly → a <table>_hourly rollup
});

// on the hot path
telemetry.count('http_metrics', { app, method, route, status_class }, { requests: 1, errors: status >= 500 ? 1 : 0 });
telemetry.observe('http_metrics', { app, method, route, status_class }, 'duration', ms);
```

For one row per occurrence (an error sample, a product event):

```js
telemetry.defineTable('events', { kind: 'append', columns: ['app', { name: 'user_id', type: 'int' }, 'name', 'props'],
                                  retention: { raw: '1y' } });
telemetry.append('events', { app, user_id, name: 'page_published', props: { page_id } });   // objects → JSON text
```

The writer creates the table on its next flush and **adds columns** a later version of the spec declares (older rows
get `NULL`). It never drops or retypes a column: rename a measure by adding a new one.

Names: underscores, OpenTelemetry's metric names where one exists (`http.server.request.duration` →
`http_metrics.duration`).

## What gets stored

| | Postgres | SQLite (dev, tests) |
|---|---|---|
| where | schema `telemetry` (`sql/dms/migrate_dms_core.sql`) | tables prefixed `telemetry_` |
| aggregate row | `(minute, host, pid, …key, …measures, <h>_buckets, <h>_sum, <h>_count, <h>_min, <h>_max, bounds_v)` | same, buckets as JSON text |
| rollup | `<table>_hourly`: `(hour, …key, …)`, every process summed | same |
| append row | `(ts, host, pid, …columns)` | same |
| jobs | `telemetry.job_state` (runner lease, rollup high-water marks, last retention) | `telemetry_job_state` |

Rows are per minute **per process**, insert-only, with no primary key: several dms-server processes never write the
same row, and reports `SUM` over them. Read a percentile by adding the bucket arrays of the rows you want and
calling `histogram.percentile(h, 0.95)`.

## Identity

A key or column named `user_id` or `user_email`, or declared `{ name, identifying: true }`, is identifying.
`DMS_TELEMETRY_USER_IDS=off` blanks it before the row is held, for every table (owner, 2026-12-15).

**Session ids are kept** with the switch off: the tracker's random id, renewed after 30 idle minutes, groups one
visit's events (visits, bounce, a funnel within a visit) and can't follow a person on its own. What could trace it
back is the **session-to-user link** (the identify step at sign-in). Record that link in its own append table
declared `links: true`; with the switch off such a table stores nothing at all, and no other table may carry a
session id and a user id together except through an identifying column, which is blanked.

```js
telemetry.defineTable('identify', { kind: 'append', links: true,
                                    columns: ['app', 'session_id', { name: 'user_id', type: 'int' }] });
``` Store the numeric DMS user id,
never an email. Reports stay per app: none joins one person's activity across apps (decision D3).

## Jobs

`telemetry/jobs.js`, every 10 minutes, one process per database (a lease row in `job_state`):

- **rollup**: each closed hour of every aggregate table with `retention.hourly` into `<table>_hourly`; the insert
  and the high-water mark commit together, so a rerun never doubles an hour;
- **retention**: once a day, rows past each table's period, deleted 10,000 at a time with a pause between batches.

## What it never touches

The writer uses plain SQL on the DMS adapter: never the controller, the `dms.data` guards, `change_log` or the sync
broadcast. A tenant's delete (`routes/tenants/delete.js`) purges its rows (`purgeApp`), unbacked: telemetry is
metrics, not records.

## Backups

Telemetry **data** stays out of every backup and seed; the schema stays, so a restored server starts normally:

- the nightly production dump: `pg_dump … --exclude-table-data='telemetry.*'` (garage's backup job);
- preview stacks: `deploy/stacks.mjs` skips `TABLE DATA telemetry …` when seeding.

## Server health (E2)

What the server records about itself, all through the writer above
(`planning/tasks/current/observability-e2-server-health.md`).

**`http_metrics`** (`telemetry/http.js`): every request, by `app`, `kind`, `method`, `route`, `status_class`, with
`requests`, `errors` (5xx), `refused` (401/403), `timeouts` (408), `aborted`, `bytes_out` (Content-Length when
set) and a `duration` histogram (start of the request → response finished). The middleware is mounted first in
`src/index.js`. A request the client abandons is counted once, with status class `aborted`.

| `kind` | `route` |
|---|---|
| `api` | the matched Express route's template, mount path included: `/dms-admin/:app/access-log` |
| `sync` | the same, for `/sync/…` |
| `graph` | `/graph:get`, `/graph:set`, `/graph:call` (`/graph:unknown` when Falcor parsed nothing) |
| `site` | a hosted site (`sites/index.js`): `[site page]`, or `[static js]` / `css` / `image` / `font` / … |
| `ssr` / `static` | server-rendered pages: `[ssr]`; their assets by class, as `static` |
| `unmatched` | `[unmatched]`: every path nothing answered, scanners included |

A middleware that answers without an Express route sets `req.telemetryRoute = { kind, route }`
(`documentation/extension-points.md`). `app` is the request's `dms_app` / `X-DMS-App`, a matched route's `:app`, or
the Host's app (a cache filled off the request path, so a host's first request may show `''`).

**`process_metrics`** (`telemetry/process.js`, every 10 s, one row per process per minute): CPU ms (user, system),
RSS / heap used / heap total / heap limit / external MB, event-loop delay p99 and max (ms beyond the monitor's
100 ms interval, so idle ≈ 0; Node's usual 10 ms cost 0.6% of a core in wake-ups alone), GC count / major / ms, active handles, WebSocket clients, sync rooms, broadcasts.
**`pool_metrics`**: each open Postgres pool by config name: total, least idle, most waiting, and how many samples
had anyone waiting.

**Reading them** (`telemetry/read.js`): `golden(db, { from, to, app?, kind?, route?, by })` → requests,
`rate_per_min`, `errors`, `error_rate`, `refused`, `timeouts`, `aborted`, `p50` / `p95` / `p99` / `max` per route,
app, kind, status, minute or hour; `saturation(db, { from, to, by? })` → per process `cpu_pct`, `heap_pct`,
`loop_p99_ms`, `gc_ms_per_min`, … and per pool `waiting_pct`. Windows over 48 hours (or older than 30 days) read the
hourly rollup plus the minutes it hasn't reached. Over HTTP: `GET /dms-admin/_telemetry/health?minutes=60&by=route`
(`&app=`, `&kind=`, `&route=`; `by=minute|hour` adds a saturation series), for holders of `all-sites` only.

Measured cost (`npm run bench:telemetry-http`): about 2.7 µs added per request at p99 with 2,000 live keys
(budget 100 µs).

## Settings

`DMS_TELEMETRY`, `DMS_TELEMETRY_USER_IDS`, `DMS_TELEMETRY_MAX_KEYS`, `DMS_TELEMETRY_MAX_APPEND`,
`DMS_TELEMETRY_FLUSH_MS`, `DMS_TELEMETRY_HTTP`, `DMS_TELEMETRY_PROCESS`: `documentation/dms-server-env.md`.

**An `int` measure is rounded when written**: Postgres stores it as `BIGINT`, and one fraction would fail the whole
minute's insert. Declare `{ type: 'real' }` for anything fractional (ms, MB).

## Tests

`npm run test:telemetry` (SQLite, in `npm test`), `npm run test:pg:telemetry` (Docker), `npm run bench:telemetry`.
Server health: `npm run test:telemetry-http` (in `npm test`), `npm run test:pg:telemetry-http`,
`npm run bench:telemetry-http`.
