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
on a live server with `GET /dms-admin/_telemetry/status` (holders of `all-sites` on the site the request names; add `?rows=1` for each telemetry table's row count, a
`count(*)` per table, so off by default since 2026-12-19): `writer_stats` holds the writer's own cost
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
// both on one key, one lookup: for a hot caller with a long key (one call per database statement)
telemetry.tally('db_metrics', key, { calls: 1, rows }, { duration: ms });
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
(`&app=`, `&kind=`, `&route=`; `by=minute|hour` adds a saturation series, with the busiest pool's `pool_waiting_pct`
per bucket, and answers `step_ms`, the bucket size, so a client places points by time and shows an empty bucket as a
gap; `&saturation=0` leaves saturation out, for a caller that reads it from another request), for holders of
`all-sites` only. Every telemetry read takes `&from=&to=` (ms or ISO, both or neither, at most a year) in place of
`minutes` / `days`: the Ops page's narrowed window and its previous-period comparison.

Measured cost (`npm run bench:telemetry-http`): about 2.7 µs added per request at p99 with 2,000 live keys
(budget 100 µs).

## Inefficiencies (E3)

What makes a page or a route expensive, by statement, Falcor route and sync call
(`planning/tasks/current/observability-e3-inefficiencies.md`).

**`db_metrics`** (`telemetry/db.js`): every statement run through a DMS or DAMA adapter, keyed by `db` (the
config name), `fingerprint`, `op` (SELECT / INSERT / UPDATE / DELETE / DDL / OTHER; a CTE that writes counts as
its write) and `caller` (below), with `calls`, `errors`, `rows`, `total_ms`, `slow` and a `duration` histogram. `db/index.js getDb`
instruments each adapter once: SQLite's `_execute` (the adapter and a transaction both end there), Postgres
`query`, `promise` and a transaction handle's `query`. A **fingerprint** is the statement with comments, string
and number literals and `$N` parameters made `?`, `IN (…)` / `ARRAY[…]` / `VALUES` lists collapsed to one, a
per-app schema made `dms_?.`, split tables `data_items__?` and DAMA view tables `s?_v?`, whitespace squeezed; over
300 characters it is cut and ends in a 10-character hash. No value from a statement or its parameters is stored.
Fingerprints are cached by statement text (5,000, oldest out). Telemetry's own statements are not counted: the
writer, its table setup and the jobs run inside `db.quiet()`, and a statement naming a `telemetry.` /
`telemetry_` table is skipped.

**Caller** (`callerOf`, since 2026-12-21): the code that ran the statement, so a query shape traces to its source:
- inside a Falcor route, `falcor <method> <route pattern>` (`telemetry/falcor.js` runs each route in
  `db.withCaller`, so a statement after an `await` keeps it, while still counting for the request);
- elsewhere in a request, the route template as `http_metrics` keys it; `/graph, outside a Falcor route` for a
  /graph request's sign-in check and router setup (and a route whose work starts only when its Observable is
  subscribed), `[before a route]` for other middleware;
- outside any request, `[background] <dir/file.js>:<function>`: the first stack frame outside the database layer,
  telemetry and `node_modules` (`?` for an anonymous function). One stack read per such statement, about 15 µs
  (`bench:telemetry-db`'s background line); a request's statements read none.

Rows from before then have no caller, and the Ops page says "not recorded". The Ops page's Database queries row
opens on its callers (`health?section=callers&fingerprint=…[&db=]`: calls, mean, p95, slow and total time per
caller, by total time) and its slowest samples (`section=slow&fingerprint=…`).

**Per request**: `http_metrics` gains `db_queries`, `db_ms` and a `db_queries` histogram (its `_max` is the worst
request in the minute). Statements are counted through the request's AsyncLocalStorage context, so concurrent
requests keep their own counts; work outside a request (jobs, workers, startup) counts in `db_metrics` only.

**`slow_queries`** (append): a statement over `DMS_TELEMETRY_SLOW_MS` (500) with its fingerprint, `ms`, `rows`
and `caller`, and, inside a request, `app`, `kind` and `route`; at most `DMS_TELEMETRY_SLOW_MAX` (100) per process a minute.
`db_metrics.slow` counts all of them, so `slow` − samples is what the cap dropped.

**`falcor_metrics`** (`telemetry/falcor.js`): each route definition's `get` / `set` / `call`, wrapped once before
`routes/index.js` builds the router, keyed by `app`, `method` and the route's **pattern** (never the values in
it), with `calls`, `errors`, `paths` (the path set's expansion: `byId[1,2,3]['data']` = 3), `returned` (path values
returned) and a `duration` histogram. A route that fails counts an error and its error passes through untouched.

**`sync_metrics`** (`telemetry/sync.js`): `/sync/bootstrap`, `/sync/delta` and `/sync/push` by `app` and `op`,
with `calls`, `changes`, `changes_max`, `too_large` (a delta answered "bootstrap instead"), `behind_max` (how many
revisions the client was behind) and a `duration` histogram.

**`pg_statements`** (`telemetry/pgStatements.js`): when a Postgres database has the `pg_stat_statements` extension,
the jobs take its top 500 statements (by total time, current database only) each run and store the change since the
last run: `calls`, `total_ms`, `rows`, `shared_blks_hit` / `_read`, `temp_blks_written`. It sees what the adapter
can't (planning time, buffers, statements from workers and other clients). The first sight of a statement is its
baseline; a stats reset records the new value, never a negative one. Without the extension nothing is recorded,
and it is looked for again hourly. The extension needs `shared_preload_libraries` and a restart, so it is the
operator's choice: the adapter's timing works without it.

**`process_metrics`** gains the UDA result cache's `uda_cache_queries` / `_hits` / `_misses` / `_evictions` per
minute, while the cache is on.

A handler that knows its site but has no `:app` sets `req.telemetryApp` (`/track/visit` does);
`documentation/extension-points.md`.

**Reading them** (`telemetry/read.js`): `topQueries(db, { from, to, db?, by: 'total_ms' | 'calls' | 'mean_ms' |
'p95' | 'rows' | 'errors' | 'slow' })`, `topFalcor(db, { from, to, app? })` (with `paths_per_call`),
`requestLoad(db, { from, to, app? })` (routes by `queries_per_request`, `queries_p95`, `queries_max`,
`db_ms_per_request`, `db_share`), `syncLoad`, `slowSamples`, `pgStatements` (with `cache_hit_pct`). Over HTTP:
`GET /dms-admin/_telemetry/health?minutes=60&section=queries|falcor|load|sync|slow|pg` (`&by=`, `&db=`, `&app=`,
`&limit=`), `all-sites` only.

**The `[graph]` log line** (method, paths, ms per `/graph` request) is off: about 1 KB/s of log per visitor that
`falcor_metrics` now records. `DMS_LOG_GRAPH=1` brings it back.

Measured cost (`npm run bench:telemetry-db`): about 0.85 µs added per statement on a fingerprint cache hit, 5–10 µs
on a miss; a 30-statement request about 25 µs at p99, a 100-statement one about 90 µs (budget 100 µs).

## Errors (E4)

Every error grouped by a **fingerprint**, Sentry-style (`planning/tasks/current/observability-e4-errors.md`;
`telemetry/errors.js`): its type, its message with the values taken out (numbers, quoted strings, emails, URLs, UUIDs,
hex ids), and its top three in-app frames as `file:function`, with the file as its last two path segments (the same on
every host) and no line numbers (they move with every edit). Frames from `node_modules`, Node internals, telemetry
and the Falcor router are skipped.

**`error_metrics`** (aggregate, 90 d raw, 1 y hourly): `app`, `source`, `kind`, `fingerprint`, `release` → `count`.
**`error_samples`** (append, 90 d): at most one per fingerprint per process a minute: `type`, `message` (≤ 500
characters) and `stack` (≤ 30 frames, ≤ 4 KB), both **scrubbed** (emails, JWTs and bearer tokens, URL query values,
digit runs of 6+ replaced), `route` (the template or Falcor pattern, never a raw URL) and `user_id` (blanked by
`DMS_TELEMETRY_USER_IDS=off`). A `graph` sample also keeps who sent the request and what it asked for: `client_ip`
(`::ffff:` dropped), `user_agent` (≤ 300), `referer` (the Referer or Origin, without its query string) and `request`
(the Falcor method and its `paths`, or a call's `callPath` without its arguments, ≤ 2,000 characters, emails and
tokens out but ids kept; a request whose paths didn't parse is kept as sent). These four are empty for every other
source.

| `source` | `kind` | Recorded by |
|---|---|---|
| `server` | `uncaughtException`, `unhandledRejection` | `utils/process-safety.js`'s `onFault` hook (the process stays up as before) |
| `falcor` | the method (`get`, `set`, `call`) | E3's route wrapper (`telemetry/falcor.js`), keyed by route pattern. A failed route answers 200 with a `$error` value, so E2's 5xx counts never see it. A `$error` a route *returns* on purpose isn't recorded |
| `express` | `route`, or `ssr` for a server render | the error middleware mounted last in `src/index.js` (`next(err)`); an error with a 4xx status (a malformed body, a refusal) is the client's and isn't recorded |
| `graph` | the method (`get`, `set`, `call`, `unknown`) | `telemetry/http.js`, for a `/graph` request answered with a 5xx: falcor-express's own failures (no method, paths that aren't JSON, a data source that couldn't be made) and an observable that errored. The message is the reason falcor-express answered with (`req.telemetryGraphError`), so each reason is one group; the stack is empty. A route's own throw is also its `falcor` group, with the stack |
| `client` | `onerror`, `rejection`, `render`, `route` | the page tracker (`public/analytics.js`): uncaught errors and unhandled rejections, and React Router's render / loader / action errors, which DmsSite passes it (`RouterProvider onError`; a 4xx response a loader throws on purpose is left out). Sent with the next batch to the analytics collector, which calls `recordClient` |

`release` is `DMS_RELEASE`, else the server's version plus `git rev-parse --short HEAD` when the checkout has one.
App, route and user come from the request (E3's context) when there is one. Code that swallows an error it wants
seen calls `require('./telemetry/errors').record(err, { source, kind })`.

**Browser errors** (`source` `client`, since 2026-12-20). The tracker keeps at most 10 a page load and one per type
and message, leaves out errors from extensions and other origins (`Script error.` with no stack), and sends them as
`errors` beside the batch's events with the build's `release` (the tracker tag's `data-release`: `VITE_DMS_RELEASE`,
else `<template commit>+<dms commit>`, set by `vite.config.js` at build). The collector (`routes/analytics`) applies the
visits' drops (unknown app or site, tracking off, ignored IP, another app's host) and also drops a crawler's user agent
(Playwright's headless Chrome among them), a developer's host unless `DMS_ANALYTICS_ALLOW_DEV_HOSTS=1`, and more than
30 a minute from one IP. Fields are untrusted: cut to size, scrubbed like a server sample, `route` without its query.
A browser stack is minified and has no source map, so its frames are the file name without its build hash
(`index-3f9aB2cd.js` → `index.js`) and the function name when the bundle kept one (Chrome and Firefox formats). The
sample has the browser's family and major version (`browser`), never the user agent, and no user. New-error alerts
(E8) leave browser errors out: any visitor's page can send one, with its own text.

**Reading them:** `topErrors(db, { from, to, app?, source?, release? })` → groups by count with `first_seen`,
`last_seen`, `releases` and the latest sample; `errorSamples(db, { from, to, fingerprint })`. Over HTTP:
`section=errors` on the health route (`&fingerprint=` for one group's samples; `&detail=1`, the Ops page's, adds
`seen_before`, whether the fingerprint was counted before the window, and `trend`, its count per minute or, over 6
hours, per hour).

Cost: about 5 µs to record an error on top of formatting its stack, which anything that logs the error pays
anyway (another 5 µs). An error loop keeps one sample a minute and bounded caches (1,000 entries each).

**One fix to E2:** after a route passes an error to `next()`, Express resets `req.params`, so a 500 from an `:app`
route lost its app. `appOf` now reads `:app` from the path against the matched template.

## Health endpoint (E7)

`GET /_dms/health` (and `HEAD`), no sign-in, for an external uptime monitor (`src/health`;
`planning/tasks/current/observability-e7-health-endpoint.md`). **200 `{"status":"ok"}`** when the DMS
(`DMS_DB_ENV`) and auth (`DMS_AUTH_DB_ENV`) databases each answer `SELECT 1` within 2 s, otherwise **503
`{"status":"unavailable"}`**; a server that is down doesn't answer at all. Nothing else is in the answer (no version,
host, database or error); which database failed is logged once per change of state. Cached 5 s, with concurrent
requests sharing one check, so any polling rate costs at most two `SELECT 1` every 5 s. `Cache-Control: no-store`.

Mounted first after the telemetry middleware, before the hub redirect, CORS, auth and the hosted sites, so every
host answers it alike (a site's own `/health` page is untouched: the path is under `/_dms/`). Point the monitor at
`https://<any served host>/_dms/health`, expecting 200. DAMA databases aren't checked.

## Product events (E5)

What signed-in users do, per app (`src/telemetry/usage.js`; `planning/tasks/current/observability-e5-product-events.md`).

- **`user_events`**: app × user id × event × row kind → count, per minute per process. Kept
  `DMS_TELEMETRY_USER_ID_DAYS` (90), with no hourly rollup. That setting caps **every** table holding a user id (D7).
- **Events are named by the formats**: a row write by the verbs its rule needs, whoever writes it
  (`routes/auth/judge.js` `verbsFor`, put on the decision as `needs`), joined with `+`. A publish is
  `publish-page` (or `edit-page+publish-page` when it also edits); a write with no rule, by its op. No type is named
  in the server; a new pattern's verbs become its events.
- **Counted when the write commits**: the guard (`assertDataWrite`) notes the write on the request's `reqMeta`;
  `appendChangeLog` (and `/sync/push`) count it in `afterCommit`. A rollback counts nothing, a cascade's rows aren't
  counted, an edit that changes nothing isn't a write.
- **Not row writes**: `sign-in` (password login), `session` (a token renewal: the client renews on each load, so
  readers who never write count as active), `upload` (the DMS file upload route).
- **Daily totals** (the telemetry job, once per closed UTC day, 1 year, no user ids): `usage_daily` (events and
  distinct users per event), `active_users_daily` (DAU, WAU, MAU, new users = not seen in the id period before),
  `cohorts_weekly` (12-week retention, rebuilt while a cohort week is inside the id period, then frozen).
- **Read**: `GET /dms-admin/_telemetry/usage?app=&days=30` or `&from=&to=` (`all-sites`; D-E5-2): `active`, `events`, `cohorts`,
  and `users` (the most active, with emails from the auth DB) while the window is inside the id period; `live`:
  distinct people so far today (UTC) and in the last 7 / 30 days, from the raw rows (null past the id period).
- `DMS_TELEMETRY_USAGE=off` stops it; `DMS_TELEMETRY_USER_IDS=off` keeps counts without ids (users then read 0).
- **`session_links`** (append, `links: true`, the id period): app × the tracker's `session_id` × `user_id`, the link
  between a browser's analytics session and a signed-in user, so the app's pageviews and UI events can be read per
  user (join `session_id` with the app's analytics table). The server writes it from a **verified token**: the auth
  pattern sends `dmsAnalytics.session()` as `analytics_session` with the password sign-in and each token renewal
  (`POST /login`, `POST /auth`); the browser never claims an id. Once per app, session and user per process an hour.
  `DMS_TELEMETRY_USER_IDS=off` stores no link at all; sign-out calls `dmsAnalytics.reset()`, so the next pageviews
  start a new session. The analytics table itself stays anonymous (D3).

## Alerts (E8)

Email to `DMS_ALERT_EMAILS` (a comma list) through the server's SMTP sender (`SMTP_*`), when the telemetry crosses a
threshold (`src/telemetry/alerts.js`; `planning/tasks/current/observability-e8-alerts.md`). Off when the list is
empty, SMTP isn't configured, or `DMS_ALERTS=off`; the start log says which.

- **Every minute**, 20 s past the boundary, over the last 5 closed minutes, read from the database (so all processes
  on one Postgres count). One process sends: the holder of the `alerts:runner` lease in `job_state`.
- **Conditions** (fire, then resolve): `error_rate` (5xx share > `DMS_ALERT_ERROR_RATE`, 0.05), `latency` (p99 of
  `api` / `graph` / `sync` / `ssr` > `DMS_ALERT_P99_MS`, 5000), both only with ≥ `DMS_ALERT_MIN_REQUESTS` (50);
  per process `loop:` (event-loop p99 > `DMS_ALERT_LOOP_MS`, 500) and `heap:` (> `DMS_ALERT_HEAP_PCT`, 85 % of the
  limit); per Postgres pool `pool:` (waiting in > `DMS_ALERT_POOL_WAITING_PCT`, 25 %, of samples).
- **Events** (once): `restart:` a process started where the one before stopped without a clean shutdown (a SIGTERM
  writes a `stopped:` marker; `DMS_ALERT_RESTARTS=all|unclean|off`; processes told apart by `process_metrics.started_ms`,
  since a container's host and pid repeat); `new_error:` an E4 group not seen in the 90 days before the window (10
  named per mail; server groups only, not browser errors).
- **One email per tick** with every change; a condition firing again within `DMS_ALERT_COOLDOWN` (30m) of its last
  "firing" mail waits; at most `DMS_ALERT_MAX_PER_HOUR` (12) mails an hour. State (`alert:<key>`) is written only
  after a send succeeds, so a failed send is retried next tick.
- The mail has route templates, apps, hosts and scrubbed error messages: no stacks, no user ids.
- `GET /dms-admin/_telemetry/alerts` (settings, last tick, each alert's state with its `title`, the line the mail
  said) and `POST /dms-admin/_telemetry/alerts/test` (one test mail to the list), both `all-sites`.

## Ops round 2 (E9)

`planning/tasks/current/observability-e9-ops-round-2.md`. All routes `all-sites`, under `/dms-admin/_telemetry/`.

- **Releases** (`telemetry/releases.js`): each process notes its start 5 s after boot (`job_state`
  `start:<host>:<started_ms>`, release and pid, kept a year). `GET releases` lists the starts in the window, each a
  new release or a restart of the same one, with the hour before and after (requests, 5xx, p95). The Ops charts
  draw them as markers (▲ a new release). A start is compared with the last one of the same server name
  (`DMS_SERVER_NAME`, else `DMS_ALERT_NAME`, else the host name), never the host: each deploy's container has a new
  host name. `deploy/hub_deploy.sh` passes the hub's name and `DMS_RELEASE=<template commit>+<dms commit>`.
- **Objectives** (`telemetry/slo.js`): per app or `*`, "target share of requests succeed within latency_ms" over 30
  days. A bad request is a 5xx or slower than the limit (from the duration histogram; the limit must be one of its
  bounds ≥ 250 ms), never more than the row's requests; `api` / `graph` / `sync` / `ssr` only. Burn rate = bad
  share / allowed share over 5 m, 30 m, 1 h, 6 h; the alert `slo:<app>` fires when 1 h and 5 m are both > 14.4, or
  6 h and 30 m both > 6 (the SRE workbook's pairs). `GET slo`, `POST slo` {app, target, latency_ms}, `POST slo/remove`.
  E8's static `error_rate` / `latency` stay as a backstop.
- **Background jobs** (`telemetry/damaTasks.js`): read live from every DAMA config's `data_manager.tasks` and
  `task_schedules` (nothing recorded): queued, running, oldest waiting, stuck (> `DMS_ALERT_TASK_STUCK`), done /
  failed in the window by worker (median, longest), the last 10 failures, late schedules. Ages are the database's
  own clock. Alerts: `task_queue:<env>` (condition), `task_stuck:` / `task_failed:` / `schedule_missed:` (events,
  once each). `GET jobs`.
- **Sign-in security** (`telemetry/security.js`): the auth database's `failed_logins`, by reason and bucket, the
  busiest addresses with their reasons, "accounts under attack" (the accounts tried most that exist in `users`;
  anything else typed in the email box is only counted, since people type a password there by mistake), whether the
  lockout holds each address / account now (its own rule, mirrored), sign-ins. Alert `failed_logins` over
  `DMS_ALERT_FAILED_LOGINS` in 5 minutes. `GET security`; `GET security/attempts?ip=|account=` lists one address's
  or one real account's failures, newest first (200 at most; an unknown account is refused, and in an address's
  list shows as null).
- **Page speed** (`telemetry/vitals.js`, table `web_vitals`): `public/analytics.js` watches LCP, INP, CLS and TTFB
  with buffered `PerformanceObserver`s (no polling, no library) and sends them once, with the page-hidden beacon;
  the collector applies the error drops (crawlers, dev hosts, foreign hosts) and 60 a minute per IP. A value the
  browser didn't measure is not stored. Pages fold ids like E2's routes; devices `mobile` / `desktop`. `GET vitals`:
  p75 with Google's verdicts, overall, per page, per device.
- **Capacity** (`telemetry/capacity.js`, append table `capacity_daily`, 400 days): database sizes (Postgres
  `pg_database_size` and the 10 largest tables, the telemetry schema; SQLite file + WAL), each physical database once,
  and the server's disk (`statfs` of its working folder). Snapshot once a day by the jobs; `GET capacity` measures
  now (the Ops page asks on opening and on "Measure again", not each minute), with growth a day and days until the
  disk is full.
- **Alert actions**: `POST alerts/ack` {key} ("I'm on it", firing alerts only), `POST alerts/silence` {key, minutes}
  (0 unsilences): a silenced alert is still evaluated and recorded, not mailed. `GET alerts/history`: every
  change, from the append table `alert_events`. Each condition carries "What to do" lines (`RUNBOOK`) in the mail and
  on the page, plus `DMS_ALERT_RUNBOOK_URL`.
- The health route gains `section=samples` (error samples in a window), which the Ops page's "What happened" card
  shows when narrowed to 3 hours or less, beside the slow queries.

## The Ops page (E6)

The admin pattern's **Ops** entry (`patterns/admin/pages/ops.jsx`; `planning/tasks/current/observability-e6-ops-page.md`)
shows all of the above on one page, for a person the site row names for `all-sites` (`dms-manager/auth/admin.js
siteHoldsNamed`); it reads the routes here through `api/index.js dmsTelemetry`, reloads each minute, and writes nothing
but the alert test mail.
- The server being **down** isn't alerted from inside it: that's the uptime monitor on `/_dms/health` (E7).

## Settings

`DMS_TELEMETRY`, `DMS_TELEMETRY_USER_IDS`, `DMS_TELEMETRY_MAX_KEYS`, `DMS_TELEMETRY_MAX_APPEND`,
`DMS_TELEMETRY_FLUSH_MS`, `DMS_TELEMETRY_HTTP`, `DMS_TELEMETRY_PROCESS`, `DMS_TELEMETRY_DB`,
`DMS_TELEMETRY_SLOW_MS`, `DMS_TELEMETRY_SLOW_MAX`, `DMS_TELEMETRY_FALCOR`, `DMS_LOG_GRAPH`, `DMS_TELEMETRY_ERRORS`,
`DMS_RELEASE`, E5's `DMS_TELEMETRY_USAGE`, `DMS_TELEMETRY_USER_ID_DAYS`, and E8's and E9's `DMS_ALERTS`, `DMS_ALERT_*`:
`documentation/dms-server-env.md`.

**An `int` measure is rounded when written**: Postgres stores it as `BIGINT`, and one fraction would fail the whole
minute's insert. Declare `{ type: 'real' }` for anything fractional (ms, MB).

## Tests

`npm run test:telemetry` (SQLite, in `npm test`), `npm run test:pg:telemetry` (Docker), `npm run bench:telemetry`.
Server health: `npm run test:telemetry-http` (in `npm test`), `npm run test:pg:telemetry-http`,
`npm run bench:telemetry-http`. Inefficiencies: `npm run test:telemetry-db` (in `npm test`),
`npm run test:pg:telemetry-db`, `npm run bench:telemetry-db`. Errors: `npm run test:telemetry-errors` (in `npm test`),
`npm run test:pg:telemetry-errors`. Alerts: `npm run test:telemetry-alerts` (in `npm test`),
`npm run test:pg:telemetry-alerts`. Ops round 2 (E9): `npm run test:telemetry-ops` (in `npm test`),
`npm run test:pg:telemetry-ops`. Product events: `npm run test:telemetry-usage` (in `npm test`),
`npm run test:pg:telemetry-usage`.
