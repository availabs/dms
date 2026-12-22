# ITS #3: 90-day dormant-account sweep and the quarterly access review report

**Initiatives:** [mny_its_security_remediation](../../../../../planning/initiatives/mny_its_security_remediation.md) · **Status:** next · **Created by:** ssangdod@albany.edu · **Edited by:** ssangdod@albany.edu (2026-12-20: owner's answers)

**Project:** DMS library (dms-server auth) · **Topic:** auth · **Started:** 2026-12-18 · **Due:** 2027-01-15

## Objective

Close ITS #3 (plan 3.1, 3.2, 4.4): accounts unused for 90 days are disabled automatically and can be reactivated
easily, and SUNY gets a quarterly report of users, groups and last logins to review. Register:
[its-security-remediation-register.md](../../../../../planning/mitigateny/tasks/current/its-security-remediation-register.md).

## Current state

- `auth.logins (user_email, project_name, created_at)` records each successful sign-in, so last login per user is
  known. Token renewal (`auth-sessions-renew-on-use.md`) means a user can stay active without signing in again:
  last *use* has to count, not only last sign-in.
- No disabled state for a user, no sweep, no review report, no runbook entry.

## Owner's answers (2026-12-20)

- A disabled user gets back in **by resetting their password**: a completed reset clears `disabled_at`.
- **Never disabled:** platform admins (those holding the `all-sites` verb) and site admins (members of any
  `<app> Admin` group). **Service accounts get no exemption:** a script that hasn't signed in for 90 days is disabled
  and re-registers (a password reset). Note: on the hub every tenant's creator is that tenant's Admin, so there
  the sweep reaches few accounts.
- The quarterly review is an ITS requirement (#3), so the report is **an admin page** (CSV export from it).

## Proposed work

1. A `last_seen_at` per user, updated at most once a day per user from sign-in and token renewal (cheap, no write per
   request).
2. A `disabled_at` per user. A disabled user can't sign in or renew; reactivation by an admin (a verb, logged) or by
   the user through the password-reset flow, per the owner's choice.
3. A daily job (under the existing job lease pattern) disabling users with `last_seen_at` older than 90 days;
   platform and site admins exempt. A dry-run report first.
4. A review report (admin page or `dms` CLI command): users, groups, last seen, disabled, per project, exportable as
   CSV for SUNY's quarterly review; the cadence written into the operating runbook.

## Testing Checklist

- [ ] Sign-in and renewal update `last_seen_at` at most once a day
- [ ] The job disables a 91-day-idle user and not an 89-day one; exempt accounts untouched; dry run changes nothing
- [ ] A disabled user is refused at sign-in and renewal; reactivation restores access
- [ ] The report lists every user with groups and last seen; CSV export
