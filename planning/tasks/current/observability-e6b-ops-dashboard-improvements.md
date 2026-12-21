# Observability E6b: Ops page charts, drill-down and one filter for the whole page

**Initiatives:** [plat_observability](../../../../../planning/initiatives/plat_observability.md) · **Status:** done: built and checked on the real-data rig (12-21) · **Created by:** ssangdod@albany.edu · **Edited by:** ssangdod@albany.edu

**Project:** DMS library (`src/dms` submodule) · **Topic:** patterns/admin + dms-server telemetry · **Filed:** 2026-12-21

## Objective

Owner, 2026-12-21, after using the E6 Ops page ([observability-e6-ops-page.md](./observability-e6-ops-page.md)) on the
rig: the latency chart had no hover. Fix that, and do every improvement suggested:

1. Time axis by time, gaps shown (it spaced the buckets the server returned evenly, so quiet hours vanished).
2. A requests and errors chart under the latency chart, sharing its hover (a second chart, not a second axis).
3. A sparkline and a change against the previous period in each server KPI tile.
4. The alert limits drawn on the charts.
5. **Log scale offered** (owner) beside linear, so one spike doesn't flatten the rest.
6. **Click to narrow** (owner: "excellent"): a click on a chart point, or a drag over a span, narrows the window;
   a click on an app (bar or table cell) sets the app filter.
7. **Filtering anything filters everything on the page** (owner): one window and one app filter drive every
   section, the People section included; where a table can't be filtered by app, the card says so.
8. Range, window and app in the URL, so a link shows the same view.
9. Errors: a "new" badge (not seen before the window) and a per-group trend.
10. A table view of the charts.

## Done already

- [x] Hover on the latency chart: crosshair snapping to the nearest point, one tooltip for every series, arrow keys
  (12-21, `ops.jsx` / `ops.theme.js`).

## Plan

Server (`dms-server/src/telemetry/`):
- [x] `routes.js`: `/health` and `/usage` take `from` / `to` (ms or ISO; ≤ 1 year, `from < to`) besides `minutes` /
  `days`; a series read answers its bucket size (`step_ms`), from `seriesStep()` in `read.js` (the same rule `golden` and `rowsOf` apply for http_metrics).
- [x] `read.js saturation`: the per-bucket series also carries pool waits (for the tile sparkline).
- [x] `read.js topErrors`: `seen_before` (the fingerprint has rows before `from`) and `trend` (count per bucket).
- [x] Not filterable by app, by design: `db_metrics` and `pg_statements` (no app column; adding one is a schema and
  cardinality change, not done here), process / pool stats (per process). Their cards say so while an app is picked.

Client (`patterns/admin/pages/`):
- [x] `opsTimeChart.jsx` (component only) + helpers in `opsChart.js`: time-placed lines or stacked bars, gaps,
  linear / log, threshold line, shared crosshair, click / drag to narrow, a table view.
- [x] `ops.jsx`: one filter state in the URL (`range`, `from`, `to`, `app`), a window chip to clear a narrowed
  window, every read scoped to it, previous-period read for the tile changes, People driven by the app filter,
  app names clickable, sections dimmed (not blanked) while reloading.

## Testing

- [x] Server: existing telemetry tests still pass (`test-telemetry-http.js`, `test-telemetry-errors.js`,
  `test-telemetry-usage.js` with `NODE_OPTIONS="--require ./tests/no-remote-dms.js"`), plus checks for `from`/`to`,
  `step_ms`, `seen_before`, `trend`.
- [x] Rig (real-data Postgres, `e5rig` on :3471 + Vite :5197): every range, a narrowed window, an app filter, log
  scale, table view, light and dark; the URL round-trips; no console errors.

## Progress

- 12-21: task filed, hover fixed.
- 12-21: built.
  - Server: `windowOf` in `routes.js` (`from` / `to` on `/health` and `/usage`), `seriesStep` + `step_ms`,
    `pool_waiting_pct` in the saturation series, `topErrors({ detail })` → `seen_before` + `trend`. `documentation/telemetry.md`
    updated. Telemetry http 13/13, errors 14/14 on SQLite and Postgres; usage 9/9 and alerts 13/13 on SQLite (alerts
    call `topErrors` without `detail`, so they pay nothing extra).
  - Client: `opsChart.js` (buckets, scales, labels, change), `opsTimeChart.jsx` (`OpsTimeChart`, `OpsSpark`), `ops.jsx`
    rewired; theme keys in `ops.theme.js`. The People section's own app picker is gone: it follows the page's app filter
    (this site's app while every app is shown).
  - Rig checks (light and dark): 1h / 24h / 7d; click on an hour narrows to it (read per minute), a drag narrows to a
    span, ✕ and Back undo it; app bar and table app names set the filter, Back undoes it; log scale with the p99 alert
    line (linear says when it's above the chart); table view; tooltip only on the chart under the pointer, crosshair on
    both; "new" badge and trend on errors; no console errors.
  - Found on the way: before this the 7d chart spaced the hours the server returned evenly, so the rig's quiet days
    vanished and one 1.9 s hour looked like a long slowdown.
  - Left: queries / Postgres statements / process stats still can't follow the app filter (no app column; a schema
    decision for the owner).
- 12-21: mockup `src/themes/tessera/design_system_v6/pages/admin-ops.html` brought in line (owner): window chip, tile
  trends and changes, both time charts with a gap, one crosshair, the tooltip, linear / log, chart / table, click or
  drag to narrow, clickable apps, error trend + "new", People following the page filter, and a state reference for a
  narrowed window with one app picked. The off-scale alert note moved out of the plot, on the page and in the mockup
  (it covered the 7d spike).
