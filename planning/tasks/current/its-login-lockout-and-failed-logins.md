# ITS #2 / #10: lockout per account and failed logins that record the account

**Initiatives:** [mny_its_security_remediation](../../../../../planning/initiatives/mny_its_security_remediation.md) · **Status:** doing · **Created by:** ssangdod@albany.edu · **Edited by:** ssangdod@albany.edu (2026-12-20: built)

**Project:** DMS library (dms-server auth) · **Topic:** auth · **Started:** 2026-12-18 · **Due:** 2027-01-15

## Objective

Close ITS #2 (lockout after 5 failed attempts, app counter + fail2ban) and #10 (persist failed login attempts) for the
cutover gate (plan 1.1, 1.2). Register: [its-security-remediation-register.md](../../../../../planning/mitigateny/tasks/current/its-security-remediation-register.md).

## Current state

- `auth/handlers/auth.js login`: `checkIfIpIsLocked` refuses an IP with 5 or more failures in the last 30 minutes
  (`LOCKOUT_INTERVAL`, `MAXIMUM_LOGIN_ATTEMPTS`), auto-unlocking as the window moves. Each failure (and each refused
  attempt) inserts into `auth.failed_logins (ip, attempted_at)`.
- Gaps: no account on the row, so an attack on one account from many addresses is neither stopped nor visible; the
  table is never pruned (ITS #9); nothing structured goes to the container log for a log shipper (#10's SIEM comment,
  [its-log-shipping-siem.md](../../../../../planning/mitigateny/tasks/current/its-log-shipping-siem.md)).

## Proposed work

1. `failed_logins` gains `user_email` (normalized, the attempted address whether or not it exists) and `reason`
   (`bad_password`, `unknown_user`, `locked`), through `migrate_auth_core.sql` (both dialects; the drift guard).
2. A second lock per account: 5 failures for one email in 30 minutes locks that account for 30 minutes, whatever the
   address, with the same message (no hint whether the account exists).
3. One structured log line per failure and per lock (`[auth] login_failed ip=… email_hash=… reason=…`), in a stable
   format for fail2ban and a log shipper. The email is hashed in the log, kept plain in the table.
4. Prune `failed_logins` older than 90 days (with [its-log-retention-90-days.md](./its-log-retention-90-days.md)).
5. INFRA: an nginx fail2ban filter on that log line, documented in the runbook.

## Implementation (2026-12-20)

Built as proposed, with two changes:

- **Reasons:** `bad_password`, `unknown_user`, `locked_ip`, `locked_account` (the plan's single `locked` split in
  two, so the table says which lock refused).
- **What the account lock counts:** only real failures (`bad_password`, `unknown_user`). Attempts refused while
  locked are stored but don't count, so the lock ends 30 minutes after the 5th real failure even if someone keeps
  trying. The IP lock is unchanged and still counts every row for that IP. Unknown addresses lock the same way, so
  the lock says nothing about who has an account.

Files:
- `db/sql/auth/{auth_tables,migrate_auth_core}{.sql,.sqlite.sql}`: `user_email`, `reason` and an index on
  `user_email`, in the create scripts and the migrations (schema-drift test 23/23).
- `auth/utils/queries.js`: `checkIfAccountIsLocked`; `insertFailedLoginAttempt(db, ip, email, reason)`.
- `auth/handlers/auth.js login`: both locks, the reasons, and `logFailedLogin`, which writes
  `[auth] login_failed ip=<ip> email_hash=<12 hex> reason=<reason>` with `console.warn`. The email is hashed in the log
  and plain in the table.
- `auth/handlers/access.js`: comment only.
- `tests/test-login-lockout.js`: new, 7 cases, in `npm test`.

Checks: test-login-lockout 7/7; schema-drift 23/23; test-auth-access 14/14; device-login 13/13; user-passwords 40/40;
auth-platform 15/15. On Postgres (the Docker test container) a scratch script ran the migration twice on the old
table and the lock queries: the window, locked rows not counted. Pruning (item 4) is
[its-log-retention-90-days.md](./its-log-retention-90-days.md)'s job.

**fail2ban (INFRA, item 5).** The line goes to the container's stderr, which Docker logs. A filter for it:

```ini
# /etc/fail2ban/filter.d/dms-login.conf
[Definition]
failregex = \[auth\] login_failed ip=<HOST> email_hash=\S+ reason=\S+
```

The jail reads the dms-server container's log (`docker logs`, or the journald/json-file path on mercury), e.g.
`maxretry = 10`, `findtime = 30m`, `bantime = 1h`. That is above the app's 5 so the app lock answers first. The
`ip` is the client address nginx forwards (Express `trust proxy`).

## Testing Checklist

- [x] 5 bad passwords from one IP lock that IP for 30 minutes, then it unlocks (existing behaviour kept)
- [x] 5 bad passwords for one account from 5 IPs lock the account; other accounts unaffected
- [x] Each failure stored with account and reason; the unknown-user and bad-password messages are the same
- [x] The log line appears once per failure
- [ ] fail2ban's filter matches it (staging, INFRA)
- [x] Rows older than the window pruned when `DMS_LOG_RETENTION_DAYS` is set (its-log-retention-90-days.md)
