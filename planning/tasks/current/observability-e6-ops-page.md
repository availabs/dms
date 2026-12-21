# Observability E6: the Ops page in the admin pattern

**Initiatives:** [plat_observability](../../../../../planning/initiatives/plat_observability.md) · **Status:** done: built and checked on the rig, multi-tenant and SSR included (12-19) · **Created by:** ssangdod@albany.edu · **Edited by:** ssangdod@albany.edu

**Project:** DMS library (`src/dms` submodule) · **Topic:** patterns/admin + dms-server telemetry · **Filed:** 2026-12-19

## Objective

One page where a server's operators see how it is doing: server health, where server and database time goes,
grouped errors, alerts, and what people do, per app. It reads what E1–E5 and E8 already record; it adds no new
recording. Design row E6 in [observability-design.md](./observability-design.md).

## Already decided

- **Lives in the admin pattern** (owner, 2026-12-19). **Mockup first** (owner, 2026-12-19).
- **Who sees it:** holders of `all-sites` on the site. The routes it reads already require that verb; owner 12-19:
  telemetry extends what `all-sites` opens, no new verb.
- **Users are per app, never one person across apps** (D3). Names only inside the id period (D7, 90 days).

## Mockup

`src/themes/tessera/design_system_v6/pages/admin-ops.html` (listed in `ds-nav.js` under Admin pages). It replaces
`ops-dashboard.html` (12-15), which was drawn before E2–E5 existed, in a separate "platform" frame, and with panels
the server can't fill (browser errors, page speed, bonus panels).

The admin frame follows the live sidenav (`patterns/admin/siteConfig.jsx getMenuItems`: Tenants, Sites, Settings and
its sub pages, Access), with **Ops** added after Sites. Each panel names the route it reads; the fields and the
shape of the sample numbers come from those routes run against the real-data rig (2026-12-19).

| Panel | Route | Fields |
|---|---|---|
| Alerts: firing and recent, test email | `GET /_telemetry/alerts`, `POST …/alerts/test` | E8 state per alert |
| Six numbers: requests/min, server errors, p95, loop delay, CPU, pool waits | `/_telemetry/health?by=all` + `saturation` | golden, saturation |
| Response time p50 / p95 / p99 | `health?by=hour` (`minute` for 1h) | golden by time |
| Requests by app | `health?by=app` | golden by app; "no app" shown as is (E2 attribution gaps) |
| Processes; pools | `health` → `saturation.processes`, `.pools` | CPU, RSS, heap, loop p99, GC, sockets / rooms, started |
| Routes, with queries and database share per request | `health?by=route` + `section=load` | golden by route, requestLoad |
| Falcor routes | `section=falcor` | calls, p95, paths per call, failed, total time |
| Live sync | `section=sync` | delta / push calls, changes, p95, too large |
| Database queries: as dms-server sees them / as Postgres sees them | `section=queries`, `section=pg`; a row opens `section=slow` | fingerprints, totals; pg_stat_statements |
| Errors, a row opens its samples | `section=errors`, `&fingerprint=` | groups; samples |
| Active today / week / month, new | `/_telemetry/usage?app=&days=` | `active` |
| What they did; most active people; cohorts | same | `events`, `users` (with emails), `cohorts` |
| Telemetry's own cost | `/_telemetry/status` | writer stats, jobs |

States drawn: an error group opened; a range past the id period (no names); telemetry off or no rows yet.

## Decisions (owner, 2026-12-19, admin pattern, Ops page) — all as drawn

- [x] **Sidenav:** a root entry after Sites, shown only to `all-sites` holders.
- [x] **Layout:** one page; its sections are sidenav anchors.
- [x] **Refresh:** the page reloads every minute while open.
- [x] **People:** opens on the app the admin is in, with a picker of every app that has usage.

## Notes for the build

- REST routes, not Falcor: read them the way other admin pages read server routes (to check: the Storage and
  Server plugins pages).
- The page shows the request's site (`X-DMS-App`) to the server: the gate is `all-sites` on that site.
- Tables and charts are themed through the admin pattern's theme (no Tailwind in markup).
- Perf: the page's reads on a real-data restore, in multi-tenant, SSR and sync modes (`feedback-perf-test-on-real-data-all-modes`).

## Build (2026-12-19, owner's go the same day)

- **Client gate:** `dms-manager/auth/admin.js` `ALL_SITES` + `siteHoldsNamed(user, siteAuthPermissions, perm, subdomain)`:
  the site's grants for the subdomain, `users.<id>` only, as the server's `siteHoldsNamed` (`*`, `<app> Admin` and
  groups never pass; `siteCan` would let them). The menu entry and the page both use it; the routes check again.
- **Reads:** `api/index.js` `dmsTelemetry({API_HOST, user, app, path, query})` and `dmsTelemetryTestAlert`, through
  `authedFetch` (adds `dms_app`, the token, PermissionError on 401/403). Each minute (tab visible): 11 reads in
  parallel (`Promise.allSettled`: a failed read shows "Couldn't load this" in its panel only; a newer load drops an
  older one's answers) plus People's `usage`. Read only when needed: People's cohorts once per app (rebuilt daily);
  a query row's slow samples when it opens; `section=pg` while the Postgres view is shown; an error group's samples
  when it opens. Picking a People app reads only its two (owner 12-19: "Are you doing any other unnecessary calls?").
  Counted on the rig: 12 reads a minute, was 16.
- **App pickers** (All apps, People): the apps in `health?by=app` for the range, plus the current app. Owner 12-19:
  within one site the app never changes; other apps matter where one server serves several (a hub's tenants, or
  unrelated sites on one host). A `/usage/apps` route was built and dropped the same day: the page already had the list.
- **Server additions:** `usage.report` returns `live` (distinct people today UTC / 7 / 30 days, null outside the id period); E8 alert state
  keeps each alert's `title`, so the Alerts panel can say what fired. Tests: test-telemetry-usage 8/8 (live), test-telemetry-alerts 13/13 (title kept).
- **Deviations from the mockup, mirrored into it:** Routes has an **app** column under All apps (one row per app and
  route; without it `POST /graph:call` showed twice); **db ms / req** in place of db share (the share needs a
  route's total time, which the merged all-apps row lacks). Cohorts always read 12 weeks (`days=84`), whatever the
  range (D-E5-3). The chart draws a dot per point under 30 points, so one hour of data still shows.
- **Rig check (12-19, real-data rig `e5rig`, :3471 + Vite :5197 on its own cache):** every read 200; all panels
  filled from 7 days of perf-run rows (230k requests); a query row opens its slow samples; Postgres toggle; dark
  mode; a person without all-sites (`e5-editor@rig.local`) gets no entry, a one-line notice and no telemetry
  request; `DMS_TELEMETRY=off` shows the off notice above the rows still in range. No console errors.
- **Cost:** the 16 reads over 30 days on the rig: 1–12 ms each, the first 163 ms cold; ≈ 0.25 s of server time per
  open page per minute.
- **Two server costs cut (owner 12-19, "Go ahead"):** the golden reads for the series, by app and by route pass
  `saturation=0` (only `by=all`'s process stats are shown), and the status route counts each table's rows only with
  `?rows=1` (a `count(*)` per table every minute, never shown). On the rig: one read in 13 carries `saturation`, the
  status read has no `rows`, every panel filled, no errors. Tests: `test-telemetry` (19) and `test-telemetry-http`
  (13) on SQLite and Postgres.

## Files

- [x] `src/themes/tessera/design_system_v6/pages/admin-ops.html`, `ds-nav.js` (root repo): the mockup
- [x] `packages/dms/src/patterns/admin/siteConfig.jsx`: the `ops` route and the sidenav entry (icon `Zap`, sub items
  are the page's anchors `#servers #time #errors #users #writer`)
- [x] `packages/dms/src/patterns/admin/pages/ops.jsx`, `ops.theme.js` (`admin.opsPage`)
- [x] `packages/dms/src/patterns/admin/defaultTheme.js`: `opsPage`
- [x] `packages/dms/src/dms-manager/auth/admin.js`: `ALL_SITES`, `siteHoldsNamed`
- [x] `packages/dms/src/api/index.js`: `dmsTelemetry`, `dmsTelemetryTestAlert`
- [x] dms-server `telemetry/usage.js` (`live`), `alerts.js` (title kept)
- [x] dms-server `telemetry/routes.js`: `health&saturation=0`, status `?rows=1`; tests `test-telemetry.js`,
  `test-telemetry-http.js`

## Testing Checklist

- [x] The entry and the page are there for an `all-sites` holder only; anyone else gets neither
- [x] Every panel against the rig's real rows; telemetry off; a new process (footer before its first flush)
- [x] An error group opened on live rows (12-19: the SSR run's own failed start, `ERR_MODULE_NOT_FOUND`; one
  `section=errors&fingerprint=` read, the scrubbed stack shown, no console errors)
- [x] People: one app at a time (picker); names come from `/usage`, which drops them past the id period (tested in E5)
- [x] Light and dark
- [x] The page's own load on the real-data rig (single process, sync mode)
- [x] Multi-tenant: the page on a tenant host (the request names the tenant's site; `all-sites` is judged there).
  12-19, the rig as a hub (`DMS_MULTI_TENANT=1`, root `localhost`, `mitigat-ny-prod` the hub, `npmrdsv5` added as
  tenant `tny` with the row and `tenants` ref sign-up writes; removed after): on `tny.localhost` without `all-sites` on
  `npmrdsv5`, no entry, the notice, no telemetry request; granted there (`grant-all-sites.js`), the entry and every
  panel, each read sent as `npmrdsv5`, People on `npmrdsv5`. The hub's own host unchanged. A tenant's admins can't
  give themselves the verb (`explicitWrite`: only a holder on that site gives it; the first comes from the script).
- [x] SSR: the page under an SSR build of this tree (`deploy/build_ssr.mjs` into a scratch folder, `NODE_ENV=production DMS_SSR=1`, API baked as `api.localhost`, production hosts blocked), on the hub and the tenant host. Signed out: 200, the
  sign-in page. Signed in (the `dms_session` cookie): 200 with the page's frame rendered on the server; hydrated, every
  panel filled, every read 200, no console or hydration errors, nothing sent to a production host.
  **Found and fixed:** every read was sent twice on load (26, not 13). The sign-in renewal right after load replaces
  the `user` object, and `read` was keyed on it, so every load ran again. `read` is now keyed on the user's id, with
  the token taken from a ref when the read is sent: 13 reads on load. (The dev counts earlier put the doubling down to
  StrictMode; it was this.)
