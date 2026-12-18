# ITS #9: every log and audit table pruned to the 90-day default

**Initiatives:** [mny_its_security_remediation](../../../../../planning/initiatives/mny_its_security_remediation.md) · **Status:** next · **Created by:** ssangdod@albany.edu · **Edited by:** —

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
| `dms.change_log` | never pruned |
| the request log (`DMS_LOG_REQUESTS=1`, off by default) | files never removed |
| container logs | INFRA (Docker log rotation; [its-log-shipping-siem.md](../../../../../planning/mitigateny/tasks/current/its-log-shipping-siem.md)) |

## Decision first (owner)

`dms.change_log` is more than a log: sync's delta history, page history and the change-log restore technique
(`reference_dms_changelog_page_restore_technique`) read it. Pruning it to 90 days loses restores older than that
and makes a sync client more than 90 days behind bootstrap. Options: prune it to 90 days; or classify it as content
history (like the rows themselves, kept with the content and backed up) and say so to ITS. Recorded on the initiative.

## Proposed work

1. One retention job (the telemetry job's lease pattern) pruning `failed_logins`, `logins` (keeping each user's latest
   row), and `change_log` if the decision says so, in batches, at most once a day; `DMS_LOG_RETENTION_DAYS` (90).
2. The request log's files older than the window removed when it rotates.
3. A runbook section listing every store and its period, for ITS.

## Testing Checklist

- [ ] Rows older than the window removed, newer kept, in batches (no long lock)
- [ ] `logins` keeps each user's latest row
- [ ] The job runs once a day across processes (lease)
- [ ] The runbook table matches the code
