# dms-server environment variables

Every variable dms-server reads (`process.env.*` under `packages/dms-server/src`), what it does and its
default. `npm start` / `npm run dev` load the project root `.env` (dms-template's), then `packages/dms-server/.env`,
which wins (Node `--env-file-if-exists`); a variable already set in the shell wins over both. Copy-ready examples: dms-template's `.env.example` (the operator-facing ones) and
`packages/dms-server/.env.example` (local overrides). Keep this file in step when a variable is added: grep
`process.env` under `src/` and compare.

⚠ `dms-sqlite` / `auth-sqlite` are fallback config names in several places. Check what those config files
point at before starting a server or a script with defaults; on some machines they are production databases.

## Server and databases

`npx dms-server` (`bin/dms-server.js`) starts the server with nothing configured: it fills in the variables
below that are unset (a SQLite database, a generated `JWT_SECRET`, `DMS_VAR_DIR`, `HOST=127.0.0.1`,
`DMS_AUTH_MODE=enforce`, and server render in an app folder), keeping its files in `.dms/` of the working folder.
`node src/index.js` and `npm start` do none of that and behave as described here.

| Variable | Default | What it does |
|---|---|---|
| `DMS_CORS_ORIGINS` | unset: every origin allowed | Turns the API's CORS allow-list on. Then only this server's own sites (hosted sites, hub tenants and their domains, `DMS_PUBLIC_URL`) and the origins listed here may call it from a browser: comma-separated origins (`https://mitigateny.org`) or subdomain patterns (`https://*.example.org`). `self` alone allows the server's own sites only. Sites hosted elsewhere, e.g. on Netlify, must be listed or their pages can't read the API. Unset, empty or `*`: every origin, exactly as before 2026-12-20. With the list on, `Origin: null` (sandboxed frames, `file://`) is refused. `src/cors.js` |
| `DMS_CORS_ALLOW_LOCALHOST` | on unless `NODE_ENV=production` | With the allow-list on, `1` lets `localhost`, `*.localhost`, `127.0.0.1` and `[::1]` (any port) call the API: a developer's local Vite against this server. `0` refuses them. |
| `PORT` | `3001` | HTTP port. |
| `HOST` | — (every interface) | Address to listen on. The `dms-server` launcher sets `127.0.0.1` when it is unset. |
| `DMS_VAR_DIR` | — (`<package>/var`, logs in `<package>/logs`) | One folder for every file the server writes while running: uploads, plugins, compiled CSS, PDF exports, backups, the task host id, perf reports, request logs (`<DMS_VAR_DIR>/logs`). Relative to the working folder. A folder's own variable (`DMS_PLUGINS_DIR`, `DMS_CSS_DIR`, `DMS_PERF_DIR`, `DAMA_ETL_DIR`, `DMS_DELETE_BACKUP_DIR`, `DMS_TENANT_BACKUP_DIR`) still wins. The launcher sets `.dms/var` (`src/utils/var-dir.js`). |
| `DMS_APP_ROOT` | — (five folders above `src/index.js`) | The app's folder for server render: where `index.html`, `src/entry-ssr.jsx` and `DMS_DIST_DIR` (with the per-site CSS manifest, `DMS_CSS_MANIFEST`) are found, and whose installed `@availabs/dms` supplies the render setup. The launcher sets it to the working folder. |
| `DMS_DB_CONFIG_DIRS` | — | Extra folders of database configs (`<name>.config.json`), colon-separated, searched in order before the built-in `src/db/configs/`, which is always searched last. Relative entries resolve against the working directory. A folder that doesn't exist, or a name found in two folders, throws. dms-template sets it to its root `db-configs/` (`src/db/config.js configDirs`). |
| `DMS_DB_ENV` | `dms-sqlite` | DMS database config: a config name, without `.config.json`, found in `DMS_DB_CONFIG_DIRS` or `src/db/configs/`. |
| `DMS_AUTH_DB_ENV` | `auth-sqlite` | Auth database config. |
| `DAMA_DB_ENV` | — | An extra DAMA pgEnv to initialise at boot, besides those the configs declare. |
| `DMS_SPLIT_MODE` | `per-app` | `legacy` or `per-app` table layout, when the config sets no `splitMode`. A legacy-layout database must say `legacy` here or in its config; since 2026-11-10 nothing infers it (see `../packages/dms-server/CLAUDE.md`). |
| `DMS_LOG_GRAPH` | `0` | `1` logs a `[graph]` line per `/graph` request (method, paths, ms). Off since E3: `falcor_metrics` records the same. |
| `DMS_LOG_REQUESTS` | `0` | `1` writes every Falcor request to `logs/requests-<ts>.jsonl` (replay with `tests/replay.js`). |
| `NODE_ENV` | — | `development` lets two-part hosts (`x.localhost`) carry a subdomain. |
| `DMS_EXIT_ON_UNCAUGHT` | unset | `1` exits on an uncaught exception instead of logging and staying up (`utils/process-safety.js`). |
| `DMS_HEAP_SNAPSHOT_MB` | `0` (off) | Write one `.heapsnapshot` when the heap passes this many MB (OOM diagnosis). |
| `DMS_EXTRA_DATATYPES` | — | Path to an app's datatype registration module, `require()`d at boot. |
| `DMS_PAGE_DELETE_HOOK` | — | Path to an app's page-delete hook module. |
| `DMS_WRITE_HOOK` | — | Path to an app's write-hook module (`src/writeHook.js`): called after every committed row write with `({ action, app, type, id, data, revision }, { controller, authDb, push })`. Never blocks a write. dms-template's images set it to `hooks/register_write_hooks.js` (chat Web Push). |

## Auth (JWT)

| Variable | Default | What it does |
|---|---|---|
| `JWT_SECRET` | — | Signing secret. Required in production. |
| `JWT_EXPIRY` | `30d` | Login token lifetime (`jsonwebtoken` syntax), also for a token from the browser-approval sign-in (`/device/*`, `auth/handlers/device.js`). The client renews the token while the site is used (`POST /auth` signs a fresh one; `patterns/auth/api.js renewSession`), so this is how long a device stays signed in unused. Was `6h` until 2026-12-08. Sign out everywhere: `POST /sessions/revoke` (`users.session_version`). |
| SMTP: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_SECURE` | — | Outgoing mail (signup, invites, password reset). Without them email is a no-op. |

## Remote MCP and its OAuth sign-in

`/mcp` serves the dms MCP tools over Streamable HTTP, and `/oauth/*` plus `/.well-known/oauth-*` sign a chat
app's connector in (`src/mcp/index.js`, `src/auth/oauth.js`; agent-themes-from-chat.md P5). On only when
`@availabs/dms-mcp` is resolvable (the app's own install under `DMS_APP_ROOT`, this package's, or the sibling
package in the library repo). The connector URL is `<server>/mcp` for the site the address shows, or
`<server>/mcp/<app>/<type>`. On a multi-tenant server a tenant's address means that tenant's site
(`https://<tenant>.<root>/mcp`; `auth/oauth.js defaultSiteFor`, publish-to-the-hub.md D6), any other address the
server's own (`DMS_APP`, `DMS_TYPE`). A hub must therefore leave `DMS_PUBLIC_URL` unset and let its proxy pass
the original host: a fixed public URL would make every tenant's bare `/mcp` the hub's.

| Variable | Default | What it does |
|---|---|---|
| `DMS_MCP_HTTP` | on | `0` turns `/mcp` and the OAuth endpoints off. |
| `DMS_PUBLIC_URL` | the request's own `<protocol>://<host>` (`X-Forwarded-Proto` / `X-Forwarded-Host` behind a proxy) | The address users and chat apps reach this server at, e.g. `https://site.example.org`. The OAuth issuer, every metadata URL and the links the tools return are built on it. Set it when a proxy does not pass the original host. |
| `DMS_OAUTH_CONSENT_URL` | `<public URL><DMS_AUTH_PATH or /auth>/device` | The consent page: the auth pattern's device page, which also answers `?request=<id>`. Set it when the site's pages are served from another address than this server. |
| `DMS_OAUTH_ACCESS_TTL_S` | `3600` | Lifetime of an OAuth access token, in seconds. It is an ordinary session token for the site's project, signed shorter than `JWT_EXPIRY`. |
| `DMS_OAUTH_REFRESH_TTL_S` | `2592000` (30 days) | Lifetime of a refresh token. Replaced at each use. Both tokens stop working when the user signs out everywhere (`users.session_version`). |
| `DMS_MCP_ALLOWED_ORIGINS` | `https://claude.ai,https://chatgpt.com` | Browser origins allowed to call `/mcp` besides the server's own (a request with any other `Origin` gets 403). Requests without an `Origin` header (the chat apps' servers, the SDK) are not affected. |
| `DMS_MCP_API_HOST` | `http://127.0.0.1:<PORT>` (or `HOST` when it names an address) | Where the tools behind `/mcp` call this server's own API. |
| `DMS_FILE_IN_MAX_BYTES` | `5242880` (5 MB) | The largest file an upload link or `file_import` takes into a static app (`src/file_intake`). Into a theme draft the draft's own 1 MB a file applies when lower. |
| `DMS_UPLOAD_LINK_MINUTES` | `30` (at most 1440) | How long an upload link (`POST /_dms/files/:app/upload_links`, the MCP tool `upload_link`) works. Signed with a key derived from `JWT_SECRET`; only the account that asked for it can use it. The upload page is `<DMS_AUTH_PATH or /auth>/upload`. |

## Web Push

| Variable | Default | What it does |
|---|---|---|
| `VAPID_PUBLIC_KEY` | — | Web Push key pair (`src/push`). Make one with `npx web-push generate-vapid-keys`. Without all three variables push is off: `POST /push/key` answers `publicKey: null` and nothing is sent. Replacing the keys stops every existing device's pushes; each re-subscribes the next time its reader turns push on. |
| `VAPID_PRIVATE_KEY` | — | The private half. A secret. |
| `VAPID_SUBJECT` | — | Who runs the server, for the push services: `mailto:<address>` or an `https://` URL. Apple's refuses a placeholder. |

## Permissions rollout

**One mode.** `DMS_AUTH_MODE` decides for every guard (`routes/auth/settings.js`); `DMS_AUTH_ANON` can tighten it for signed-out callers. Every decision is
made by `routes/auth` `authorize` (pure) and turned into an allow or a refusal by `applyMode`
(`report.js`), the one place a refusal is logged. Two things a call site may say about itself, because
the history is real: DMS reads were enforced before the mode existed and stay so (`mode: 'enforce'`);
vector tiles never enforce (`mode: 'log'`); and the surfaces that enforced a source's own grants before
the mode existed — the external-source UDA writes, the auth-row handlers — are `strict`: under `log`
they refuse everything but what the blank-row rule alone refuses. Background:
`planning/tasks/current/auth-layer-simplification.md`.

| Variable | Default | What it does |
|---|---|---|
| `DMS_AUTH_MODE` | `log` | `log` allows, and records every would-deny in the console and the access log; `enforce` refuses. One mode for EVERY guard — `dms.data.*` writes, dataset source routes, dataset reads, the auth row, uploads and datatype routes. Move to `enforce` only once the access-log page is clean for the site. Exception: a data type registered with `registerDatatype(name, def, { authMode: 'enforce' })` (plugins installed at run time) has its routes judged under `enforce` whatever this says (`withEnforcedAuth`). |
| `DMS_AUTH_ANON` | unset | `enforce` refuses a signed-out caller wherever the rules do, even under `DMS_AUTH_MODE=log`. Before setting it, look in the access log for signed-out would-deny rows: anything meant to work signed out (a public form) needs its `public` grant. |
| `DMS_AUTH_SECTIONS` | unset (refuses) | Sections are as private as the pages that list them (admin-permissions.md, "Sections follow their pages"). `log` serves a section, a dataset query over a site's own rows and an edit's reply even when they should be refused, and records each as a would-deny: the quick way back if a page loses a section it should show. Needs a restart. Sync is not affected by it. |
| `DMS_QUERY_TEXT` | unset (refuses) | The columns, filters, joins, grouping and sorting a page's query spells out may only compute on the columns of the datasets it names (`routes/uda/queryText.js`). A refused query answers empty, a refused column arrives empty, a refused map tile answers 400, and the server log says why (`[query text] refused: …`). `log` runs them and logs `would refuse` instead: the quick way back if a page loses a section it should show. Needs a restart. A function that only computes and is missing from the list belongs in that file. |
| `DMS_SYNC_AUTH` | unset | `1` requires a signed-in user on the sync endpoints (`/sync/*`), public pages included. Not needed to protect restricted rows: sync reads follow the rows' grants. |
| `DMS_SYNC_ROOMS` | unset | `enforce` applies the live-edit room checks to older clients too. Set it once every site on the server has been redeployed with a build from 2026-12-22 or later and `unidentifiedRoomJoins` in the `[sync-stats]` log line stays at zero. |
| `DMS_STALE_WRITES` | `log` | The stale-write guard on `/sync/push` (`routes/sync/rowTag.js`, `planning/tasks/current/sync-stale-write-guard.md`). Every synced row is served with a `tag` (a hash of its data); a push onto a stored row names the tag it was made on as `base`. A base that isn't the row's current tag is always refused (409 `DMS_STALE_BASE`, with the current row). A push that names no base is allowed and logged under `log`, refused under `enforce` (428 `DMS_BASE_REQUIRED`, with the current row). Set `enforce` once every client in use sends a base (a build with the guard); old open tabs then can't save until they reload. `dms.data.edit` takes an optional base and refuses a stale one under both. |
| `DMS_CHILD_SWEEP_MODE` | `delete` | Deleting child rows a page / pattern no longer lists, or whose owner is deleted: `delete` (default since 2026-11-16), `log` (report only), `off`. A row is deleted only when its `data.parent_id` names the page that dropped it (or was deleted) and no other row in the app still lists it in a declared list (`sections`, `draft_sections`, …), in any pattern. Orphans left before the switch are not cleaned up. |

### Auth levels

A group's `auth_level` (0–10) decides nothing (owner 2026-11-03; the level rules were deleted on
2026-11-04). Only a grant on the site's auth pattern row (`auth-users`, `auth-groups`, `view-as`, `*`)
or `${app} Admin` membership passes an auth handler. Levels stay in the auth DB and stay settable
(`/group/project/adjust`, `*` on the auth row) because older servers read them;
`src/scripts/audit-auth-levels.js` converts an app's levels to grants.

### Which rules the judge reads

Each row kind's rule is authored in the client's format files (`rules` on a format object),
collected at registration (`patterns/deriveAuthRules.js`) and registered in the site's own
`formats` table (`dms_<app>.formats` under per-app split mode) by `scripts/register-formats.js` (server-side, dry run by default; the only writer —
no client can write the table, see `routes/auth/formats.js`). `routes/auth/owners.js` `ruleFor`
reads the table first, then the stamp on the nearest ancestor that carries one (`data.authRules`,
written at create for one more release), then the built-in copy (`routes/auth/rules.js`). There is
no flag: the rules interpreter (`judge.js`) is the only judge.

## Access log

| Variable | Default | What it does |
|---|---|---|
| `DMS_ACCESS_LOG` | `on` | `off` stops recording refusals (`src/access-log`). |
| `DMS_ACCESS_LOG_DAYS` | `90` | Rows not seen for this many days are deleted (checked at most once a day). |
| `DMS_LOG_RETENTION_DAYS` | unset (off) | Whole days to keep the sign-in logs and request log files (ITS #9; `auth/retention.js`). When set, a daily job deletes `failed_logins` and `logins` rows older than this, keeping each user's latest sign-in per site, and removes `requests-*.jsonl` files (`DMS_LOG_REQUESTS`) older than this. Unset: nothing deleted. A value that isn't a positive whole number deletes nothing and logs a warning. |

## Telemetry

The observability writer (`src/telemetry`, `documentation/telemetry.md`; initiative `plat_observability`).

| Variable | Default | What it does |
|---|---|---|
| `DMS_TELEMETRY` | `on` | `off` stops recording and writing telemetry, and its jobs (rollup, retention). |
| `DMS_TELEMETRY_USER_IDS` | `on` | `off` blanks every identifying column (`user_id`, `user_email`, declared ones) before a row is held, and stores nothing in a session-to-user link table (`links: true`). Anonymous session ids are kept. |
| `DMS_TELEMETRY_MAX_KEYS` | `10000` | Distinct keys per table per minute; more fold into one `__overflow__` key and count as dropped. |
| `DMS_TELEMETRY_MAX_APPEND` | `5000` | Appended rows (events, error samples) per table per minute; more are dropped and counted. |
| `DMS_TELEMETRY_FLUSH_MS` | `60000` | How often closed minutes are written. Tests shorten it. |
| `DMS_TELEMETRY_HTTP` | `on` | `off` stops timing requests (`http_metrics`, `telemetry/http.js`). |
| `DMS_TELEMETRY_DB` | `on` | `off` stops timing database statements (`db_metrics`, `slow_queries`, the per-request `db_queries` / `db_ms`; `telemetry/db.js`). |
| `DMS_TELEMETRY_SLOW_MS` | `500` | A statement this slow or slower is kept as a `slow_queries` sample (fingerprint, ms, rows, route). |
| `DMS_TELEMETRY_SLOW_MAX` | `100` | Slow samples kept per process a minute; `db_metrics.slow` still counts the rest. |
| `DMS_TELEMETRY_ERRORS` | `on` | `off` stops grouping and sampling errors (`error_metrics`, `error_samples`; `telemetry/errors.js`). |
| `DMS_TELEMETRY_USAGE` | `on` | `off` stops counting product events (`user_events`; `telemetry/usage.js`, E5). |
| `DMS_TELEMETRY_USER_ID_DAYS` | `90` | Days any telemetry row holding a user id is kept (`user_events`, `error_samples`, any table keyed by `user_id`, its hourly rollup included). Anonymous totals are kept 1 year (D7, owner 2026-12-19). |
| `DMS_ALERT_EMAILS` | — | Comma list of addresses for E8 alerts (`telemetry/alerts.js`). Alerts are off without it or without SMTP (`SMTP_HOST`, `SMTP_FROM`). |
| `DMS_ALERTS` | `on` | `off` stops alerts (so does `DMS_TELEMETRY=off`). |
| `DMS_ALERT_NAME` | `DMS_SERVER_NAME`, else the host name | The server's name in alert subjects. |
| `DMS_SERVER_NAME` | `DMS_ALERT_NAME`, else the host name | The server's name across restarts and deploys: the Ops page's release markers compare a start with the last one of the same name (E9, `telemetry/releases.js`). `deploy/hub_deploy.sh` passes the hub's name (`DMS_HUB`), since every deploy's new container has a new host name. |
| `DMS_ALERT_ERROR_RATE` | `0.05` | 5xx share of requests over 5 minutes that fires `error_rate`. |
| `DMS_ALERT_MIN_REQUESTS` | `50` | Requests in the 5 minutes below which `error_rate` and `latency` don't fire. |
| `DMS_ALERT_P99_MS` | `5000` | p99 (ms) of `api` / `graph` / `sync` / `ssr` requests that fires `latency`. |
| `DMS_ALERT_LOOP_MS` | `500` | A process's event-loop p99 delay (ms) that fires `loop:`. |
| `DMS_ALERT_HEAP_PCT` | `85` | Heap used, % of the limit, that fires `heap:`. |
| `DMS_ALERT_POOL_WAITING_PCT` | `25` | % of samples with clients waiting on a Postgres pool that fires `pool:`. |
| `DMS_ALERT_RESTARTS` | `unclean` | `unclean`: alert a restart after a crash / kill / OOM; `all`: also after a clean SIGTERM; `off`. |
| `DMS_ALERT_COOLDOWN` | `30m` | A condition firing again within this of its last "firing" mail waits. |
| `DMS_ALERT_MAX_PER_HOUR` | `12` | Alert emails an hour from one server, at most. |
| `DMS_ALERT_FAILED_LOGINS` | `30` | Failed sign-ins in 5 minutes, all sites together, that fire `failed_logins` (E9; read from the auth database, `failed_logins`). |
| `DMS_ALERT_TASK_STUCK` | `6h` | A DAMA task running longer than this is mailed once as `task_stuck` and listed under Ops → Background jobs (E9, `telemetry/damaTasks.js`). |
| `DMS_ALERT_TASK_MAX_AGE` | `30d` | A DAMA task queued or started longer ago than this no longer counts as waiting or stuck: it was left behind and nothing will run it. Ops → Background jobs shows how many there are. |
| `DMS_ALERT_TASK_QUEUED` | `30m` | The oldest queued DAMA task waiting longer than this fires `task_queue:<pgEnv>`. |
| `DMS_ALERT_SCHEDULE_LATE` | `15m` | A DAMA schedule this far past its `next_fire_at` is mailed once as `schedule_missed`. |
| `DMS_ALERT_RUNBOOK_URL` | — | A page of your own on what to do; added under each alert mail's built-in "What to do" lines and on the Ops page. |
| `DMS_RELEASE` | version + commit | The release errors and server starts are recorded under. Default: `package.json`'s version plus `git rev-parse --short HEAD` when the server runs from a git checkout; a container has no `.git`, so `deploy/hub_deploy.sh` passes `<dms-template commit>+<dms commit>` (7 characters each, as the browser builds do). |
| `DMS_TELEMETRY_FALCOR` | `on` | `off` stops timing Falcor routes (`falcor_metrics`, `telemetry/falcor.js`). |
| `DMS_TELEMETRY_PROCESS` | `on` | `off` stops the 10-second process sampler (`process_metrics`, `pool_metrics`, `telemetry/process.js`). |

## Sync

| Variable | Default | What it does |
|---|---|---|
| `DMS_SYNC_MAX_DELTA` | `1000` | Most change_log rows one `/sync/delta` serialises; past it the client re-bootstraps. Raising it re-arms the heap problem in `.env.example`. |
| `DMS_SYNC_COMPACT_DAYS` | `30` | change_log rows older than this are compacted. |
| `DMS_SYNC_COMPACT_INTERVAL_HOURS` | `24` | How often compaction runs. |

## SSR and site config

`DMS_SSR=1` turns on server-side rendering. Each setting below falls back to its `VITE_*` twin, so one root
`.env` serves both Vite and the server.

| Variable | Fallback | What it does |
|---|---|---|
| `DMS_SSR` | — | `1` enables SSR. |
| `DMS_SSR_DATA_MAX_AGE_MS` | `300000` (5 min) | With SSR: the longest a route's shared page data (what signed-out visitors' renders read) is kept without a change notice. A write through this server moves its app's data at once (`render/ssr2/dataVersions.js`); this bounds writes it never hears about (another process on the same database, external DAMA datasets). `0`: no age limit. |
| `DMS_DIST_DIR` | `dist` | Production SSR only (`NODE_ENV=production`): the folder holding the build, `client/` and `server/entry-ssr.js`, absolute or relative to the project root. dms-template's `deploy/build_ssr.mjs` builds into the same setting, so a local production run can use `dist-ssr` and leave `dist/` (what the Netlify scripts upload) alone. Dev mode serves from `src/` and ignores it. |
| `DMS_CSS_MANIFEST` | the served build's `client/.dms/css-candidates.json` (`NODE_ENV=production`, under `DMS_DIST_DIR`) | The candidate manifest the per-site stylesheets are compiled from (`src/css/siteCss.js`; written by the `dms()` Vite preset, `@availabs/dms/vite-css.js`, under `DMS_APP_ROOT` when the launcher sets it). Set it on a server that serves no build of its own but answers `/_dms/css/site/<app>/<type>.css` for Netlify-served sites. Without a manifest the feature is off and pages keep the in-browser compiler. Hosted site builds use their own `client/.dms/` manifest. Task: `planning/tasks/current/server-compiled-site-css.md`. |
| `DMS_CSS_DIR` | `var/css` (in the dms-server package) | Where per-site stylesheets (`<app>/<type>/<hash>.css`) and each app's scanned content classes (`<app>/content.json`, with the change-log revision they cover) are kept, so a restart serves them without rescanning. |
| `DMS_CSS_SITE_WAIT_MS` | `20000` | How long `/_dms/css/site/<app>/<type>.css` waits, on a request that finds the app's first content scan still running, for the scan and the rebuild after it (`src/css/siteCss.js settledSheetFor`). The page that links that route is served by someone else (Netlify), so the server can't add the in-browser compiler to its head the way it does for a page it serves; without the wait such a page misses its content classes until the scan ends. `0` answers at once with the partial sheet. |
| `DMS_PLUGINS_DIR` | `var/plugins` (in the dms-server package) | Where the plugin installer stores releases, one folder per name and version (`src/plugins/installer.js`; planning/tasks/current/dms-plugin-system.md). |
| `DMS_PLUGIN_ALLOW_UNSIGNED` | unset | `1` lets the plugin installer store a release with no signature check. **Development only**: logged on every use. Without it, and without a configured verifier, every install is refused. |
| `DMS_LOCAL_PLUGINS` | unset | Comma-separated plugin package folders (resolved against the working directory) whose server part registers at start straight from the folder, with no install or consent step: an app's own plugins (`src/plugins/store.js registerLocalPlugins`). The manifest is validated; an isolated one (`"isolation": "process"`) still runs sandboxed. Replaces `DMS_EXTRA_DATATYPES` for apps. |
| `DMS_PLUGIN_SANDBOX` | `bwrap` when bubblewrap works | How an isolated (T2) plugin's process is confined (`src/plugins/isolation/launcher.js`): `bwrap` (own PID/IPC namespace, a filesystem without the server's files, no network unless it needs SQL or declared hosts) or `none` (a plain child process: **not a boundary**, development only, must be set explicitly). Without bwrap and without `none`, isolated plugins do not start. Task: `planning/tasks/current/plugin-isolation-level-2.md` |
| `DMS_PLUGIN_LIMITS` | on | Isolated plugins run in a `systemd-run --user --scope` with `MemoryMax` / `CPUQuota` / `TasksMax`; without a user manager they do not start. `off` runs them without those limits (only V8's heap cap) |
| `DMS_PLUGIN_MAX_HOST_CALLS` | `8` | Calls one isolated plugin may have running in the server at once; more are answered 429 |
| `DMS_PLUGIN_PGENVS` | unset | Comma-separated Postgres pgEnvs where isolated plugins with the `sql` capability get their own login (`dms_plugin_<name>`, new password at every start). Unset: no plugin gets SQL. Check a database first: `node src/scripts/plugin-isolation-check.js <pgEnv>` |
| `DMS_PLUGIN_IDLE_MS` | `300000` | An isolated plugin's process stops after this long with nothing in progress; the next request starts it again |
| `DMS_PLUGIN_START_TIMEOUT_MS` | `10000` | How long a request waits for an isolated plugin's process to start |
| `DMS_PLUGIN_QUERY_MAX_MS` | `120000` | The watchdog cancels a plugin login's query running longer than this, and ends a session idle in a transaction (its own `statement_timeout` is a default it can change) |
| `DMS_PLUGIN_MAX_BODY_MB` | `50` | Largest request body forwarded to an isolated plugin outside its declared long routes |
| `DMS_PLUGIN_MAX_MEMORY_MB`, `DMS_PLUGIN_MAX_CPU_PERCENT`, `DMS_PLUGIN_MAX_CONNECTIONS` | none | Operator caps on what an isolated plugin's manifest may ask for (`resources`; defaults 256 MB, 50 %, 3 connections) |
| `DMS_PLUGIN_ISOLATED` | allow | `refuse`: installed isolated plugins are not loaded (the operator's switch against hub plugins with server code) |
| `DMS_PLUGIN_REQUIRE_ISOLATION` | unset | `1`: an installed plugin whose server part would run inside the server process is not loaded; only isolated ones are |
| `DMS_APP_CONTENT_PORT` | unset (the `dms-server` launcher sets the server's port + 1 when it chose the database) | Port of the static apps' content origin (`src/app_content`): serves only `/_app/<app>/<instance>/<path>` and the bridge, with a strict CSP. Unset with no `DMS_APP_CONTENT_ORIGIN`: no content origin, and app pages say so. |
| `DMS_APP_CONTENT_ORIGIN` | `<request protocol>://<request host>:<DMS_APP_CONTENT_PORT>`; on a multi-tenant server (`DMS_MULTI_TENANT=1`) whose page is on `localhost` / `*.localhost`, `http://{app}--{instance}.localhost:<DMS_APP_CONTENT_PORT>` | The content origin's public address (`https://apps.example.org`) when a proxy fronts it; what `GET /_app_content/origin` tells the client. **A template** with `{app}` (and optionally `{instance}`) in the host name, e.g. `https://{app}--{instance}.usercontent.example.org`, gives each static app its own origin: the content listener serves a host only its own app's files (404 for another's). Names go into a host label as `_` → `-u`, `-` → `-h`; a name with capitals or a label over 63 characters gets no origin. Use a wildcard DNS record and certificate for the template's domain, ideally a separate registrable domain (publish-to-the-hub.md D5; `packages/dms/docs/static-apps.md`). |
| `DMS_APP` / `DMS_TYPE` | `VITE_DMS_APP` / `VITE_DMS_TYPE` | Site to render. |
| `DMS_BASE_URL` | `VITE_DMS_BASE_URL`, then `/list` | Admin base path. |
| `DMS_AUTH_PATH` | `VITE_DMS_AUTH_PATH`, then `/auth` | Auth base path. |
| `DMS_PG_ENVS` | `VITE_DMS_PG_ENVS` | Comma-separated pgEnvs the site reads. |
| `DMS_MULTI_TENANT` | `VITE_DMS_MULTI_TENANT` | `1` serves tenants on subdomains. |
| `DMS_ROOT_DOMAIN` | `VITE_DMS_ROOT_DOMAIN` | The tenant hub's root domain (e.g. `availabs.com`). Hosts under it read as `<pattern subdomain>.<tenant>.<root>`: SSR resolves the tenant from the second label, and per-subdomain grants use the pattern subdomain (`utils/subdomain.js`). Unset: the old single-label reading. Only with `DMS_MULTI_TENANT`. |
| `DMS_DOMAIN_TOKEN_SECRET` | `JWT_SECRET` | Tenant hub: the secret each tenant's domain-verification token is derived from (HMAC of the hub app and tenant row id; `routes/domains/verify.js`). Changing it changes every token, so unverified aliases need their TXT record redone (verified ones stay verified). |
| `DMS_DOMAIN_TARGET_IPS` | — | Tenant hub: comma list of the IPs a domain alias must point at (its A record, and `*.<alias>`). Unset: the root domain's own A records. |
| `DMS_DOMAIN_DNS_SERVERS` | — | Tenant hub: comma list of DNS servers (`ip` or `ip:port`) the alias checks query instead of the system resolvers. For a test DNS server on a rig; leave unset in production. |
| `DMS_TENANT_BACKUP_DIR` | `<dms-server>/var/tenant-backups` | Tenant hub: where `POST /tenants/:tenant/delete` writes the deleted tenant's backup (one folder per delete: gzipped COPY files + `manifest.json`). On a server in a container, point it at a mounted volume. |
| `DMS_SIGNUP_LIMIT_PER_IP` | `10` (no `VITE_` twin) | Tenant hub: sign-ups (`POST /tenants/signup`, `routes/tenants/signup.js`) one client address may attempt in the window; the next answers 429. Counted in the auth database's `signup_attempts`, so a restart does not reset it. Hub staff are not counted. |
| `DMS_SIGNUP_LIMIT_PER_EMAIL` | `5` (no `VITE_` twin) | Tenant hub: sign-up attempts for one email in the window, refused ones included. |
| `DMS_SIGNUP_WINDOW_MINUTES` | `60` (no `VITE_` twin) | Tenant hub: the window the two sign-up limits count over. |
| `DMS_SIGNUP_URL` | on a multi-tenant server: `<protocol>://<DMS_ROOT_DOMAIN>[:<request port>]<DMS_AUTH_PATH or /auth>/signup`; elsewhere none (no `VITE_` twin) | The hub's sign-up page, as `GET /_dms/site` (`routes/hostSite.js`) gives it to `dms signup` and the MCP's `hub_signup_link`. Set it when the hub's sign-up page lives at another address (another auth path, or the hub's pages served from elsewhere). On a single-site server, setting it makes the server name that page too. |
| `DMS_DELETE_BACKUP_DIR` | `<dms-server>/var/delete-backups` | Where `POST /dms/:app/patterns/:id/delete` and `POST /dms/:app/themes/:id/delete` write their backup before deleting (one gzipped JSON per delete: the plan, every main-table row removed and a deleted dmsEnv's split tables). A delete that can't write it deletes nothing. On a server in a container, point it at a mounted volume. |

## Datasets (DAMA), uploads and tasks

| Variable | Default | What it does |
|---|---|---|
| `DMS_LOOKUP_HOSTS` | — (lookups off) | Host names the `lookup` column type may search, comma-separated (e.g. `api.deezer.com`). `GET /_dms/lookup?url=` passes a signed-in user's https GET to one of them and answers its JSON (no redirects, 1 MB cap, cached 1 hour, 30 calls per user per 10 s). Empty: the route answers 503. `src/routes/lookup`. |
| `DMS_STORAGE_TYPE` | `local` | File storage: `local` or `s3`. |
| `DAMA_SERVER_FILESTORAGE_PATH` | `var/dama-files` | Root of local file storage. |
| `AWS_ENDPOINT_URL`, `AWS_DEFAULT_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_STORAGE_BUCKET`, `AWS_BUCKET_URL` | — | S3 storage (with `DMS_STORAGE_TYPE=s3`). |
| `DAMA_ETL_DIR` | `var/tmp-etl` | Upload staging directory. |
| `DAMA_CSV_ANALYZER` | — | `ogrinfo` analyses CSV / TSV with ogrinfo instead of the built-in analyser. |
| `DMS_PUBLIC_URL` | `https://dmsserver.availabs.org` | Public base URL for tile links written by GIS publish. `DAMA_SERVER_URL` is the old name, still read with a warning. |
| `DMS_UDA_KEY_CACHE_TTL_MS` | `60000` | How long UDA caches a view's key columns. |
| `DMS_UDA_CACHE` | `off` | The dataset result cache (`routes/uda/resultCache.js`): `on` answers a repeated dataset query from memory while its tables are unchanged, for sources that are not editable; `shadow` keeps answers and compares them with the database but never serves them. Both share identical queries that arrive together. Counters at `GET /admin/uda-cache` (signed in). |
| `DMS_UDA_CACHE_MB` | `256` | The cache's memory budget per server process, MB. |
| `DMS_UDA_CACHE_WINDOW_MS` | `5000` | How long a table's version is trusted before Postgres is asked again: a write from outside the server can go unseen this long plus about a second. |
| `DMS_UDA_CACHE_MAX_AGE_MS` | `600000` | The longest a cached answer is kept. |
| `DAMA_TASK_POLL_INTERVAL` | `5000` | DAMA task-queue poll, ms. |
| `DMS_TASK_POLL_INTERVAL` | `DAMA_TASK_POLL_INTERVAL`, then `5000` | DMS task-queue poll, ms. |
| `DAMA_SCHEDULE_SWEEP_INTERVAL` | `30000` | Schedule sweep, ms. |
| `DMS_ANALYTICS_IGNORE_IP` | — | Web analytics (`routes/analytics`, and dms-template's older `data-types/analytics`): IPs or IPv4 CIDRs whose events are dropped, comma-separated, e.g. the lab's own network. The data type also reads `IGNORE_IP` (avail-falcor's name) when this is unset. |
| `DMS_ANALYTICS_RATE_PER_MIN` | `120` | Web analytics: events accepted per IP per minute; the rest are dropped. Read once, when the collector loads. |
| `DMS_ANALYTICS_ALLOW_DEV_HOSTS` | — | `1` stores pageviews from `localhost`, `*.localhost` and IP hosts unflagged, for trying Settings → Analytics on a laptop. Otherwise they are stored flagged `dev_host` and left out of the counts, on any server (`NODE_ENV` plays no part since 2026-12-08). |
| `DMS_ANALYTICS_TZ` | `America/New_York` | Web analytics: the time zone the Settings → Analytics page counts days in (Postgres; SQLite counts in UTC). |
| `DMS_ANALYTICS_COPY_INTERVAL_MIN` | `60` | Web analytics: minutes between runs of the job that appends new rows to the DataManager copies apps asked for (Settings → Analytics → DataManager, on a pgEnv in another database). |

**Set by the server, never by hand:** `DAMA_TASK_ID`, `DAMA_PG_ENV`, `DAMA_WORKER_PATH` (DAMA worker
processes) and `DMS_TASK_ID`, `DMS_WORKER_PATH` (DMS worker processes). The task runner passes them to the
child it forks.

## Performance runs

The Pattern Editor's Performance tab runs the perf engine on the server (`src/perf/`, `/_dms/perf` routes;
`planning/tasks/current/pattern-perf-report-tab.md`).

| Variable | Default | What it does |
|---|---|---|
| `DMS_PERF_DIR` | `var/perf` | Where runs are saved: `<app>/<pattern id>/<run id>/` (`run.json`, `visits.jsonl`, `report.html`). Keep it on the lasting `var` volume. |
| `DMS_PERF_KEEP` | `30` | Runs kept per pattern; older ones are removed after each run. |
| `DMS_PERF_ALLOW_PRIVATE` | unset | `1` lets a run load pages from localhost / private addresses and over plain http. Local only, never on a public server. |
| `DMS_PERF_CHROME` | — | Chrome or Chromium path. Tried first, then `PUPPETEER_EXECUTABLE_PATH`, `/usr/bin/chromium`, the system's Chrome, Playwright's download. The `dms perf` CLI reads it too. |
| `DMS_PERF_CHROME_ARGS` | — | Extra Chrome switches, space-separated. Headless Chrome draws WebGL in software, which makes pages with map sections look many seconds slower than they are for a visitor. On a machine with a GPU, `--use-angle=gl-egl --ignore-gpu-blocklist --enable-gpu` uses it. The `dms perf` CLI reads it too. |

## PDF export

| Variable | Default | What it does |
|---|---|---|
| `DMS_PDF_ALLOW_PRIVATE` | unset | `1` lets the server print pages on localhost / private addresses. Local only, never on a public server. |
| `DMS_PDF_CHROME` | — | Chromium path. Tried first, then `PUPPETEER_EXECUTABLE_PATH`, then the usual install paths. |
| `PUPPETEER_EXECUTABLE_PATH` | — | Chromium path set by the deploy image. |
| `DMS_PDF_CONCURRENCY` | `1` | PDF jobs run at once. |
| `DMS_PDF_TABS` | `3` | Browser tabs per job. |
| `DMS_PDF_PAGE_TIMEOUT_MS` | `120000` | Per-page render timeout. |

## Screenshots for agents (page_screenshot)

`src/screenshot` renders the site's own pages and its static apps' files in headless Chromium for the dms MCP tool
`page_screenshot` (`planning/tasks/completed/agent-design-systems-full-method.md`, P8). It needs `playwright-core`
installed beside the server (an optional peer dependency) and a Chromium; without them the route answers 501 with
what to install. It opens only the server itself, `DMS_PUBLIC_URL`, the list below and, on a hub, `<tenant>.<root>`
for the tenant asked about, plus their content origin; the page's other requests are refused, except public https
sub-resources (fonts, CDN images), which the server fetches through the file intake guard.

| Variable | Default | What it does |
|---|---|---|
| `DMS_SCREENSHOT_CHROME` | — | Chromium path. Tried first, then `PUPPETEER_EXECUTABLE_PATH`, `/usr/bin/chromium`, `/usr/bin/chromium-browser`, the system's Chrome, Playwright's download. |
| `DMS_SCREENSHOT_SITE_ORIGINS` | — | More origins that show this server's site, comma-separated, e.g. a Vite dev server (`http://localhost:5173`). Only origins you run: the browser opens them. |
| `DMS_SCREENSHOT_CONCURRENCY` | `2` | Renders at once; up to four times as many wait, then the route answers 503. |
| `DMS_SCREENSHOT_PER_USER` | `30` | Screenshot requests per user per 10 minutes. |
| `DMS_SCREENSHOT_TIMEOUT_MS` | `45000` | One request, every width included. |
| `DMS_SCREENSHOT_MAX_HEIGHT` | `4000` | A full-page screenshot is cut at this height (px). |
| `DMS_SCREENSHOT_MAX_BYTES` | `3145728` | A larger image is scaled down (then JPEG) to fit. |

## Clients: the dms CLI and the dms MCP server

Read by `@availabs/dms-cli` and `@availabs/dms-mcp`, not by the server. Listed here so every new variable
has one place.

| Variable | Default | What it does |
|---|---|---|
| `DMS_MCP_SESSION` | `.dms/agent-session.json` in the app folder | The file the browser-approval sign-in keeps its token in (`dms login`, the MCP server's `dms_login`; `dms-cli/src/session.js`), mode 0600. The CLI uses its token when `DMS_AUTH_TOKEN` is not set and the file was made for the same host and app. |
| `DMS_HOST`, `DMS_APP`, `DMS_TYPE`, `DMS_AUTH_TOKEN` | `.dmsrc`; for the MCP server then the app's `.env` (`VITE_DMS_APP`, `VITE_DMS_TYPE`) and `http://127.0.0.1:<PORT or 3001>` | The site the client works on, and the token it sends. |
| `PORT` | `3001` | The MCP server's default host port when `DMS_HOST` is not set (also read from the app's `.env`). |
