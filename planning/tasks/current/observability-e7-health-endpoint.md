# Observability E7: a public health endpoint for an external uptime monitor

**Initiatives:** [plat_observability](../../../../../planning/initiatives/plat_observability.md) (primary), [mny_its_security_remediation](../../../../../planning/initiatives/mny_its_security_remediation.md) · **Status:** done · **Created by:** ssangdod@albany.edu · **Edited by:** —

**Project:** DMS library (dms-server) · **Topic:** dms-server · **Started:** 2026-12-18

## Objective

Give an external uptime monitor (UptimeRobot, Pingdom, an NYS-approved equivalent) one address to poll that says
whether the server can serve: the uptime half of NYS ITS #11 in the MitigateNY security remediation
(`observability-design.md`, "Security requirements"). Promoted from bonus B3 (owner, 2026-12-18).

## Design

- **`GET /_dms/health`** (and `HEAD`), no sign-in. Under `/_dms/` rather than `/health`: a site may have a page named
  `health`, and a hosted site's fallback answers any unknown path with its `index.html`.
- Mounted right after the telemetry middleware and compression, **before** the hub's primary-domain redirect, CORS,
  auth and the hosted sites: every host of the server answers it the same way, with no redirect for a monitor to
  follow.
- **200 `{"status":"ok"}`** when the DMS database (`DMS_DB_ENV`) and the auth database (`DMS_AUTH_DB_ENV`) each
  answer `SELECT 1` within 2 s; otherwise **503 `{"status":"unavailable"}`**. A server that is down or restarting
  doesn't answer at all, which the monitor sees as down.
- **It leaks nothing**: no version, host, database name or error text in the response. Which database failed is
  logged server-side, once per change of state (ok → failing → ok), not per poll.
- **Cheap under any polling rate**: the result is cached for 5 s and concurrent requests share one check, so a burst
  of polls (or someone hammering it) costs at most two `SELECT 1` every 5 s.
- `Cache-Control: no-store`, so no proxy answers for the server.
- DAMA databases are not checked: a server can have many, some optional; a DAMA outage shows in E4 errors and E8
  alerts instead.
- Telemetry counts it like any route (`/_dms/health` in `http_metrics`), which shows the monitor's own polling.

## Implementation (2026-12-18)

Built as designed. `test-health` 6/6 (no database). Live on the real-data rig: `{"status":"ok"}` in about 1 ms on the
server's own host and on two hosted sites' hosts (a site's `/health` page still served); with the scratch Postgres
paused, 503 at 2.0 s, then 200 once it was back; four log lines in all (`dms` / `auth` failing, answering again).
Choosing and configuring the monitor service (and pointing it at a production host) is infrastructure work.

## Files Requiring Changes

- [x] `packages/dms-server/src/health/index.js`: new; the route
- [x] `packages/dms-server/src/index.js`: mount it early
- [x] `packages/dms-server/tests/test-health.js`: new, no database (stub adapters); `package.json`, `npm test` chain
- [x] Docs: `documentation/telemetry.md` (a short section), `tests/CLAUDE.md`

## Testing Checklist

- [x] 200 `{status:'ok'}` with both databases answering; HEAD gives the status without a body
- [x] 503 when either database fails or takes longer than the timeout; nothing in the body says which
- [x] Cached: many polls within 5 s run one check; concurrent polls share an in-flight check; after 5 s a new check
- [x] State changes logged once each; no log line per poll
- [x] Answers on any Host header and before the hosted sites and the hub redirect (live check on the real-data rig)
- [x] `Cache-Control: no-store`
