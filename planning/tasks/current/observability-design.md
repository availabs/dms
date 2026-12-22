# Observability T0: design the telemetry tables, budgets and identity rules before building

**Initiatives:** [plat_observability](../../../../../planning/initiatives/plat_observability.md) · **Status:** doing · **Created by:** ssangdod@albany.edu · **Edited by:** —

**Project:** DMS library (dms-server + tracker) · **Topic:** dms-server · **Started:** 2026-12-14

## Objective

Decide how DMS observes itself before any of it is built. The result is a design section in this doc and owner answers to its decisions. Every later task (E1–E6, B1–B7 below) is then built against that design.

The four questions the initiative must answer:

1. What are users doing on the platform?
2. What are users using?
3. How are our servers holding up, and are they behaving well?
4. Are there any obvious inefficiencies?

Two rules from the owner (2026-12-14) shape everything:

- **Never slow the client down.** If observing a page makes it slower, the observation defeats its own purpose.
- **Events carry user identity from the start.**

## Scope

In scope for T0: research, the schema, the budgets, the identity rule, the backup exclusion plan, and the essentials/bonuses split into task docs. No production code.

Out of scope: building anything; replacing `plat_web_analytics`'s Analytics page (we extend its tracker and collector, we don't fork them); buying Datadog or PostHog (they are the reference, not the tool).

## Current State

- **Pageviews:** `public/analytics.js` (11.5 KB, unminified), the tracker every build's `index.html` loads. It batches events (`BATCH`, `FLUSH_MS`), sends them with `fetch` + `keepalive` as `text/plain` (no CORS preflight), and flushes on `visibilitychange`. It goes to `POST /_dms/visits` → `routes/analytics/collect.js` → `dms_<app>.analytics`. It sends **no user identity**, only an anonymous session UUID in localStorage that renews after 30 idle minutes. `platform-web-analytics.md` listed "no cross-site identity, no cookies" as out of scope (it wasn't trying to be a full analytics product); it did not rule out a site's own signed-in user id. `window.avail.track(name)` already exists for custom events.
- **Write pattern to copy:** `access-log/index.js` counts in memory and flushes once a minute as one upsert per distinct key, with a `MAX_PENDING` early flush and daily pruning. It never goes through the `dms.data` guards, `change_log` or sync.
- **Synthetic performance:** `perf/` runs scripted page loads from the Performance tab. Nothing measures real traffic.
- **Content history:** `change_log` already records every write, with its user. Most "what users do" events can come from there, server-side, at no cost to the client.
- **Backups:** the nightly production backups on garage are full `pg_dump -Fc` dumps of the content and auth databases. The command runs on garage and is **not in this repo**. The only skip list here is `deploy/stacks.mjs:264` `SKIP_DATA = ['change_log', 'page_visits', 'access_log', 'tasks', 'task_events']`, which only applies when building preview stacks.
- **Missing:** request latency and error rates, process health, database query statistics, error capture, Web Vitals, alerts, identified user events.

## Industry references

| Question | Standard | Reference tool |
|---|---|---|
| Are the servers behaving well? | Four Golden Signals (Google SRE): latency, traffic, errors, saturation | Datadog APM / Infrastructure |
| Per-route health | RED: Rate, Errors, Duration | Datadog APM |
| CPU, memory, event loop, DB pool | USE: Utilization, Saturation, Errors | Datadog Infrastructure |
| Inefficiencies | `pg_stat_statements`, slow-query fingerprints | Datadog Database Monitoring |
| What users do / use | Identified events → DAU/WAU/MAU, feature adoption, funnels, retention | PostHog product analytics |
| Real page speed | Core Web Vitals: LCP, INP, CLS (+ TTFB) | Datadog RUM, PostHog |
| Crashes | Grouped error fingerprints | Sentry, Datadog Error Tracking |
| Names | OpenTelemetry semantic conventions (`http.server.request.duration`, `db.client.operation.duration`, …) | all of the above |

Design stance: build it in DMS's own system tables, but use OpenTelemetry names, so a later export (B6) needs no renaming.

## Proposed design (to confirm)

### 1. Performance budgets (the non-negotiable part)

**Client:**
- No new script tag or blocking request. Everything rides the existing tracker, which loads `async` and sends in batches.
- The tracker stays under a size budget (proposal: ≤ 6 KB gzipped, including the new features). Error and Web Vitals code loads lazily, on idle.
- No work on the critical path: collection runs in `requestIdleCallback` (or `setTimeout` fallback), with passive `PerformanceObserver`s only. No DOM walking, no autocapture of every click, no session replay.
- One request per batch at most, never one per event; sends only on idle or when the page is hidden.
- A queue cap and a circuit breaker: if `/_dms/visits` fails or is slow, the tracker backs off and drops events. It never retries in a loop.
- Prefer server-derived events. Anything the server already knows (writes, publishes, logins, Falcor calls) is recorded there, not sent by the browser.
- Verification: the `perf/` tool runs with the tracker on and off. The difference must be within noise (proposal: ≤ 1% on LCP and INP at p75, 0 extra blocking ms).

**Server** (a slow server is a slow client too):
- Nothing awaited on the request path. Middleware does O(1) in-memory counting (histogram buckets); a timer flushes once a minute, like `access_log`.
- Bounded memory (key cap with early flush) and a kill switch (`DMS_TELEMETRY=off`).
- Writes go to a separate schema with no triggers, no `change_log` and no sync broadcast.
- Proposal: ≤ 0.1 ms p99 added per request; flush ≤ 50 ms per minute.

### 2. User identity

- Signed-in events carry the DMS user id. DmsSite already calls `window.dmsAnalytics.configure({ app, type })` and would add `user_id` there, which costs nothing extra on the client. Server-derived events take the id from the token.
- Signed-out visitors keep the current anonymous `session_id`. When a user signs in, the session is linked to the user id (PostHog's `identify`), going forward only.
- Store the numeric user id, never the email; reports join to the auth DB to show names, AVAIL group only.
- **One key controls it (owner, 2026-12-15):** `DMS_TELEMETRY_USER_IDS` (default `on`). With `off`, the writer blanks every `user_id` before it's held, so nothing identifying is stored anywhere. An app can switch it off for itself, never on (E5). Spec: E1 §4.
- **With it off, session ids stay; the session-to-user link goes (owner, 2026-12-15).** The anonymous session id still groups a visit's events (visits, bounce, per-visit funnels). The identify step that links a session to a user is recorded only in a `links: true` table, which stores nothing with the switch off, so no session can be traced back to a person.
- Side effect to manage: users live in one auth DB per server, so the same user id appears on every site they use. That makes cross-site identity possible even though nothing is built for it. **Decided (owner, 2026-12-14, D3):** user reports stay per app: no report joins one person's activity across apps. The user id goes on the new events only; pageviews in `plat_web_analytics`'s table stay anonymous, so amuro's table is unchanged. Still open, kept in the loop on purpose (owner, 2026-12-14): do client sites' privacy policies need to say that signed-in users' actions are recorded under their user id? Tracked as decision D6 below and on the initiative, next to `site-completeness-legal-gaps.md` (which owns the Privacy Policy text). Settle it before E5 ships to a public client site.

### 3. Tables (draft)

In a `telemetry` schema in the DMS database (**decided, D1**). Retention as drafted (**decided, D2**). Every table is aggregated or bounded, has a retention period, and is excluded from backup data:

| Table | Grain | Retention (draft) | Serves |
|---|---|---|---|
| `http_metrics` | minute × app × method × route template × status class, latency histogram | 30 d raw, rolled up to hour for 1 y | E2 |
| `process_metrics` | minute × host × process: CPU, RSS/heap, event-loop lag p99, GC, DB pool, WS/sync rooms | 30 d → hour rollup | E2 |
| `db_queries` | snapshot deltas of `pg_stat_statements` + slow-query fingerprints, Falcor path timings and response sizes | 30 d | E3 |
| `errors` | fingerprint × app × release: count, first/last seen, sample stack (server + client) | 90 d | E4 |
| `events` | one row per identified product event (user, app, name, props) | 90 d, configurable (D7); anonymous daily totals 1 y | E5 |
| `web_vitals` | page × day: LCP/INP/CLS/TTFB p50/p75/p95 | 1 y | B2 |

SQLite gets the same tables (dev and tests); `pg_stat_statements` is Postgres only.

### 4. Backup exclusion

- Add the telemetry tables to the nightly dump as `--exclude-table-data` (schema kept, data skipped). First find the garage job's command and who owns it.
- Add them to `deploy/stacks.mjs` `SKIP_DATA`.
- A restore must still start the server with empty telemetry tables.

## Plan: essentials and bonuses

**Essentials** (together they answer all four questions):

| # | Task | Answers | Depends on |
|---|---|---|---|
| E1 | Telemetry foundation: schema, buffered writer, retention job, kill switch, backup exclusion | — | T0 |
| E2 | Server health: RED middleware per route template + USE process sampler | 3 | E1 |
| E3 | Inefficiencies: `pg_stat_statements` snapshots, slow-query fingerprints, Falcor path timing and response size, sync delta size | 4 | E1 |
| E4 | Error tracking: server exceptions/5xx + client `onerror`/unhandledrejection/error boundary via the tracker | 3 | E1 |
| E5 | Identified product events: user id on the tracker, server-derived admin events from `change_log` (edit, publish, create page, upload, section added), DAU/WAU/MAU and feature adoption | 1, 2 | E1, `plat_web_analytics` agreement |
| E6 | Ops page (AVAIL group only): golden signals, top slow routes and queries, errors, active users per app (never one person across apps) | all | E2–E5 |
| E7 | Public `/health` endpoint for an external uptime monitor: no sign-in, says only whether the server and its databases answer, leaks nothing (no versions, hosts or counts) | 3; ITS #11 | — |
| E8 | Alerts: thresholds on E2–E4 data (unclean restarts, error rate, p99 latency, saturation, new error groups) sent by email to `DMS_ALERT_EMAILS` (owner, 2026-12-19: email only, recipients from env), with a cool-down so one incident is one alert. Built 2026-12-19: `observability-e8-alerts.md` | 3; ITS #11 | E2–E4 |

**Bonuses:**

| # | Task | Why it's a bonus |
|---|---|---|
| B1 | Usage inventory: scan every app for patterns, section/component types, themes, sources in use | Cheap and useful for deprecations, but static, not behaviour |
| B2 | Real-user Web Vitals per page, compared with `perf/` | Valuable, but adds tracker code, so it waits until the budgets are proven |
| ~~B3~~ | ~~`/health` endpoint, threshold alerts~~: promoted to E7 and E8 (owner, 2026-12-18), for the MitigateNY security remediation (ITS #11) | — |
| B4 | Weekly inefficiency digest script | A report over E2/E3 data |
| B5 | Funnels and retention reports | Needs months of E5 data |
| B6 | OpenTelemetry export to Grafana/Datadog | Only if the in-house page isn't enough |
| B7 | Session replay | Probably never: heavy on the client, which breaks the first rule |

Order: T0 → E1 → E2 + E3 + E4 (in parallel) → E7 → E8 → E5 → E6, then bonuses by value: B1, B2, B4, B5. E7 and E8 come
before E5 because the MitigateNY security remediation needs them (see "Security requirements" below).

## Decisions for the owner

- [x] D1 · Schema: a `telemetry` schema, or `dms.*` beside `access_log`? → **`telemetry` schema** (owner, 2026-12-14)
- [x] D2 · Retention per table (the draft above). → **as drafted** (owner, 2026-12-14)
- [x] D3 · Identity: user id on pageviews in `plat_web_analytics`'s table too, or only on new events? → **only on new events; reports stay per app** (owner, 2026-12-14). Who sees names inside an app's reports is settled in E5.
- [x] D4 · Budgets: confirm the client (≤ 6 KB gz, ≤ 1% p75 LCP/INP) and server (≤ 0.1 ms p99) numbers. → **confirmed as written** (owner, 2026-12-14); every E/B task checks against them.
- [x] D5 · Backup: who changes the garage dump job? → **ssangdod@albany.edu** (owner, 2026-12-14); done as part of E1.
- [x] D7 · E5 events' retention against the 90-day log / audit default the MitigateNY remediation adopted (ITS #9).
  → **Rows with a user id are kept 90 days by default, and the period is configurable; anonymous totals built from
  them (daily counts, DAU / WAU / MAU saved at each day's close, cohort tables built daily) are kept 1 year**
  (owner, 2026-12-19). So E5 needs a daily job that writes those totals while the ids still exist. Server-side events
  can't be rebuilt later: `change_log`, their source, is itself pruned to 30 days (`DMS_SYNC_COMPACT_DAYS`, at
  startup and every 24 h).
- [ ] D6 · Privacy policy: do client sites' policies need to mention identified events? Open, kept in the loop; must be settled before E5 reaches a public client site. Text lives with `site-completeness-legal-gaps.md`.

### 5. Modes and test data (owner, 2026-12-14)

Every task is built and tested in all three of DMS's running modes, on realistic data:

- **Real data, not test sites.** Test sites carry too little data to show a performance cost; real sites are much heavier. Budget checks (D4) run on a site restored from garage's nightly backup: a local Postgres seeded from it, or a preview stack (`npm run deploy -- <site> --preview`, `deploy/README.md`), which seeds from the same backups. Never against production (prod is read-only; local dms-server configs can point at prod, so check `DMS_DB_ENV` first).
- **Multi-tenant.** One server holds many apps. Every metric and event carries the app the request resolved to (the tenant's app on a hub, as `access_log` attributes rows), and an app's reports show only its own rows. Process-level metrics (E2) are server-wide and appear only on the AVAIL Ops page.
- **SSR.** Server-rendered requests are timed as requests too (the render is often the slowest part), and the tracker's config arrives via SSR's head tag (`window.__DMS_ANALYTICS__`) before DmsSite runs. Server-side events must not count a page twice (once by SSR, once by hydration).
- **Sync.** Telemetry writes never land in `change_log` or a sync broadcast. Events derived from `change_log` (E5) count a user's edit once, not once per synced browser or replayed delta. WebSocket connections and sync-room counts are part of E2's process metrics, and delta sizes part of E3.

## Security requirements: the MitigateNY remediation (owner, 2026-12-18)

This initiative also has to satisfy the observability items of NYS ITS's review of MitigateNY's security posture:
`MitigateNY-Security-Remediation-Plan.pdf` (plan date 2026-06-25) and its source tracker `ISO Issues.xlsx` (14 items;
its Status column is empty, so neither says which items are closed). Both are the owner's documents, outside the repo.
Of the 14 items, these touch observability:

| ITS # | Requirement (remediation task) | Covered by | Gap / owner |
|---|---|---|---|
| 11 | External uptime monitor (Pingdom, UptimeRobot, NYS-approved equivalent) **and** an APM ("Datadog, New Relic, etc."; task 2.5) | APM: E2 (rate, errors, latency per route; process saturation), E3 (database and Falcor), E4 (grouped errors), shown on E6, alerting from E8. Uptime: E7 gives the endpoint to poll | ITS has to accept an in-house APM for "etc."; B6 (OpenTelemetry export to Datadog / Grafana) is the fallback. Choosing and configuring the monitor service is infrastructure work |
| 10 | Persist failed login attempts (task 1.2, a cutover blocker). ITS's comment in the tracker: "should be SEIM – shipping logs to a central aggregator … compliance with NYS standards for log retention and tamper-evident storage" | Persisting already exists outside this plan: `auth.failed_logins` (IP and time), and login locks an IP out after 5 failures in 30 minutes (`auth/handlers/auth.js`), which is also #2's app counter | **Not covered: SIEM.** Telemetry lives in the database, is left out of backups and is not tamper-evident; B6 exports metrics, not security logs. Shipping logs (server and nginx logs, auth events) to an aggregator is an infrastructure task outside this initiative. `failed_logins` records no account, so a targeted account isn't visible |
| 9 | Log / audit retention policy, default 90 days (tasks 0.4, 3.3) | Every telemetry table has a retention period (E1): error samples 90 d; per-minute metrics 30 d, then hourly totals (no user ids) 1 y. `access_log` prunes at 90 days | E5's events: 90 days with user ids (configurable), anonymous totals 1 y (D7, decided 2026-12-19). Outside this initiative: `failed_logins` is never pruned |
| 3 | Last-seen tracking for the 90-day dormant-account sweep (task 3.1) | Not needed from telemetry: the sweep should read last login (recorded at sign-in), since `DMS_TELEMETRY=off` must not break it | — |

The rest of the tracker (#1 upgrades, #2 lockout, #4–7 encryption, secrets and TLS, #8 backup hashes, #12 restore
drill, #13 scans, #14 RPO / RTO) doesn't touch observability. Telemetry being left out of backups is consistent with
#12 and #14: a restore starts with empty telemetry tables, by design.

## Files Requiring Changes

T0 changes only this doc and the initiative. The later tasks will touch, at least:
- `src/dms/packages/dms-server/src/` — a new `telemetry/` module (writer, middleware, sampler), `index.js` wiring, `db/table-resolver.js` + SQL for the tables.
- `public/analytics.js` — identity, errors, (B2) Web Vitals, back-off.
- `src/dms/packages/dms/src/render/spa/dmsSiteFactory.jsx` — pass `user_id` to `configure()`.
- `src/dms/packages/dms/src/patterns/admin/settingsRegistry.js` — the Ops page.
- `deploy/stacks.mjs` `SKIP_DATA`; the garage backup job (outside this repo).

## Testing Checklist

- [x] Design reviewed by the owner; D1–D5 answered (2026-12-14; D6 privacy policy stays open)
- [ ] amuro agrees to the tracker and collector changes (E5, B2). E4 and E5 built them 2026-12-20 on the owner's word (D-E4-1 (b)): amuro to review the diff of `public/analytics.js` and `routes/analytics/`
- [ ] Garage backup command located (owner named: ssangdod@albany.edu, D5)
- [x] Budget measurement method agreed: a `perf/` run with the tracker on vs off (D4)
- [ ] One task doc per essential (E1–E6) filed under `plat_observability`
- [ ] Every later task's checklist includes: budget check on a site restored from backup (not a test site), and a pass in multi-tenant, SSR and sync modes (§5)
