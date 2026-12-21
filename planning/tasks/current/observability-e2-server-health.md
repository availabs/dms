# Observability E2: server health, request rate, errors and latency per route, and process saturation

**Initiatives:** [plat_observability](../../../../../planning/initiatives/plat_observability.md) (primary), [mny_its_security_remediation](../../../../../planning/initiatives/mny_its_security_remediation.md) · **Status:** built · **Release:** review — owner review and commit; deploy dms-server; the real-data `perf/` run (needs a garage backup restored locally) · **Created by:** ssangdod@albany.edu · **Edited by:** —

**Project:** DMS library (dms-server) · **Topic:** dms-server · **Started:** 2026-12-15

## Objective

Answer **"how is our server holding up, and is it behaving well?"** with Google SRE's four golden signals, recorded through the E1 writer (`src/telemetry`, `documentation/telemetry.md`):

- **RED per route** (Rate, Errors, Duration): every HTTP request, counted per minute by app, method, route template and status class, with a latency histogram.
- **USE per process** (Utilization, Saturation, Errors): CPU, memory, event-loop delay, garbage collection, database pool use, WebSocket and sync-room counts, sampled every 10 seconds.
- A small **read API** that turns the rows into the golden signals (rate, error rate, p50/p95/p99, saturation) for a window. E6's Ops page and B3's alerts read through it.

This is the first task that records something on the request path, so it's also where the **real-data budget check** happens. E1 moved its `perf/` baseline and multi-tenant run here (proposed 2026-12-15).

Binding decisions: T0 D1 (`telemetry` schema), D2 (retention: raw 30 days, hourly 1 year), D4 (≤ 0.1 ms p99 added per request; flush ≤ 50 ms of event-loop time a minute; tracker unchanged here), §5 (real data; multi-tenant, SSR and sync modes). No user identity in this task: server metrics are keyed by route, not by person.

## Scope

**In:**
- `src/telemetry/http.js`: the request middleware and the route-template rules.
- `src/telemetry/process.js`: the 10-second sampler.
- `src/telemetry/read.js`: golden signals for a window, from raw or hourly rows.
- `GET /dms-admin/_telemetry/health`: the read API over HTTP, AVAIL only, beside E1's status route.
- Small accessors the sampler needs: the open database pools (`src/db/index.js`) and the sync WebSocket counters (`routes/sync/ws.js`).
- Tests, a micro-benchmark of the middleware, and the real-data `perf/` run.

**Out:**
- Falcor path-level timing, response sizes, database query statistics, sync delta sizes (E3).
- Errors' stacks and grouping (E4). E2 counts 5xx responses, nothing more.
- The Ops page (E6) and alerts (B3). E2 only proposes their thresholds (§6).
- Removing the `[graph]` console line per request (see §7: measured here, decided in E3).

## Current State

- **Pipeline order** (`src/index.js`): `compression` → `primaryRedirect` → the analytics collector (`/_dms/visits`) → `createSitesMiddleware` (static files of hosted sites, by Host) → body parsers → CORS/`OPTIONS` → `requestIp` → the request-timeout middleware (30 s; `/graph` 120 s; a data type's `longRoutes` exempt; answers 408) → the request logger → `/files` static → JWT → the REST routes → `/graph` (a `finish` hook that `console.log`s `[graph] METHOD path…` for every request, then falcor-express) → sync REST (`createSyncRoutes`) → … → SSR (`mountSSR`: `app.use('*', …)` in dev and prod) → the 404 catch-all.
- **Express 4.21.** After routing, a matched route leaves `req.route.path` (the template, e.g. `/dms-admin/:app/access-log`) and `req.baseUrl` (a router's mount path). Middleware-only paths (static, SSR's `'*'`, the 404) leave no `req.route`.
- **App of a request:** `requestApp(req)` (`routes/auth/requestUser.js`) reads `dms_app` / `X-DMS-App`, which the client sends on API calls. A page or static file request names no app, only a Host: `appSettings/store.js appForHost(host)` resolves it, asynchronously (a tenant lookup on a hub).
- **Process numbers today:** `routes/sync/ws.js` logs `[sync-stats]` every `STATS_INTERVAL` (heap, RSS, WebSocket clients, rooms, yjs docs, broadcasts and their bytes) to the console and the request-log file. Nothing is stored or charted. Nothing reads event-loop delay, CPU, GC or pool use.
- **Pools:** each Postgres adapter holds a `pg.Pool` (`totalCount`, `idleCount`, `waitingCount`); `getDb` caches adapters per config name, with no accessor to list them.

## Proposed Changes

### 1. Tables (declared with `defineTable`, E1)

```js
defineTable('http_metrics', {
  kind: 'aggregate',
  key: ['app', 'kind', 'method', 'route', 'status_class'],
  measures: ['requests', 'errors', 'refused', 'timeouts', 'aborted', 'bytes_out'],
  histograms: ['duration'],                        // ms, request start → response finished
  retention: { raw: '30d', hourly: '1y' },
});
defineTable('process_metrics', {
  kind: 'aggregate',
  key: [],                                         // per host + pid (the writer adds them)
  measures: [
    'samples', 'cpu_user_ms', 'cpu_system_ms', 'gc_count', 'gc_major_count',
    { name: 'gc_ms', type: 'real' },
    { name: 'rss_mb', type: 'real', agg: 'max' }, { name: 'heap_used_mb', type: 'real', agg: 'max' },
    { name: 'heap_total_mb', type: 'real', agg: 'max' }, { name: 'external_mb', type: 'real', agg: 'max' },
    { name: 'loop_p99_ms', type: 'real', agg: 'max' }, { name: 'loop_max_ms', type: 'real', agg: 'max' },
    { name: 'active_handles', agg: 'max' },
    { name: 'ws_clients', agg: 'max' }, { name: 'sync_rooms', agg: 'max' }, 'ws_broadcasts', 'ws_broadcast_kb',
  ],
  retention: { raw: '30d', hourly: '1y' },
});
defineTable('pool_metrics', {
  kind: 'aggregate',
  key: ['pool'],                                   // the config name (dms-…, auth-…, a pgEnv)
  measures: ['samples', { name: 'total', agg: 'max' }, { name: 'idle_min', agg: 'min' },
             { name: 'waiting', agg: 'max' }, 'waiting_samples'],
  retention: { raw: '30d', hourly: '1y' },
});
```

- `status_class`: `2xx`, `3xx`, `4xx`, `5xx`. `errors` counts 5xx; `refused` counts 401 and 403 (the access log has the detail); `timeouts` counts 408; `aborted` counts responses the client closed before they finished (`close` without `finish`).
- `kind`: `api` (a matched REST route), `graph`, `sync`, `ssr`, `static`, `collector` (`/_dms/visits`), `unmatched`.
- About 3–10 keys per real route per app per minute, all far under the writer's 10,000-key cap. The cap's `__overflow__` key is the backstop if a rule below ever lets a raw value through.

### 2. The request middleware (`src/telemetry/http.js`)

Mounted **first** in `src/index.js`, before `compression`, so every request is timed, including static files, the collector, SSR and the 404:

```js
app.use(telemetryHttp.middleware());
```

Per request, all synchronous: `process.hrtime.bigint()` at the start, and one `finish` and one `close` listener. On the first of the two: work out the key, then one `count` and one `observe`. Nothing else, and nothing that allocates per request beyond the key object.

**Route templates. Never a raw URL** (`documentation/telemetry.md`):
1. `req.route` set: `(req.baseUrl || '') + req.route.path`, method and kind `api` (or `sync` under the sync router's mount, `graph` for `/graph`). A RegExp path is `String()`'d.
2. `/graph`: route `/graph:<falcor method>` (`get` / `set` / `call`) from `req._falcorContext`, else `/graph:unknown`. The paths inside are E3's.
3. The hosted sites' static middleware: route `[static <ext>]` (`.js`, `.css`, image, font, `.html`, other).
4. The SSR handler: route `[ssr]`, kind `ssr`. (Per-pattern SSR timing, if wanted, comes later, as a template from the SSR router's own match.)
5. The collector: `/_dms/visits`, kind `collector`.
6. Nothing matched: `[unmatched]`, kind `unmatched` (scanners and bots hitting random paths must not create keys).

How 3–5 are told apart, without the core naming a route: each of those middlewares sets `req.telemetryRoute = { kind, route }` (one line each). The middleware reads it if `req.route` isn't set. That's an extension point, recorded in `documentation/extension-points.md`. A data type's own routes are matched routes and need nothing.

**App:** `requestApp(req)`, else a **synchronous** host-to-app cache: a `Map` filled off the request path. On a miss, record `''` and start `appForHost(host)` without awaiting it, so the host's next request is attributed. Entries expire after 10 minutes and are capped at 1,000 hosts. Multi-tenant: each tenant's Host resolves to its own app.

**Bytes out:** `res.getHeader('content-length')` when set; streamed and compressed responses without it count 0. This is a rough number, not a promise; E3 measures Falcor payloads exactly.

### 3. The process sampler (`src/telemetry/process.js`)

An `unref`'d 10-second interval, started by `activate()`:
- **CPU:** `process.cpuUsage(prev)` deltas (user and system ms).
- **Memory:** `process.memoryUsage()` (RSS, heap used/total, external).
- **Event-loop delay:** `perf_hooks.monitorEventLoopDelay({ resolution: 10 })`: p99 and max each sample, then `reset()`. This is the saturation signal for Node: over ~100 ms, every request waits behind the work in progress.
- **GC:** a `PerformanceObserver` on `gc` entries: count, total ms, major collections.
- **Handles:** `process.getActiveResourcesInfo().length`.
- **Sync:** a `stats()` accessor added to `routes/sync/ws.js` (clients, rooms, broadcast count and KB since the last call), reusing the counters `[sync-stats]` already keeps.
- **Pools:** a `listPools()` accessor added to `src/db/index.js` (config name → `pg.Pool` for each open Postgres adapter): total, idle, waiting. `waiting_samples` counts samples with anyone waiting: sustained waiting means requests queue for a connection.

The sampler's own cost is one sample every 10 s (microseconds); it's in the E1 status route's numbers.

### 4. The read API (`src/telemetry/read.js`, `GET /dms-admin/_telemetry/health`)

```js
read.golden(db, { from, to, app?, route?, by: 'route' | 'app' | 'minute' | 'hour' })
// → [{ key…, requests, rate_per_min, errors, error_rate, refused, timeouts, p50, p95, p99 }]
read.saturation(db, { from, to })   // → per process: cpu %, rss, heap, loop p99/max, gc ms/min, pools, ws
```

- It reads raw rows for windows within 30 days (minute grain), and `_hourly` rows beyond that. It sums histogram buckets in JS and estimates percentiles with `histogram.percentile` (E1).
- The HTTP route is AVAIL only, like E1's status route. Query: `minutes` (default 60), `app`, `by`.
- Per-app reads: `app` filters to that app's rows (D3: reports stay per app). Process and pool numbers are server-wide and AVAIL only.

### 5. Modes (§5 of T0)

- **SSR:** server-rendered requests are timed as `ssr`. A page's hydration fetches afterwards are separate `api`/`graph` requests. They aren't double-counted as the page, because each request is counted once, by its own kind.
- **Multi-tenant:** the host cache resolves each tenant; API calls carry `X-DMS-App`. A test checks that one tenant's requests never land under another app.
- **Sync:** the sync REST routes are kind `sync`. WebSocket upgrades bypass Express, so their health is the sampler's `ws_*` and `sync_rooms`. Telemetry writes never touch `change_log` (E1).

### 6. Thresholds proposed for E6 and B3 (not used in E2)

| Signal | Watch | Act |
|---|---|---|
| Event-loop p99 | > 50 ms for 5 min | > 100 ms for 5 min |
| Error rate (5xx / all, a route with ≥ 50 req/min) | > 0.5% | > 2% |
| Latency p95, any route with ≥ 10 req/min | 2 × its 7-day median | 4 × |
| Pool waiting | any sample, 3 min in a row | waiting in > 50% of samples for 5 min |
| Heap used / heap limit | > 75% | > 90% |
| Timeouts (408) | any | > 5 a minute |

### 7. The `[graph]` console line

Every `/graph` request `console.log`s a line (`src/index.js`). E2 measures its cost on the real-data rig, with telemetry on and the line on or off, and records it here. E3 decides whether to keep, sample or drop it, since that's an inefficiency finding and the first one this data shows.

## Implementation (2026-12-15)

Built and tested: 13 checks pass on SQLite (`npm run test:telemetry-http`, now in `npm test`) and on Postgres
(`npm run test:pg:telemetry-http`, a fresh Docker container); E1's suite still passes on both (19, with one new
check); `test-transaction-guard`, `test-schema-drift` and `test-sites` pass.

**Live check.** A scratch dms-server (scratchpad copy, SQLite `cli-test` config only, port 3457): `/` → `api /`,
the status route's 401 → `refused`, `/graph` → `/graph:get` (a 500 for an empty request: `errors`), two random paths
→ one `[unmatched]` row with 2 requests, `/sync/delta` → `sync`; `process_metrics` with 6 samples a minute;
`writer_stats` at most 1.6 ms busy, no failed flush; SIGTERM still flushes.

**Found on the way:**
1. **An `int` measure fed a fraction failed the whole Postgres flush.** `cpu_user_ms` was declared `int`; CPU deltas
   are fractional; Postgres refused the `BIGINT` and the minute was dropped (SQLite stored it silently). Fixed at
   both levels: the CPU measures are `real`, and the writer now rounds every `int` measure when it builds rows, so a
   wrong declaration can't lose a minute. Regression test in `test-telemetry.js`.
2. **Event-loop delay read ~11 ms on an idle server**: `monitorEventLoopDelay` includes its own 10 ms timer interval.
   The sampler subtracts it, so the §6 thresholds mean delay beyond normal.

**Deviations from the plan above:**
1. A request the client abandons is keyed with status class `aborted` (as well as the `aborted` measure), so its
   duration doesn't mix with answered requests'.
2. The sampler is started by `src/index.js`, not `activate()` (circular require). Added measure `heap_limit_mb`, so
   `heap_pct` can be read (§6 "heap used / heap limit").
3. Hosted sites mark the request inside `sites/index.js`, only when a site matches: a global mark before that
   middleware would have labelled every later request `site`. SSR uses `mark('ssr')` before `mountSSR`, since every
   request still unanswered there is SSR's; its assets (a file extension) key as `static [static js]`.
4. `app` also comes from a matched route's `:app` parameter (the admin routes name it there).
5. Reads: `by` also takes `kind`, `status` and `all`. Saturation's `cpu_pct` is CPU time over sampled time, per process.

## Real-data run (2026-12-16)

**Rig.** Garage's 2026-12-16 backups (content `backup_2026-12-16_00:03:59`, auth `backup_2026-12-16_00:00:02`),
downloaded read-only with the owner's OK and restored into a scratch container (`postgres:16`, `127.0.0.1:55432`,
`pg_stat_statements` preloaded): `dms` without its log tables' data, `dms_mitigat_ny_prod` (4 GB),
`dms_npmrdsv5` (367 MB), `dms_hub`, and the auth database; 70 s. A scratch copy of dms-server (the committed E2
code, `NODE_ENV=production`, only the scratch configs; no DAMA configs, so DAMA-backed sections load nothing and
nothing reaches production) served production SPA builds of devmny and devtny by Host (hosted sites), built with
`VITE_API_HOST=http://api.localhost:3460`. Chrome ran with a PAC file sending every `*.availabs.org` request to a dead
proxy. `livekit-client` is declared but not installed in this checkout, so the perf builds stubbed it (chat calls
only). Each comparison: four runs alternating telemetry on / off (`DMS_TELEMETRY=off`), a fresh server each, 20 pages
× 3 repetitions (warm, click, journey), the same pages each run; the server process's CPU time per run from `/proc`.

**Found: the event-loop monitor cost 0.6% of a core.** First MitigateNY comparison: pages unchanged, but server CPU
+8% with telemetry on (13.4 / 13.7 s vs 12.9 / 12.3 s per run). An idle server showed all of it: 1.11 s of CPU per
165 s on vs 0.14 s off; with only `DMS_TELEMETRY_PROCESS=off`, 0.09 s per 90 s. In plain Node,
`monitorEventLoopDelay({ resolution: 10 })` alone costs 6 ms of CPU a second (100 wake-ups); at 100 ms, 0.7 ms; the GC
observer, nothing. **Fixed:** `LOOP_RESOLUTION_MS` 10 → 100 (`process.js`; delays still read to the nanosecond, 10
readings a second, enough for the 50 / 100 ms thresholds of §6). The sampler test's stall is now 300 ms after a
120 ms wait (it must cover a whole interval). Idle after the fix: 0.19 s per 90 s on vs 0.10 s off (0.1% of a core).

**MitigateNY (MitigateNY_2025, SPA), after the fix:**

| | run 1 on | run 2 off | run 3 on | run 4 off |
|---|---|---|---|---|
| server CPU per run | 12.7 s | 13.0 s | 13.0 s | 13.0 s |
| warm Complete, median page | 889 ms | 908 ms | 887 ms | 882 ms |
| click Complete, median page | 366 ms | 339 ms | 335 ms | 321 ms |
| journey, 8 clicks | 4.72 s | 4.39 s | 4.52 s | 4.66 s |

`dms perf compare` calls 20 / 20 and 18 / 20 warm pages "no change" (the rest faster), no click page slower. The
journey moves ±0.3 s both ways between runs of the same setting. **No difference beyond run-to-run noise.**

**TransportNY (npmrdsv5, devtny build, SPA).** `landing` has one published page, so the comparison used
`platform_docs` (20 of 90 pages): `dms perf compare` calls every page "no change" in both pairs (warm median 719 →
711 ms and 711 → 722 ms, click 97 → 96 and 98 → 98 ms, journey 3.31 → 3.31 s and 3.29 → 3.31 s). Server CPU per run
read 10.2 / 10.4 s on vs 9.8 / 9.75 s off, so it was settled directly:

**Per-request cost, direct load** (30,000 keep-alive requests, 10 at a time, fresh server each, three on / off
pairs): a static file 2.58 vs 2.55 s of CPU, the API root 1.28 vs 1.25 s, i.e. **~1 µs of CPU per request**, inside
noise (the browser runs' CPU spread is ±5% between runs of the same setting).

**Writer at real load** (15 minutes of the on runs, ~4,500 requests a run): 34,656 records, 0 dropped, 0 failed
flushes; ≤ 16 keys a minute (one site); `busy_ms` ≤ 2.2 ms a minute, `max_block_ms` 1.2 ms (budget 50 ms a minute);
recording 5.6 µs on average, 12.7 µs at most. Pools never waited.

**`[graph]` line:** 1,457 lines in one 165 s run (~9 a second, avg 106 bytes, max 673: ~1 KB a second for one
visitor). Writing one costs 1.9 µs p50 / 5.4 µs p99 (to a file; the same to a pipe). Its CPU is negligible; its cost
is log volume, which `falcor_metrics` (E3) replaces. E3 D-E3-2 (off by default) stands on that.

**Found: attribution gaps** (http_metrics, on runs):
- hosted-site requests (static files, the page itself: 9,887) carry no app. The sites middleware knows the site
  folder, not the app; `site.json` has no `app` (deploy.mjs writes `hosts`, `live`, `history`). Fix: deploy writes
  the site's `VITE_DMS_APP` into `site.json` and `sites/index.js` sets it on the request.
- 38% of `/graph` requests (2,332 of 6,069) carry no app: the site-level Falcor model
  (`render/spa/dmsSiteFactory.jsx:451`, the site / pattern / theme loads) isn't tagged with `dms_app`; only
  `dmsPageFactory`'s per-pattern models are. Tagging it also changes what the access log and `requestUser` read as
  the request's site. **Owner, 12-16: not yet.** Left untagged; those requests stay unattributed.
- `/track/visit` (639) names its app in the body, which telemetry doesn't read: the collector could mark it.

## Files Requiring Changes

- [x] `packages/dms-server/src/telemetry/http.js`: new; middleware, route-template rules, host-to-app cache, the table
- [x] `packages/dms-server/src/telemetry/process.js`: new; sampler, the two tables
- [x] `packages/dms-server/src/telemetry/read.js`: new; `golden`, `saturation`
- [x] `packages/dms-server/src/telemetry/routes.js`: `GET /dms-admin/_telemetry/health`
- [x] ~~`telemetry/index.js`: `activate()` starts the sampler~~ → `src/index.js` starts it beside the jobs (index.js requiring process.js would be circular); `index.js` now rounds `int` measures (deviation 3)
- [x] `packages/dms-server/src/index.js`: the middleware first; `mark('ssr')` before the SSR mount; the sampler started
- [x] `packages/dms-server/src/sites/index.js`: sets `req.telemetryRoute` when a site matches. The collector needed nothing: it is a matched route (`/_dms/visits`, kind `api`)
- [x] `packages/dms-server/src/db/index.js`: `listPools()`
- [x] `packages/dms-server/src/routes/sync/ws.js`: `stats()` accessor
- [x] `packages/dms-server/tests/test-telemetry-http.js` (+ `-pg`), `tests/bench-telemetry-http.js`; `package.json` scripts; `test-telemetry-http.js` in the `test` chain
- [x] `documentation/telemetry.md` (the HTTP and process tables, the read API), `documentation/extension-points.md` (`req.telemetryRoute`), `documentation/dms-server-env.md` (`DMS_TELEMETRY_HTTP`, `DMS_TELEMETRY_PROCESS`: per-feature off switches)
- [x] `tests/CLAUDE.md`: rows for the new tests

## Testing Checklist

Unit and integration (an Express app over HTTP, fake clock, SQLite + Postgres):
- [x] A matched route is keyed by its template (`/dms-admin/:app/access-log`, never `/dms-admin/siteA/access-log`); a router's mount path is included
- [x] `/graph` keyed by Falcor method; static by extension class; SSR as `[ssr]`; the collector; 200 random paths make one `[unmatched]` key
- [x] Status classes; `errors` = 5xx, `refused` = 401/403, `timeouts` = 408 (the timeout middleware's own answer); a client abort counts `aborted` once, never twice with `finish`
- [x] Duration histogram: a route that sleeps 120 ms lands in (100, 250]
- [x] App: `X-DMS-App` wins; a page request by Host is attributed after the host cache fills; a hub tenant's requests never land under another app
- [x] Sampler: CPU, memory, loop delay (a 200 ms busy loop shows in `loop_max_ms`), GC count after `global.gc()` (`--expose-gc`), pools (a held connection shows in `waiting`), ws stats
- [x] `DMS_TELEMETRY_HTTP=off` / `DMS_TELEMETRY_PROCESS=off` / `DMS_TELEMETRY=off` each stop their part
- [x] Read API: rate, error rate and p95 on known rows match hand-computed values; hourly rows used beyond 30 days; per-app filter; 401/403/200
- [x] `change_log` unchanged after a burst of requests and a flush

Budget (D4), on the realistic rig (E1 §8, a site restored from garage's backup, never production):
- [x] Micro-benchmark: the middleware adds ≤ 0.1 ms p99 per request → **2.7 µs** p99 (p50 1.6 µs), 2,000 live keys, three runs. End to end on a local Express app the difference is inside run-to-run noise (p50 47–48 µs without, 48–50 µs with)
- [~] `perf/` on MitigateNY and a TransportNY site, SPA and SSR, telemetry on vs off: no difference beyond run-to-run noise (carried from E1); results recorded here as the baseline → SPA done on both (no difference; one fix found, see Real-data run); SSR: attribution checked (12-19, below), the on/off timing comparison not run
- [x] Multi-tenant: a hub tenant's run is attributed to its app only (carried from E1). 12-19, an SSR build of this tree (`deploy/build_ssr.mjs` into a scratch folder, `NODE_ENV=production DMS_SSR=1`, API baked as `api.localhost`, production hosts blocked), the rig as a hub with
  `npmrdsv5` as tenant `tny`: 40 server renders plus hydrated loads on both hosts → `[ssr]` 34 under
  `mitigat-ny-prod`, 28 under `npmrdsv5`, 2 with no app (each host's first request, before the host cache fills, as
  designed); no SSR errors. p50 59 ms / 29 ms, p95 1,082 ms (the hub's first cold renders) / 126 ms
- [x] The `[graph]` line's cost measured and recorded (§7) → ~2 µs a line, ~1 KB/s of log per visitor (Real-data run)
- [x] `writer_stats` during the `perf/` run: `busy_ms` and `max_block_ms` within budget at real load; keys per minute recorded → busy ≤ 2.2 ms/min, block 1.2 ms, ≤ 16 keys/min
