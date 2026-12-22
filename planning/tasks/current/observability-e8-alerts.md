# Observability E8: alerts by email on the E2–E4 data

**Initiatives:** [plat_observability](../../../../../planning/initiatives/plat_observability.md) (primary), [mny_its_security_remediation](../../../../../planning/initiatives/mny_its_security_remediation.md) · **Status:** done · **Created by:** ssangdod@albany.edu · **Edited by:** —

**Project:** DMS library (dms-server) · **Topic:** dms-server · **Started:** 2026-12-19

## Objective

Tell a person when the server is in trouble, without anyone watching a page: the alerting half of NYS ITS #11 in the
MitigateNY security remediation (`observability-design.md`, "Security requirements"). Thresholds on the telemetry
E2–E4 already write: error rate, p99 latency, saturation, unclean restarts and new error groups. One incident sends
one email, not one a minute.

## Decisions (owner, 2026-12-19)

- **Channel: email.** It goes through the server's existing SMTP sender (`auth/utils/email.js`, `SMTP_*`). No web
  push, no Slack for now.
- **Recipients: a list of addresses in env**, `DMS_ALERT_EMAILS=a@x,b@y`, set for each deployment by its operator.
  Alerts are off when it's empty or SMTP isn't configured.

## Design

### 1. Where it runs

- `src/telemetry/alerts.js`: a timer every minute (unref'd), 20 s after the minute boundary, so the closed minute's
  rows are flushed. It reads the **database**, not this process's memory, so with several processes on one Postgres
  the numbers cover all of them.
- **One sender per database**: a lease row in `job_state` (`alerts:runner`, 90 s, renewed each tick) taken the same
  way as the jobs runner's. The others skip the tick. A clean shutdown releases it; a killed holder delays the next
  sender by at most 90 s.
- State per alert in `job_state` (`alert:<key>`: `{ firing, since, sent_at, value }`), so a restart doesn't resend
  what is already firing.
- The server being **down** can't be alerted from inside it: the external uptime monitor polling E7's
  `/_dms/health` covers that (`its-uptime-monitor.md`).

### 2. Rules (defaults; each threshold has an env variable)

Window: the last 5 closed minutes, all apps together. A condition fires when it crosses its threshold, and resolves
when a later window is back under it.

| Key | Fires when | Env (default) |
|---|---|---|
| `error_rate` | 5xx share of requests > 5 %, with ≥ 50 requests in the window. The mail names the routes with the most 5xx. | `DMS_ALERT_ERROR_RATE` (0.05), `DMS_ALERT_MIN_REQUESTS` (50) |
| `latency` | p99 of `api`, `graph`, `sync` and `ssr` requests > 5000 ms, with ≥ 50 such requests. Names the slowest routes. | `DMS_ALERT_P99_MS` (5000) |
| `loop:<host>:<pid>` | a process's event-loop p99 > 500 ms in the window (every request waits behind it) | `DMS_ALERT_LOOP_MS` (500) |
| `heap:<host>:<pid>` | heap used > 85 % of the heap limit | `DMS_ALERT_HEAP_PCT` (85) |
| `pool:<name>` | a Postgres pool had waiting clients in > 25 % of samples | `DMS_ALERT_POOL_WAITING_PCT` (25) |

Events (sent once, no "resolved"):

| Key | When |
|---|---|
| `restart:<host>:<started>` | a process started on a host where an earlier process stopped **without** a clean shutdown (crash, kill -9, out of memory). Clean SIGTERM restarts (deploys) leave a marker and send nothing, unless `DMS_ALERT_RESTARTS=all`; `off` stops both. Needs the process sampler (E2): `process_metrics` gains `started_ms` (the process start time), since a container's host and pid can repeat across restarts. |
| `new_error` | error groups (E4 fingerprints) seen in the window and never in the 90 days before it. Up to 10 named per mail, with type, message (already scrubbed), source, app and route. No stacks, no user ids. |

### 3. Cool-down

- All the changes of one tick go in **one email**: `[DMS alert] <server>: 2 firing, 1 resolved`.
- A condition sends when it fires and when it resolves. If it fires again within `DMS_ALERT_COOLDOWN` (30 min) of
  its last "firing" email, that is the same incident flapping: nothing is sent until the cool-down ends, and then
  only if it is still firing (its resolve is then sent as usual).
- At most `DMS_ALERT_MAX_PER_HOUR` (12) emails an hour from one server; past that, changes wait for the next hour.
- A failed send is retried the next tick (the state isn't marked sent).

### 4. Setup and checking

- `DMS_ALERTS=off` stops it. `DMS_ALERT_NAME` names the server in the subject (default: the host name).
- `POST /dms-admin/_telemetry/alerts/test` (all-sites, like the other telemetry routes) sends one test email to the
  list and answers whether SMTP took it: the evidence for ITS that alerts reach someone.
- `GET /dms-admin/_telemetry/alerts`: the settings (recipients' count, thresholds), the last tick, and every alert's
  state.

## Implementation (2026-12-19)

Built as designed. 13 checks pass on SQLite and on Postgres (Docker harness); the E1–E4 suites still pass with
`started_ms` added to `process_metrics`.

Live, on a scratch server tree (its own SQLite files and config folder, so no built-in config was opened) with a
local SMTP sink and `DMS_ALERT_EMAILS` set:
- `kill -9`, then a restart: one email, `[DMS alert] e8-live: 1 new`, "Restarted on <host> after an unclean stop",
  naming the old and new process. It came about 4 minutes late, because the killed process still held the
  3-minute lease. **Changed:** the lease is now 90 s, and a clean shutdown releases it. The test checks the handoff.
- A clean SIGTERM restart: no email; the `stopped:` marker was written, and the new process took the lease.
- 12 malformed `/graph` requests (500s) out of 23 in a minute (`DMS_ALERT_MIN_REQUESTS=5`): one email, "Server
  errors: 52.17% of 23 requests", naming `/graph:unknown` and `/graph:call`. Once the window had passed: one email,
  "1 resolved".

Not done here: choosing the production recipients and setting `DMS_ALERT_EMAILS` / SMTP on mercury is deployment
work. The external uptime monitor (server down) is `its-uptime-monitor.md`.

## Files Requiring Changes

- [x] `packages/dms-server/src/telemetry/alerts.js`: new; rules, evaluator, lease, state, email
- [x] `packages/dms-server/src/telemetry/process.js`: `started_ms` on `process_metrics`
- [x] `packages/dms-server/src/telemetry/routes.js`: the two alert routes
- [x] `packages/dms-server/src/index.js`: start the timer; the shutdown marker
- [x] `packages/dms-server/tests/test-telemetry-alerts.js` (+ `-pg.js`): new; `package.json`, `npm test` chain
- [x] Docs (and `tests/CLAUDE.md`): `documentation/dms-server-env.md`, `documentation/telemetry.md`, dms-template `.env.example`

## Testing Checklist

- [x] Off without recipients or SMTP, or with `DMS_ALERTS=off`: nothing sent or recorded (the timer's own start check is by reading, not a test)
- [x] Error rate and latency fire over threshold, stay quiet under it or under the request minimum, resolve after
- [x] Saturation rules per process / pool
- [x] Unclean restart fires once; a clean one (marker) doesn't, except with `all` (`off` not covered by a test)
- [x] New error group fires once; a group seen before the window doesn't
- [x] One email per tick; firing again inside the cool-down held; hourly cap; a failed send retried
- [x] Only the lease holder sends (two evaluators on one database)
- [x] SQLite and Postgres
- [x] Live: real SMTP sends from a scratch server (crash restart, error rate fired and resolved). The test route was checked in the test with a stub mailer only, not live
