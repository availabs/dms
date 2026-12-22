# Log and audit retention

Every log and audit store dms-server keeps, how long it is kept, and what sets that (ITS #9, the MitigateNY security
review; task `planning/tasks/current/its-log-retention-90-days.md`). ITS's policy default is 90 days. Longer is
allowed, as long as this table states it. Keep the table in step with the code when a store is added.

| Store | Where | Kept | Set by | Pruned by |
|---|---|---|---|---|
| Failed sign-ins (`failed_logins`: address, time, the email tried, reason) | auth database | forever unless set; 90 days is the policy default | `DMS_LOG_RETENTION_DAYS` | `auth/retention.js`, daily, in batches |
| Successful sign-ins (`logins`: email, site, time) | auth database | as above; **each user's latest sign-in per site is always kept** (last login, for access reviews and the dormant-account sweep) | `DMS_LOG_RETENTION_DAYS` | `auth/retention.js` |
| Request log files (`requests-*.jsonl`, only with `DMS_LOG_REQUESTS=1`, off by default) | `logs/` (`DMS_VAR_DIR/logs`) | as above | `DMS_LOG_RETENTION_DAYS` | `auth/retention.js` |
| Access decisions (`access_log`, refused and allowed checks, counted) | DMS database | 90 days since last seen | `DMS_ACCESS_LOG_DAYS` | `access-log/index.js`, at most daily |
| Content change log (`dms.change_log`) | DMS database | 30 days | `DMS_SYNC_COMPACT_DAYS` | `routes/sync/sync.js` `startCompaction`, at start and daily |
| Error samples (`telemetry.error_samples`) | DMS database | 90 days | per table; capped by `DMS_TELEMETRY_USER_ID_DAYS` | telemetry job (`documentation/telemetry.md`) |
| Product events with user ids (`telemetry.user_events`), analytics session links (`telemetry.session_links`) | DMS database | 90 days | `DMS_TELEMETRY_USER_ID_DAYS` | telemetry job |
| Slow query samples | DMS database | 30 days | per table | telemetry job |
| Metrics (requests, errors, process health) | DMS database | 30 days per minute, then anonymous hourly totals for 1 year (not logs: no user, no address) | per table | telemetry job |
| Container logs (stdout / stderr, incl. the `[auth] login_failed` lines) | Docker on the host | host's log rotation | INFRA (Docker `log-opts`) | Docker; shipping to a central aggregator is ITS #10 |

Dataset change history (`change_history` on DAMA sources) is content history, not a log; its growth is
`planning/tasks/completed/change-history-growth.md`.

To apply the 90-day policy on a server: set `DMS_LOG_RETENTION_DAYS=90`. The first run is a minute after start and
logs what it removed (`[retention] removed …`). On a copy of production's auth database (50,207 sign-ins from 2018 on),
the first run removed 46,277 sign-ins and 269 failed sign-ins and kept 3,930, among them 642 older rows that are
users' latest sign-ins (2026-12-20).
