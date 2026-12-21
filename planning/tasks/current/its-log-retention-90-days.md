# ITS #9: every log and audit table pruned to the 90-day default

**Initiatives:** [mny_its_security_remediation](../../../../../planning/initiatives/mny_its_security_remediation.md) · **Status:** done · **Created by:** ssangdod@albany.edu · **Edited by:** ssangdod@albany.edu (2026-12-19: `change_log` is already pruned; 2026-12-20: built, off by default)

**Project:** DMS library (dms-server) · **Topic:** dms-server · **Started:** 2026-12-18 · **Due:** 2027-01-15

## Objective

Close ITS #9 (plan 0.4, 3.3): a retention policy, 90 days by default, enforced in code and written in the runbook.
Register: [its-security-remediation-register.md](../../../../../planning/mitigateny/tasks/current/its-security-remediation-register.md).

## Current state

| Store | Retention today |
|---|---|
| `dms.access_log` | 90 days (`DMS_ACCESS_LOG_DAYS`) |
| telemetry tables | per table (E1): error samples 90 d, slow samples 30 d, metrics 30 d per minute then anonymous hourly totals 1 y |
| `auth.failed_logins` | never pruned |
| `auth.logins` | never pruned (also the source of last login for [#3](./its-dormant-accounts-and-access-review.md): keep the latest row per user) |
| `dms.change_log` | 30 days (`DMS_SYNC_COMPACT_DAYS`), pruned at startup and every 24 h (`routes/sync/sync.js` `startCompaction`) |
| the request log (`DMS_LOG_REQUESTS=1`, off by default) | files never removed |
| container logs | INFRA (Docker log rotation; [its-log-shipping-siem.md](../../../../../planning/mitigateny/tasks/current/its-log-shipping-siem.md)) |

## `change_log`: already within the window (2026-12-19)

The decision this section asked for turned out not to be needed: `dms.change_log` is already pruned to 30 days
(`DMS_SYNC_COMPACT_DAYS`, default 30), once at startup and then every 24 hours, by sync's compaction
(`routes/sync/sync.js` `startCompaction`). The 2026-12-18 audit missed it. Page history and change-log restores
reach back 30 days. The runbook lists it with its period; it needs no new job.

## Proposed work

1. One retention job (the telemetry job's lease pattern) pruning `failed_logins`, `logins` (keeping each user's latest
   row), in batches, at most once a day; `DMS_LOG_RETENTION_DAYS` (90).
2. The request log's files older than the window removed when it rotates.
3. A runbook section listing every store and its period, for ITS.

## Implementation (2026-12-20)

Owner, 2026-12-20: **default unset**, so a deploy deletes nothing; 90 is the policy value a server sets, and longer is
allowed.

- `src/auth/retention.js`: `DMS_LOG_RETENTION_DAYS` (a positive whole number; unset = off; anything else deletes
  nothing and warns). A minute after start and then daily:
  - `failed_logins` and `logins` older than the window are deleted, in batches of 5,000 rows (`ctid` / `rowid`);
  - each user's latest sign-in **per site** is kept, not per user, so the access reports' last login per site
    survives too;
  - `requests-*.jsonl` older than the window are removed from the logs folder (other files untouched).
- **Changes from the plan:**
  - **No lease.** Deleting old rows is the same whichever process does it.
  - **No new index.** The latest-row rule uses a window function (`ROW_NUMBER() OVER (PARTITION BY user_email,
    project_name …)`), so `logins` needs no index and no migration.
- `src/index.js`: starts it beside the auth routes.
- `documentation/log-retention.md`: the table for ITS, every store and its period (the runbook item). Also
  `dms-server-env.md` and dms-template's `.env.example`.
- `tests/test-log-retention.js`: new, 7 cases, in `npm test`. SQLite 7/7; Postgres 7/7 (`npm run test:pg:log-retention`).
- **Live (scratch rig):** the real server, with `DMS_LOG_RETENTION_DAYS=90`, ran against a copy of production's auth
  database.
  - **The first run:** 46,277 of 50,207 sign-ins and 269 of 553 failed sign-ins removed. The 642 old rows left are
    exactly the latest per user and site.
  - **Health:** `/_dms/health` 200.
  - **Unset:** nothing logged, nothing deleted (test).

## Testing Checklist

- [x] Rows older than the window removed, newer kept, in batches (no long lock)
- [x] `logins` keeps each user's latest row (per site)
- [x] The job runs once a day per process (no lease needed: idempotent)
- [x] The runbook table matches the code (`documentation/log-retention.md`)
