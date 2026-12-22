# Observability E9: Ops round 2: releases, objectives, jobs, sign-in security, page speed, capacity, alert actions

**Initiatives:** [plat_observability](../../../../../planning/initiatives/plat_observability.md) · **Status:** done: built and checked on the rig (12-21), mockup in line · **Created by:** ssangdod@albany.edu · **Edited by:** ssangdod@albany.edu

**Project:** DMS library (`src/dms` submodule) + dms-template `public/analytics.js` · **Topic:** dms-server telemetry + patterns/admin · **Filed:** 2026-12-21

## Objective

Owner, 2026-12-21, after E6b: of ten suggestions for what a production ops dashboard is expected to have, "do 1, 2,
3, 4, 5, 6, 7, 8 only if it doesn't slow the browser down, 9, 10":

1. Release markers on the charts. 2. Per-site health table. 3. Objectives with error budget and burn-rate alerts.
4. Background (DAMA) jobs. 5. Sign-in security. 6. Spike → evidence. 7. Same time last week. 8. Core Web Vitals,
only if free for the browser. 9. Alert acknowledge / silence / runbook / history. 10. Capacity trends.

## What was built

Server (`packages/dms-server/src/telemetry/`; reference: `documentation/telemetry.md` § "Ops round 2 (E9)"):
- `releases.js`: each process notes its start; `GET releases` with the hour before / after.
- `slo.js`: objectives per app or `*` in `job_state`; 30-day report; burn rates 5m/30m/1h/6h; alert `slo:<app>`
  (1h & 5m > 14.4, or 6h & 30m > 6).
- `damaTasks.js`: live read of every DAMA config's tasks and schedules; alerts `task_queue:<env>`, events
  `task_stuck` / `task_failed` / `schedule_missed`. Thresholds `DMS_ALERT_TASK_STUCK|QUEUED|SCHEDULE_LATE`.
- `security.js`: `failed_logins` by reason, addresses, accounts counted (never listed), locks; alert
  `failed_logins` (`DMS_ALERT_FAILED_LOGINS`).
- `vitals.js` (table `web_vitals`) + collector (`routes/analytics`): `vitals` object beside the events; same drops
  as browser errors; 60/min per IP.
- `capacity.js` (table `capacity_daily`): sizes, disk, daily snapshot in the jobs, growth, days to full.
- `alerts.js`: `alert_events` history, `RUNBOOK` "What to do" lines (+ `DMS_ALERT_RUNBOOK_URL`), silence (recorded
  not mailed), ack; routes `alerts/history|ack|silence`. `read.js recentErrorSamples` + health `section=samples`.

Browser (`public/analytics.js`, dms-template): buffered `PerformanceObserver`s for LCP, INP (event, 40 ms
threshold), CLS (session windows) and TTFB from the navigation entry; sent once in the page-hidden beacon. No
polling, no library, no extra request: the cost is the observers the browser already runs.

Ops page (`patterns/admin/pages/ops.jsx`, `opsCards.jsx`, `opsFormat.js`, `opsTimeChart.jsx`, `ops.theme.js`):
alerts card actions (I'm on it, silence 1 h / 4 h / 1 day, unsilence, What to do, History); Objectives section with
a form; markers (▲ release, · restart) and a dashed "last week" line on the charts (spans ≤ 7 days); "Every site,
worst first" with change against the previous window; "Releases and restarts" with the hour either side; "What
happened" (error samples + slow queries) when narrowed to ≤ 3 h; Background jobs; Sign-in security (stacked chart
by reason, busiest addresses); Page speed (p75 with verdicts, per page, per device); Capacity. Side menu anchors.
Label fix: the requests chart's "refused" is 401/403 (what the server counts), not all 4xx.

## Follow-up 12-21: sign-in details

Owner, after using it: "failed sign in doesn't show other details, should it?" Agreed; added from what is already
stored (owner: skip browser, site and country, which would need new recording):
- **Accounts under attack**: the real accounts tried most (exist in `users`), with addresses, reasons, last, and
  "locked now". Other typed emails stay a count: people type passwords into the email box.
- Reasons per address, and "locked now" on addresses (the lockout's rule mirrored in `security.js`).
- Click an address or account for its attempts (`GET security/attempts`), newest first.
- Checked on the rig with seeded failures (a real account, a non-account, a typed password): 15 tests pass on SQLite
  and Postgres.

## Follow-up 12-21: release markers on mercury

Found while answering "how are restart and release stored?": in production every deploy read as "first start
noted" with the same release. The image has no `.git` (release = package version only) and each deploy's container
has a new host name. Owner agreed to:
- `deploy/hub_deploy.sh` passes `DMS_RELEASE=<template>+<dms>` (7-character commits, the browser builds' form) and
  `DMS_SERVER_NAME=<hub name>`. A rollback restarts the old container, which keeps its own release.
- Starts record a server name (`DMS_SERVER_NAME`, else `DMS_ALERT_NAME`, else the host) and are compared by it;
  alert subjects use `DMS_SERVER_NAME` when `DMS_ALERT_NAME` isn't set. No `--hostname`: during a deploy two
  containers (often both pid 1) would share the job / alert lease identity.
- Owner: dev and prod servers will have separate databases (dev deploys on every push to master, prod on purpose).
- Checked: tests (a new container under the same name counts as a deploy, another server apart), `bash -n` on the
  script and its expansion under `set -u`, the rig. The script itself only runs on the server; the first deploy
  after it shows "first start noted" once (older starts carry no server name).

## Follow-up 12-21: who sends a /graph 5xx

`http_metrics` only counted /graph 5xx responses, so neither the reason nor the caller could be seen. Since this
follow-up, each one is an error group with source `graph`, kind the Falcor method and message the reason
falcor-express answered with (`fail()` there sets `req.telemetryGraphError`). Its sample, one a minute per group,
keeps `client_ip`, `user_agent`, `referer` (no query string) and `request`: the method and paths, or a call's path
without its arguments, ≤ 2,000 characters. These are four new `error_samples` columns, added to existing tables
when they are first used. The Ops page's error drill-down shows them under the sample. Most falcor route failures
answer 200 with `$error`, so these 5xx are falcor-express's own: no method, paths that aren't JSON, no data source,
an errored observable.

- [x] `telemetry/http.js` `graphFault`; `errors.js` columns; `read.js` SAMPLE_COLS; ops.jsx detail lines
- [x] test-telemetry-http: 14/14, SQLite and Postgres; test-telemetry-errors 14/14 both; test-telemetry-ops 15/15
- [x] On the rig: `GET /graph?paths=notjson` → 500, its sample has the reason, IP, user agent, referer and the request



- E8's static `error_rate` and `latency` alerts stay as a backstop next to the burn-rate alerts (a site with no
  objective set still gets them).
- Per-site health has no CHANGE when the previous window has no data (shown blank, not "new").

## Checks

- [x] `tests/test-telemetry-ops.js`: 14 pass on SQLite and Postgres (Docker); the vitals "missing is not 0" case added
      after the live check found `null` stored as 0.
- [x] Other telemetry suites and test-analytics / test-schema-drift pass with the guard (SQLite); alerts on Postgres.
- [x] Live on the rig (scratch copy, rig Postgres, a scratch SQLite DAMA with seeded tasks), light and dark, no console
      errors: objective saved from the form; markers and last-week line; site health; releases; evidence when narrowed;
      jobs (stuck, failure, by worker); security; page speed from real browser loads; capacity; ack + silence + history;
      the alert mail's text (dry run with a stub mailer).
- [x] Mockup `src/themes/tessera/design_system_v6/pages/admin-ops.html` brought in line (alert actions, markers and
      last-week line, the new sections, side menu, "refused (401/403)"); no page errors.
