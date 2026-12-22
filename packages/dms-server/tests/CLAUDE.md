# DMS Server Tests

## Philosophy

Tests should catch real bugs, not just exercise code for coverage metrics. Focus on:

1. **Integration tests with real databases** — Use SQLite for fast local tests and PostgreSQL via Docker for cross-DB verification
2. **Test via Falcor routes** — Use the graph harness to call routes like a real client would
3. **Workflow tests** — Simulate real user journeys (create site → add patterns → create pages → add sections)
4. **Auth tests** — Full HTTP integration tests covering all 45 auth endpoints
5. **Regression tests** — Every bug fixed gets a test to prevent recurrence
6. **Boundary tests** — Where data crosses systems (client→server, PostgreSQL↔SQLite differences)

Avoid:
- Mocking everything (you end up testing the mocks, not the code)
- Writing raw SQL in tests when you should test the Falcor routes
- Testing trivial getters/setters
- Tests that pass even when features are broken

## Never against a remote database

`npm test` preloads `tests/no-remote-dms.js`, which refuses any DMS config pointing at a Postgres server
other than localhost, and sets `DMS_DB_ENV=dms-sqlite-test`. Tests default to `dms-sqlite-test` (a local
SQLite file, `src/db/data/dms-sqlite-test.sqlite`), never `dms-sqlite`: on a dev machine that untracked
config can name production, and test runs wrote schemas into prod `dms3` before 2026-11-18.

Since 2026-12-19 the guard covers **auth** configs too: `src/index.js` defaults to `auth-sqlite`, which on a dev
machine can name the production auth database. `test-auth.js`, the one test that boots the server, defaults to
`auth-sqlite-test` (a local SQLite file). The guard doesn't cover `dama` configs, and server startup initializes every
`dama` config it finds, so run `test-auth.js` from a copy whose `src/db/configs` holds only the tracked test configs
when a real dama config is present.

## Test Structure

```
tests/
  graph.js              # Test graph harness - call Falcor routes directly
  postgres-docker.js    # Docker PostgreSQL lifecycle (start/stop/run/reset)
  replay.js             # Replay recorded browser requests
  test-sqlite.js        # SQLite adapter compatibility tests
  test-controller.js    # Controller function tests with real SQLite (SQLite-only)
  test-graph.js         # Graph harness sanity tests (SQLite or PostgreSQL)
  test-workflow.js      # Full DMS workflow via Falcor routes (SQLite or PostgreSQL)
  test-auth.js          # Auth system integration tests - 103 tests via HTTP (SQLite or PostgreSQL)
  test-schema-drift.js  # Guards create_*.sql against migrate_*.sql (no DB config needed)
  fixtures/
    schema-baseline.json  # What a pre-migration database is assumed to have
```

### Schema drift

`test-schema-drift.js` is the reason a column added to a `create_*.sql` cannot
silently skip existing databases. It fails with the exact `ALTER TABLE` to add,
so treat a failure as a to-do rather than a puzzle. Full contract in
`../CLAUDE.md` under "Schema migrations". Regenerate the baseline only alongside
the migrations it accounts for:

```bash
node tests/test-schema-drift.js --update
```

## Running Tests

### SQLite (default)

```bash
npm test                  # Run core tests (sqlite, controller, graph, workflow)
npm run test:sqlite       # SQLite adapter only
npm run test:controller   # Controller tests only (SQLite-specific raw SQL)
npm run test:graph        # Graph harness tests
npm run test:workflow     # Full workflow test
npm run test:auth         # Auth integration tests (103 tests)
npm run test:schema-drift # create_*.sql vs migrate_*.sql drift guard
```

### PostgreSQL (via Docker)

Requires Docker. Spins up a `postgres:17-alpine` container on port 5499, runs tests, tears down.
`DMS_TEST_PG_IMAGE` swaps the image (e.g. `postgis/postgis:16-3.4` for the source-rules suite). `waitReady`
waits for the image's "init process complete" log line, because PostGIS's longer first-start setup restarts
the server after the old two-`pg_isready` check had already passed.

```bash
npm run test:pg           # Start container, run graph + workflow + auth, stop container
npm run test:pg:auth      # Start container, run auth tests only, stop container
npm run test:pg:start     # Start container (manual control)
npm run test:pg:stop      # Stop and remove container (manual control)
npm run test:all          # Run all SQLite tests, then all PostgreSQL tests
```

The `test:pg` script handles cleanup even on test failure (try/finally). If Docker is not installed, it exits with a clear error message.

### Database selection via environment variables

Tests that support both databases read these env vars (defaulting to SQLite):

| Variable | Default | Used by |
|----------|---------|---------|
| `DMS_TEST_DB` | `dms-sqlite-test` | test-graph.js, test-workflow.js, test-auth.js |
| `DMS_AUTH_DB_ENV` | `auth-sqlite` | test-auth.js (auth database) |
| `DMS_DB_ENV` | `dms-sqlite-test` (set by `npm test`) | test-auth.js (DMS database for Falcor /graph) |

Example: run graph tests against PostgreSQL manually (container must be running):

```bash
DMS_TEST_DB=dms-postgres-test node tests/test-graph.js
```

### Which tests run on which databases

| Test file | SQLite | PostgreSQL | Notes |
|-----------|--------|------------|-------|
| test-sqlite.js | Yes | No | Tests the SQLite adapter directly |
| test-controller.js | Yes | No | Raw SQLite SQL (json_patch, etc.) |
| test-graph.js | Yes | Yes | Via `DMS_TEST_DB` env var |
| test-workflow.js | Yes | Yes | Via `DMS_TEST_DB` env var |
| test-auth.js | Yes | Yes | Via `DMS_AUTH_DB_ENV` (default `auth-sqlite-test`) + `DMS_DB_ENV` env vars |
| test-transactions.js | Yes | Yes | `withTransaction` contract + converted call sites; via `DMS_TEST_DB` |
| test-transactions-pg.js | No | Yes | PG-only: pg_stat_activity, per-backend trace, Bug 14 repro, DAMA deletes |
| test-transaction-guard.js | n/a | n/a | No DB: fails on hand-rolled BEGIN / old transaction API outside the adapters |
| test-sites.js | n/a | n/a | No DB: site hosting by `Host` (`src/sites/`) over HTTP, against a temp sites folder |
| test-cors.js | n/a | n/a | No DB: the API's CORS allow-list (`src/cors.js`; ITS 1.3, its-cors-lockdown.md) over HTTP: unset, every origin allowed; with the list on (`self`), a refused origin gets no CORS headers and a 403 preflight, no Origin unaffected; allowed are the request's own host, a hosted site (a real sites folder, exact and wildcard hosts), a hub tenant, `DMS_PUBLIC_URL`, `DMS_CORS_ORIGINS` (exact origins with scheme and port, `*.` patterns, `*`), localhost by `DMS_CORS_ALLOW_LOCALHOST` / `NODE_ENV`; the startup line. `npm run test:cors` (in `npm test`) |
| test-change-history.js | Yes | Yes | A dataset's `change_history` writes (`routes/dms/changeHistory.js`); via `DMS_TEST_DB` |
| test-source-rules.js | No | Yes (PostGIS) | DAMA source rules (`dama/rules`): generated SQL, routes, triggers, publish re-apply. Needs PostGIS: `npm run test:pg:source-rules` sets `DMS_TEST_PG_IMAGE=postgis/postgis:16-3.4` |
| test-source-indexes.js | Part 1 (no DB) | Yes | Source indexes (`routes/uda/source_indexes.js`): expression scanning, names/DDL, background builds and their state, the planner using an expression index for a UDA-built query, injection refusals, the always-enforced gate, the feature id. Needs a `dama-postgres-test` config on the same database: `npm run test:pg:source-indexes` |
| test-external-row-ownership.js | Part 1 (no DB) | Yes | External row writes (`routes/uda/rowWriteAuth.js`): `uda.data.create/edit/delete` need `edit-source-data` (refused under enforce, logged under log); `metadata.rowOwnership` lets a row's owner edit its declared columns only; `uda.sources.rowOwnership.set` needs `edit-source-permissions`; with `create` / `delete` an owner creates rows (the owner column stamped with their id, only `columns` + `createColumns` kept) and deletes their own. Needs a `dama-postgres-test` config: `npm run test:pg:external-row-ownership` |
| test-lookup.js | n/a | n/a | No DB: the `lookup` column type's route (`src/routes/lookup`): signed-in only, https + `DMS_LOOKUP_HOSTS` only, no redirects, JSON only, 1 MB cap, the 1-hour cache and the per-user limit (30 / 10 s), over HTTP with a stub `fetch`. `npm run test:lookup` (in `npm test`) |
| test-site-css.js | Yes | Yes | Per-site CSS (`src/css/siteCss.js`): the sheet's candidates (core, the selected theme, content minus cached rows), change-driven rebuilds, restart catch-up from the change log, the head rewrite and the two routes; the site route waiting for an app's first content scan (`DMS_CSS_SITE_WAIT_MS`, a slowed scan). Needs the app's Tailwind in a parent `node_modules` (skips otherwise). `npm run test:site-css` |
| test-plugins.js | n/a | n/a | No DB: the plugin contract (`src/plugins`): version ranges, manifest validation (package.json `dms` key, release `index.json`: safe paths, digests), the settings schema, an activation's config against it and the permission list, `register(host)` modules through `registerDatatype` (now_playing). `npm run test:plugins` |
| test-plugin-rows.js | Yes | Yes | The plugin row kinds through the write routes: `plugin` (install record) refused to every caller under every mode (`serverOnly`), `plugin_activation` and the site's `plugin_activations` list gated by `activate-plugins`, activation reads open; the activation write check through create / edit / massedit (a version not installed refused, none gets the current one; config against the version's settings; a version asking for permissions not accepted refused until they are sent, a fresh activation) and the hub admin's writer (`plugins/activations.js`, `acceptPermissions`) |
| test-plugin-migrations.js | Yes | Yes | Per-plugin migrations and their ledger (`src/plugins/migrations.js`): once, in order; the dialect variant; a failing one rolled back with its ledger row; changed or renumbered migrations stop the run; dry run |
| test-plugin-installer.js | n/a | n/a | No DB: fetching and storing a release over a local HTTP server (`src/plugins/installer.js`): signature hook required, every listed file checked (size, sha512, origin), atomic version folder, immutable versions |
| test-plugin-routes.js | n/a | n/a | No DB: installed plugins over HTTP (`src/plugins/routes.js`, `store.js`): install refused without `install-plugins`, installed + made current + recorded on the `plugin` row, the browser entry and listed files served (CORS, immutable), nothing unlisted, the SSR entry's file URL, installed server code registered under enforce; whether an app is the server's hub (`GET /_dms/plugins/host`); the admin's view (`GET /_dms/plugins/manage`: current, running server code, restart needed) and making a version current (`POST /_dms/plugins/:name/current`); the write-check registry (`routes/dms/write-checks.js`) with the activation check. `npm run test:plugin-routes` |
| test-theme-release.js | n/a | n/a | No DB: theme drafts built into plugin releases (`src/plugins/themeRelease.js`, `themeRoutes.js`; agent-themes-from-chat.md P3): the draft check (names, files by type and magic bytes, caps, markup / script URLs / prototype keys, font sources, unresolved `./` references), the generated client entry against a hostile theme (imported; gives the theme back, runs nothing), classes.txt and index.json, immutable versions, the name owned by the site that built it, 401/403/404 on the routes, the URL installer's signature rule unchanged. `npm run test:theme-release` (in `npm test`) |
| test-theme-drafts.js | Yes | Yes | `{site}|theme_draft` rows through the write routes under enforce: `manage-themes` on the site row to create, edit and read; the draft write check (problems refused, one draft per name). `npm run test:theme-drafts` (in `npm test`) |
| test-app-routes.js | Yes | Yes | An app's settings routes by app on every server (`/_dms/apps/:app/{pgenvs,plugins,app-settings}`; app-settings-pages.md phase 0): each family's verb on the app's own site row, staff-only attach, 404 for an unknown app or a bad name, tenant routes absent off a hub. Caller and judge stubbed. `npm run test:app-routes` |
| test-analytics.js | Yes | Yes | Web analytics (`routes/analytics`; platform-web-analytics.md): the per-app table's names in both split modes; the public collector by app + type (drops: unknown app, a type it lacks, tracking off, another app's host, a dev host on production, the rate limit; browser errors (E4) beside the events: app, release, browser, at most 10 a request, the same drops plus a crawler, a dev host and 30 a minute per IP; stored flags: bot_ua, bot_viewport, bot_hint, unverified_host); the Settings routes (401/403/manage-themes, counts without flagged rows, top lists, settings); the dashboard report (visits, visitors, bounce, duration, channels, per-host stacks, filters, the previous window); the SSR head tag. Caller and judge stubbed. `npm run test:analytics` (in `npm test`) |
| test-analytics-pg.js | No | Yes | Web analytics in a DataManager (`routes/analytics/expose.js`): same database → a Postgres VIEW in the pgEnv's `analytics` schema, live; another database (made here) → a copy appended in id order, once per row; removal leaves the app's rows; `scripts/import-analytics-history.js` (dry run, flags, re-run). `npm run test:pg:analytics` |
| test-telemetry.js | Yes | Yes | The telemetry writer (`src/telemetry`; `documentation/telemetry.md`): nothing written before `activate()`; one row per key per minute per process (sums, maxes, histograms) written at the boundary; a shutdown flush of a partial minute; append caps; the key cap's `__overflow__`; `DMS_TELEMETRY_USER_IDS=off` blanks `user_id`; `DMS_TELEMETRY=off`; a failed flush retried once then dropped; `writer_stats`; a new measure adds its column; `change_log` untouched; hourly rollup across processes, idempotent; retention per table; the job lease; `purgeApp`; the status route (`all-sites` only, row counts with `?rows=1`). A fake clock. `npm run test:telemetry` (in `npm test`), Postgres: `npm run test:pg:telemetry`. Budget check: `npm run bench:telemetry` (`--pg`), not in `npm test` |
| test-telemetry-http.js | Yes | Yes | Server health (`src/telemetry/http.js`, `process.js`, `read.js`; observability-e2-server-health.md) over real HTTP: routes keyed by template (mount path included, never the raw URL), `/graph` by Falcor method, a `/graph` 5xx's error sample (the reason, client IP, user agent, referring page and paths, through the real falcor-express; none for a 200), a hosted site's page and files, SSR and its assets by class, 200 random paths → one `[unmatched]` key; status classes, errors / refused / timeouts, a client abort counted once; the duration bucket; the app from `X-DMS-App`, `:app`, or the Host (one lookup per host, tenants apart); `DMS_TELEMETRY_HTTP` / `DMS_TELEMETRY` off; the sampler (CPU, memory, a 200 ms stall in loop delay, GC with `--expose-gc`, pools, ws) and its off switches; the read API against hand-computed rate, error rate and percentiles, per app, minute series, the hourly rollup plus the unrolled tail; saturation; the health route (`all-sites` only, `saturation=0`); `change_log` untouched. `npm run test:telemetry-http` (in `npm test`), Postgres: `npm run test:pg:telemetry-http`. Budget: `npm run bench:telemetry-http` |
| test-telemetry-db.js | Yes | Yes | Inefficiencies (`src/telemetry/db.js`, `falcor.js`, `sync.js`, `pgStatements.js`; observability-e3-inefficiencies.md): fingerprints (literals, `$N`, IN / ARRAY / VALUES lists, comments, per-app schemas, split and DAMA view tables collapse; the 300-character cut and hash; ops; telemetry statements skipped); adapter `query` / `promise` and transaction `query` / `promise` timed once each, errors counted, no literal or parameter value stored, the writer's own statements (incl. its information_schema lookups) uncounted; `DMS_TELEMETRY_DB` off; `db_queries` per request over real HTTP with concurrent requests apart; slow samples with route and app, capped, `slow` counting all; every statement's caller (a Falcor route's pattern after an `await`, a route template, middleware before routing, a background function by name), a route's statements still counted for its request, `queryCallers`, a slow sample's caller; Falcor get / set / call by pattern (paths, returned, errors rethrown, `this` kept); sync payloads; pg_stat_statements deltas against a stand-in (baseline, alias databases, reset, no extension); the reads and the health route's `section=`; `change_log` untouched. `npm run test:telemetry-db` (in `npm test`), Postgres: `npm run test:pg:telemetry-db`. Budget: `npm run bench:telemetry-db` |
| test-telemetry-errors.js | Yes | Yes | Error tracking (`src/telemetry/errors.js`; observability-e4-errors.md): fingerprints (values out of messages, line numbers and node_modules / Node frames ignored, the same on another host's checkout, another call site apart, non-Error values); scrubbing (emails, tokens, query values, long digit runs); counts per app / source / kind / release, one scrubbed and capped sample per fingerprint a minute, the user id and `DMS_TELEMETRY_USER_IDS=off`, `DMS_TELEMETRY_ERRORS=off`; browser errors (`recordClient`: frames without build hashes in Chrome and Firefox formats, extension and tracker frames skipped, apart from server groups, untrusted fields cut, the browser on the sample, no user); process-safety's `onFault` (uncaught exception, unhandled rejection, a throwing recorder); Falcor route throws by pattern (a returned `$error` not recorded); Express `next(err)` over HTTP with route template, app and user, SSR as `ssr`, a 4xx error not recorded, responses unchanged, E2's `http_metrics` row keeping its `:app`; an error loop (20,000, one sample); `topErrors` / `errorSamples` / `section=errors`; `change_log` untouched. `npm run test:telemetry-errors` (in `npm test`), Postgres: `npm run test:pg:telemetry-errors` |
| test-telemetry-alerts.js | Yes | Yes | Alerts (`src/telemetry/alerts.js`; observability-e8-alerts.md) with a fake clock and a stub mailer: error rate and p99 fire over threshold (static files not counted), stay quiet under it or the request minimum, resolve; event loop, heap and pool waits per process / pool, resolved when a process stops reporting; one email per tick, the cool-down (held, then sent; a flap inside it silent), a failed send retried, the hourly cap; the lease; dry run; off without recipients, SMTP or `DMS_ALERTS`; an unclean restart once (same host and pid told apart by `started_ms`), a clean one only with `DMS_ALERT_RESTARTS=all`; `markStopped`; a new error group once, no stack, an older one not, a browser's never; the routes (`all-sites`; addresses never shown). `npm run test:telemetry-alerts` (in `npm test`), Postgres: `npm run test:pg:telemetry-alerts` |
| test-telemetry-ops.js | Yes | Yes | Ops round 2 (E9; observability-e9-ops-round-2.md) with a fake clock, a stub mailer and temp SQLite auth / DAMA databases (never the configured ones): server starts told apart (new release, restart) with the hour either side; objectives (validation, bad = 5xx + slower than the limit counted once, 30-day report, burn rates, a fast burn mailed with what to do and resolved); silence (recorded, not mailed), ack, unsilence, history; DAMA queue / stuck / by worker / failures / late schedules and their alerts once each; failed sign-ins by reason, the real accounts tried most (what isn't an account never shown), locked now, one address's or account's attempts, the alert; page speed (pages folded, devices, a missing value not a 0, p75 and verdicts); capacity sizes, snapshot, growth, and the jobs taking no snapshot for a caller's own db; the routes (`all-sites`, writes, a bad body refused). `npm run test:telemetry-ops` (in `npm test`), Postgres: `npm run test:pg:telemetry-ops` |
| test-telemetry-usage.js | Yes | Yes | Product events (`src/telemetry/usage.js`; observability-e5-product-events.md): `verbsFor` against the page vocabulary (create, edit, publish, permissions, delete; any-of names its first; no rule / no change name nothing); the Falcor write path as an editor and as an `<app> Admin`, named the same, an unchanged edit not counted; noted-not-committed not counted, commit once; `DMS_TELEMETRY_USER_IDS` / `DMS_TELEMETRY_USAGE` off; `session_links` (once an hour per process, bad session ids refused, nothing with user ids off); daily totals (DAU / WAU / MAU, new users, events and users per event) against hand-counted values, rerun idempotent; weekly cohorts; `DMS_TELEMETRY_USER_ID_DAYS` pruning `user_events` and `error_samples`; `/usage` (`all-sites`, one app, emails stubbed). Uses `DMS_TEST_DB`. `npm run test:telemetry-usage` (in `npm test`), Postgres: `npm run test:pg:telemetry-usage` |
| test-health.js | n/a | n/a | No DB: `GET /_dms/health` (`src/health`; observability-e7-health-endpoint.md) over HTTP with stub databases: 200 ok / 503 unavailable, a database slower than the timeout answered at the timeout, nothing named in the body, the 5 s cache and a shared in-flight check, one log line per change of state, HEAD, `no-store`, answering ahead of a catch-all on any Host. `npm run test:health` (in `npm test`) |
| test-worker-env.js | n/a | n/a | No DB: the environment forked workers and spawned tools get (`src/dama/tasks/worker-env.js`): signing secrets and unrelated credentials left out, the worker chain's variables kept, a real fork checked. `npm run test:worker-env` |
| test-plugin-isolation.js | Yes (dama-sqlite-test) | No (the Postgres side is `-pg` and `-sql`) | Isolated (T2) plugins (`src/plugins/isolation`): the probe plugin (`fixtures/plugins/iso_probe`) installed as an isolated release and called over HTTP. Escape attempts from the sandbox (server config, `/proc/<pid>/environ`, home, network, env), the proxy (cookies/Authorization stripped, forged user header dropped, socket secret, HTML refused, body cap, write gate), host members by capability, stamped sources, the structured source API, workers and schedule hooks in the plugin process, an undeclared worker refused, crash backoff and give-up, idle stop and cold start. Uses bubblewrap when installed, else `DMS_PLUGIN_SANDBOX=none` with the escape checks skipped. In `npm test` |
| test-plugin-isolation-pg.js | No | Yes | Postgres for isolated plugins (`isolation/pg.js`): the facts the design rests on (a trigger runs as the writer, `RESET ROLE`, a role timeout is only a default), the plugin login's limits, server-owned tables, `adoptTable` stripping code, grants from the catalog, the audit, the watchdog, the checklist. `npm run test:pg:plugin-isolation` |
| test-plugin-isolation-sql.js | No | Yes | The pilot: the probe plugin with the `sql` capability in its sandbox, trying to get past its login (catalog, functions, DO, public, server files, COPY PROGRAM, SET ROLE), building and adopting a table, a view pointed only at an owned table, grants following the catalog, sessions ended on stop. `npm run test:pg:plugin-isolation-sql` |
| test-push.js | Yes (its own temp auth DB) | No | Web Push (`src/push`) and the write hook (`src/writeHook.js`): `/push/key` null without VAPID keys, subscribe needs a token and a valid https endpoint / topic / page address, devices per user and topic, 20 kept, send with a per-device link, a 404/410 device removed, `/push/test`, unsubscribe by endpoint without a token; the hook gets the parsed row after a change and a throwing hook never reaches the writer. The push service is stubbed. `npm run test:push` (in `npm test`) |
| test-device-login.js | Yes (its own temp auth DB) | No | Browser-approval sign-in (`auth/handlers/device.js`): codes single use, stored hashed, 10-minute expiry, another project refused, deny reported, no token before approval, `slow_down` for fast polls, wrong-code guesses limited, the token revoked by sign-out-everywhere (also between approval and poll). `npm run test:device-login` (in `npm test`) |
| test-login-lockout.js | Yes (its own temp auth DB) | No | Sign-in lockout (`auth/handlers/auth.js login`; ITS #2 / #10): 5 failures from one IP lock that IP, 5 for one account from any IP lock the account (unknown addresses too, same message), refused attempts not extending the lock, mixed case one account; each failure stored with the address and a reason (`bad_password`, `unknown_user`, `locked_ip`, `locked_account`) and logged once as `[auth] login_failed ip=… email_hash=… reason=…` with no email. `npm run test:login-lockout` (in `npm test`) |
| test-log-retention.js | Yes (its own temp auth DB) | Yes | Log retention (`auth/retention.js`; ITS #9): off when `DMS_LOG_RETENTION_DAYS` is unset (nothing deleted, no timer), a bad value deletes nothing; when set, `failed_logins` / `logins` older than the window deleted and newer kept, each user's latest sign-in per site kept however old, more rows than a batch, a rerun deletes nothing, request log files by age (other files kept). `npm run test:log-retention` (in `npm test`), Postgres: `npm run test:pg:log-retention` |
| test-oauth.js | Yes (its own temp auth DB) | No | OAuth 2.1 for the remote MCP server (`auth/oauth.js`, `mcp/index.js`): metadata, dynamic registration (https / loopback redirect URIs only, rate limit), authorize → consent → code → tokens, PKCE S256 required, codes single use (reuse revokes the refresh token), exact redirect URI, resource binding, confidential clients, refresh rotation, client ID metadata documents (never fetched from a private address), revocation by sign-out-everywhere; over HTTP, `/mcp` 401 with `WWW-Authenticate`, query tokens and foreign origins refused, the remote tool list (skipped when `@availabs/dms-mcp` isn't resolvable). `npm run test:oauth` (in `npm test`) |
| test-tenant-signup.js | Yes (its own temp DMS and auth DBs) | No | Hub sign-up as one call (`routes/tenants/signup.js`; publish-to-the-hub.md P1) under enforce on a multi-tenant server, over HTTP: account, project, groups, tenant site row, tenant row and hub entry; sign-in to the new project; the new admin builds the site with the returned token; 409 taken (tenant, project or group), 400 reserved / malformed / short password / bad email, 401 wrong password, a refused sign-up burns no name; a second site by password or by token; the per-address and per-email limits (`signup_attempts`); 10 at once with hub-row edits interleaved all land in `tenants`; signed-out writes to the hub rows refused; `/init/setup` the hub's project only; the confirmation mail, `tenantVerified` / `mayPublish`; hub staff sign others up. `npm run test:tenant-signup` (in `npm test`) |
| test-static-releases.js | Yes | Yes | Static app releases and per-app content origins (`src/app_content/releases.js`, `index.js`; publish-to-the-hub.md P2/P3) under enforce, over HTTP with the caller from a test header: never published serves the working files; publish → v1 live, working edits invisible until v2, rollback (named and "the one before"), `/_app_v/<n>/` immutable, the live path revalidated, working files `no-store`; one blob per sha256; blob and release rows refused to change through the row API (admin too), releases never made there; edit-app (not edit-pattern, not use-app) publishes / lists / rolls back / previews and owns `live_release`; a pointer to another instance's release served as an error; concurrent publishes take distinct versions; the verification hook; signed, expiring preview links; host templates, names in host labels, another app's paths 404 on an app's host, the `*.localhost` default on a local multi-tenant server. `npm run test:static-releases` (in `npm test`) |
| test-file-intake.js | Yes | Yes | Files in from outside an agent (`src/file_intake`; agent-design-systems-full-method.md P7) under enforce, over HTTP with the caller from a test header; nothing reaches the internet. The address guard (private, loopback, link-local, CGNAT, multicast, reserved and the IPv6 forms incl. v4-mapped, NAT64, 6to4, Teredo refused, before connecting; a name resolving to any of them; every redirect hop; redirect / size / gzip / timeout caps) against a local server the guard is told to allow; file types by bytes and the SVG rule; font stylesheets (latin faces, values cleaned); upload links (made only by someone who may write the target, used only by that account, before expiry, a lost grant refuses), uploads written as file rows / draft files through the write checks, the content origin's SVG policy; import into an app and a draft, a font stylesheet's files with the `@font-face` text and theme `fonts` entries, private URLs refused by the route's own guard. `npm run test:file-intake` (in `npm test`) |
| test-screenshot.js | n/a | n/a | No DB: page_screenshot (`src/screenshot`; agent-design-systems-full-method.md P8). The origins a render may open (the server's own, `DMS_PUBLIC_URL`, `DMS_SCREENSHOT_SITE_ORIGINS`, a hub's `<tenant>.<root>` for that app only; never the Host header, another tenant or an alias), the per-request rule (allowed / proxied public https / refused), the route with an injected renderer (paths on the server's own origin, foreign URLs refused, a static app's working files only for edit-app via a preview link, `as_user` a session for the caller given to the site origin only, the per-user limit, the shot record design_check reads), the 501 without a browser; with playwright-core and a Chromium, a real render where an off-site image, redirect, frame and fetch never reach a second server, and downscaling. `npm run test:screenshot` (in `npm test`) |
| test-config-dirs.js | n/a | n/a | No DB: config lookup across `DMS_DB_CONFIG_DIRS` + `src/db/configs` (order, duplicates, missing folders, sqlite paths). `npm run test:config-dirs` |
| test-perf.mjs | n/a | n/a | No DB: the perf engine (`src/perf/`): statistics, run settings, aggregation, comparison, mode detection. `npm run test:perf` (`node --test`; in `npm test`) |
| test-perf-routes.js | n/a | n/a | No DB; needs a Chrome or Chromium. Performance runs from the admin (`src/perf/index.js`) over HTTP against a tiny local site: origin refusals (private, not https, not the request's own), 401/403 with edit-pattern enforced, a 2-page run with its report and run.json, 409 for a second run, cancel, the runs list, compare, `DMS_PERF_KEEP`. Caller and judge stubbed. `npm run test:perf-routes` |
| test-tile-join-pg.js | No | Yes (PostGIS) | Joined map tiles over a Postgres join view (`dama/tiles/tiles.rest.js`, joined-tile-nested-loop-fix.md): both CTEs `AS MATERIALIZED`, the tile byte-identical to the inlined statement's, the join computed once. Needs a local-only `dama-postgres-test` config (role dama, localhost:5499, `dms_test`): `npm run test:pg:tile-join` |
| test-dama-readonly.js | No | Yes | `"readOnly"` DAMA configs: config rules, no init, writes refused (pool, transactions, a worker's own client). Makes its own database and temp configs: `npm run test:pg:dama-readonly` |

## Test Graph Harness

The `graph.js` module provides a harness to call Falcor routes directly without HTTP:

```js
const { createTestGraph } = require('./graph');

// Create a test graph — pass database config name
const graph = createTestGraph('dms-sqlite-test');       // SQLite (default)
const graph = createTestGraph('dms-postgres-test'); // PostgreSQL

// Database info
console.log(graph.dbType); // 'sqlite' or 'postgres'

// GET request - query data
const result = await graph.getAsync([
  ['dms', 'data', 'myapp+mytype', 'length']
]);
console.log(result.jsonGraph.dms.data['myapp+mytype'].length);

// CALL request - create item
const createResult = await graph.callAsync(
  ['dms', 'data', 'create'],
  ['myapp', 'mytype']
);

// CALL request - edit item
await graph.callAsync(
  ['dms', 'data', 'edit'],
  [itemId, { title: 'New Title', count: 42 }]
);

// CALL request - delete items
await graph.callAsync(
  ['dms', 'data', 'delete'],
  ['myapp', 'mytype', id1, id2, id3]
);

// Callback-style API also available
graph.get([paths], (error, result) => { ... });
graph.call(callPath, args, (error, result) => { ... });

// respond() for replaying recorded requests
graph.respond({ queryStringParameters: { method: 'get', paths: '...' } }, callback);
```

## Docker PostgreSQL Helper

The `postgres-docker.js` module manages a disposable PostgreSQL container for testing.

**Container config:**
- Image: `postgres:17-alpine`
- Port: 5499 (host) → 5432 (container)
- Database/user/password: `dms_test`
- Container name: `dms-test-postgres`

**CLI usage:**
```bash
node tests/postgres-docker.js start   # Start container, wait for ready
node tests/postgres-docker.js stop    # Stop and remove container
node tests/postgres-docker.js run     # Start, run all PG tests, stop (even on failure)
node tests/postgres-docker.js run tests/test-auth.js  # Run specific test
node tests/postgres-docker.js reset   # Drop and reinitialize schemas
```

**Programmatic usage:**
```js
const { start, stop, waitReady, resetDb, hasDocker } = require('./postgres-docker');

start();           // docker run ...
await waitReady(); // pg_isready poll (30s timeout, survives PG restart cycle)
resetDb();         // DROP + re-run dms.sql and auth_tables.sql
stop();            // docker stop + rm
```

**Database configs** for the Docker container:
- `src/db/configs/dms-postgres-test.config.json` — DMS tables (role: dms)
- `src/db/configs/auth-postgres-test.config.json` — Auth tables (role: auth)

Both point at `localhost:5499` / `dms_test`.

## Recording & Replaying Browser Requests

To capture real browser interactions for debugging or test generation:

```bash
# Start the server with request logging
DMS_LOG_REQUESTS=1 npm run dev
```

This creates `logs/requests-<timestamp>.jsonl` with one JSON object per line containing:
- `seq` - Request sequence number
- `timestamp` - ISO timestamp
- `method` - HTTP method (GET/POST)
- `body` / `query` - Request parameters (Falcor params in body for POST, query for GET)
- `response` - The full JSON response from the API
- `status` - HTTP status code
- `duration` - Request duration in milliseconds

To replay recorded requests:

```bash
# Replay against test database
node tests/replay.js logs/requests-2026-01-28T12-00-00-000Z.jsonl

# Options via environment variables
DB_NAME=dms-sqlite-test STOP_ON_ERROR=1 node tests/replay.js <file>
```

## Writing New Tests

### Prefer Falcor Routes Over Raw SQL

**Good** - Test through the Falcor routes like a real client:
```js
const DB_NAME = process.env.DMS_TEST_DB || 'dms-sqlite-test';
const graph = createTestGraph(DB_NAME);

// Create via route
const result = await graph.callAsync(['dms', 'data', 'create'], ['myapp', 'mytype']);
const id = Object.keys(result.jsonGraph.dms.data.byId)[0];

// Query via route
const data = await graph.getAsync([['dms', 'data', 'byId', id, 'data']]);
```

**Avoid** - Writing raw SQL in tests (except for adapter/controller unit tests):
```js
// Only do this for low-level adapter tests
await db.query('INSERT INTO data_items...', [...]);
```

### For Bug Fixes (Regression Tests)

When you fix a bug:
1. Write a test that would have caught it
2. Verify the test fails before your fix (or reason about it)
3. Verify it passes after
4. Name it descriptively: `testJsonColumnParsing`, `testParameterReuse`

### For New Features (Workflow Tests)

Simulate how the client actually uses the feature:
1. Use the test graph harness
2. Call routes in the same sequence the client would
3. Verify intermediate and final states
4. Clean up via delete routes

### Test Patterns

**Setup:**
```js
const { createTestGraph } = require('./graph');
const DB_NAME = process.env.DMS_TEST_DB || 'dms-sqlite-test';
const TEST_APP = 'my-test-' + Date.now();
let graph = null;

async function setup() {
  graph = createTestGraph(DB_NAME);
}
```

**Assertions:**
```js
if (result.jsonGraph?.dms?.data?.byId?.[id]?.app !== TEST_APP) {
  throw new Error(`Expected app=${TEST_APP}, got ${actual}`);
}
```

**Cleanup via delete route:**
```js
await graph.callAsync(['dms', 'data', 'delete'], [TEST_APP, type, ...ids]);
```

## Cross-Database Gotchas

When writing tests that run on both SQLite and PostgreSQL, watch for:

- **COUNT returns string on PostgreSQL** — `pg` driver returns `bigint` as string; the controller normalizes this but raw queries won't
- **Boolean columns** — Use `TRUE`/`FALSE` keywords, not `1`/`0` (PostgreSQL has real booleans, SQLite treats booleans as integers)
- **JSON operators** — PostgreSQL uses `->>` natively; SQLite uses `json_extract()` with the adapter translating `->>` syntax
- **Timestamps** — PostgreSQL returns timezone-aware timestamps; SQLite returns plain strings
- **Type coercion** — PostgreSQL `->>` always returns text; SQLite `->>` can return integers (e.g., `0` instead of `"0"`)

## Databases

**SQLite:** Tests use files in `src/db/data/` (gitignored). Files persist between runs; tests should clean up or be tolerant of existing data. Auth tests delete and recreate `auth.sqlite` (plus `-shm` and `-wal` journal files) on each run.

**PostgreSQL:** The Docker container provides a fresh database. `resetDb()` drops and recreates all schemas from the SQL files before each test run.

## Adding New Test Files

1. Create `test-<name>.js` in this folder
2. Add to `package.json` scripts if needed
3. Read `DMS_TEST_DB` env var to support both databases (default to `'dms-sqlite-test'`)
4. Use the graph harness for route testing, or import adapters for low-level tests
5. Follow the pattern in existing test files
