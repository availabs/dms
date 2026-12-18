# ITS #2 / #10: lockout per account and failed logins that record the account

**Initiatives:** [mny_its_security_remediation](../../../../../planning/initiatives/mny_its_security_remediation.md) · **Status:** next · **Created by:** ssangdod@albany.edu · **Edited by:** —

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

## Testing Checklist

- [ ] 5 bad passwords from one IP lock that IP for 30 minutes, then it unlocks (existing behaviour kept)
- [ ] 5 bad passwords for one account from 5 IPs lock the account; other accounts unaffected
- [ ] Each failure stored with account and reason; the unknown-user and bad-password messages are the same
- [ ] The log line appears once per failure; fail2ban's filter matches it (staging)
- [ ] Rows older than 90 days pruned
