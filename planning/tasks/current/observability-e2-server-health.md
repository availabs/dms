# Observability E2: server health, request rate, errors and latency per route, and process saturation

**Initiatives:** [plat_observability](../../../../../planning/initiatives/plat_observability.md) · **Status:** next · **Created by:** ssangdod@albany.edu · **Edited by:** —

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

## Files Requiring Changes

- [ ] `packages/dms-server/src/telemetry/http.js`: new; middleware, route-template rules, host-to-app cache, the table
- [ ] `packages/dms-server/src/telemetry/process.js`: new; sampler, the two tables
- [ ] `packages/dms-server/src/telemetry/read.js`: new; `golden`, `saturation`
- [ ] `packages/dms-server/src/telemetry/routes.js`: `GET /dms-admin/_telemetry/health`
- [ ] `packages/dms-server/src/telemetry/index.js`: `activate()` starts the sampler
- [ ] `packages/dms-server/src/index.js`: mount the middleware first; `req.telemetryRoute` on the collector, sites and SSR mounts (or in their modules)
- [ ] `packages/dms-server/src/sites/index.js`, `routes/analytics/index.js`, the SSR mount in `src/index.js`: set `req.telemetryRoute`
- [ ] `packages/dms-server/src/db/index.js`: `listPools()`
- [ ] `packages/dms-server/src/routes/sync/ws.js`: `stats()` accessor
- [ ] `packages/dms-server/tests/test-telemetry-http.js` (+ `-pg`), `tests/bench-telemetry-http.js`; `package.json` scripts; `test-telemetry-http.js` in the `test` chain
- [ ] `documentation/telemetry.md` (the HTTP and process tables, the read API), `documentation/extension-points.md` (`req.telemetryRoute`), `documentation/dms-server-env.md` (`DMS_TELEMETRY_HTTP`, `DMS_TELEMETRY_PROCESS`: per-feature off switches)
- [ ] `tests/CLAUDE.md`: rows for the new tests

## Testing Checklist

Unit and integration (an Express app over HTTP, fake clock, SQLite + Postgres):
- [ ] A matched route is keyed by its template (`/dms-admin/:app/access-log`, never `/dms-admin/siteA/access-log`); a router's mount path is included
- [ ] `/graph` keyed by Falcor method; static by extension class; SSR as `[ssr]`; the collector; 200 random paths make one `[unmatched]` key
- [ ] Status classes; `errors` = 5xx, `refused` = 401/403, `timeouts` = 408 (the timeout middleware's own answer); a client abort counts `aborted` once, never twice with `finish`
- [ ] Duration histogram: a route that sleeps 120 ms lands in (100, 250]
- [ ] App: `X-DMS-App` wins; a page request by Host is attributed after the host cache fills; a hub tenant's requests never land under another app
- [ ] Sampler: CPU, memory, loop delay (a 200 ms busy loop shows in `loop_max_ms`), GC count after `global.gc()` (`--expose-gc`), pools (a held connection shows in `waiting`), ws stats
- [ ] `DMS_TELEMETRY_HTTP=off` / `DMS_TELEMETRY_PROCESS=off` / `DMS_TELEMETRY=off` each stop their part
- [ ] Read API: rate, error rate and p95 on known rows match hand-computed values; hourly rows used beyond 30 days; per-app filter; 401/403/200
- [ ] `change_log` unchanged after a burst of requests and a flush

Budget (D4), on the realistic rig (E1 §8, a site restored from garage's backup, never production):
- [ ] Micro-benchmark: the middleware adds ≤ 0.1 ms p99 per request (expected a few µs), measured on a local Express app with and without it
- [ ] `perf/` on MitigateNY and a TransportNY site, SPA and SSR, telemetry on vs off: no difference beyond run-to-run noise (carried from E1); results recorded here as the baseline
- [ ] Multi-tenant: a hub tenant's run is attributed to its app only (carried from E1)
- [ ] The `[graph]` line's cost measured and recorded (§7)
- [ ] `writer_stats` during the `perf/` run: `busy_ms` and `max_block_ms` within budget at real load; keys per minute recorded
