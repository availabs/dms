# Plugin isolation, Level 2: third-party server plugins in their own process, OS user and Postgres role

**Initiatives:** [plat_tenant_hub](../../../../../planning/initiatives/plat_tenant_hub.md) · **Status:** done (2026-12-14; open items moved to [plugin-isolation-follow-ups.md](../current/plugin-isolation-follow-ups.md)) · **Created by:** amuro@albany.edu · **Edited by:** —

Follows [plugin-host-api.md](../completed/plugin-host-api.md) (Level 1: `host` is the only door) and
[plugin-host-2b.md](../completed/plugin-host-2b.md) (catalog writes only through `host.metadata`). Parent design:
[dms-plugin-system.md](./dms-plugin-system.md). Prior art and the Postgres checks behind this plan:
[`research/plugin-isolation-prior-art.md`](../../research/plugin-isolation-prior-art.md).

## Objective

Let a server plugin we did not write run on a DMS server without being able to reach other plugins' data, the
server's secrets or the catalog except through `host`. First-party AVAIL data types are not in scope: they stay
in the server process (T0) unless one has its own reason to move.

## Decisions (owner, 2026-12-13)

1. **Isolate by trust, not by data type.** A process costs 45 MB bare, 68 MB with Express listening (measured on
   Node 24). Only third-party plugins get their own process, started on demand and stopped when idle.
2. **Tiers** (one manifest format across all, so a plugin's declared capabilities are what an admin approves,
   not its runtime):

   | Tier | Who | Runs | Data |
   |---|---|---|---|
   | T0 native | us, first-party | in the server process (Level 1, today) | `host.db` raw SQL with the server's login |
   | T1 light (later) | simple route/hook plugins | capability API only, no Node libraries or tools; may later share one isolate runner | structured source API, no SQL |
   | T2 heavy (this task) | plugins needing SQL, Node libraries, gdal/psql | own process, own OS user, own Postgres login | structured API; raw SQL only as a declared capability |
   | T3 container (optional) | operators who want it | container or VM | as T2 |

3. **OS confinement is part of Level 2, not Level 3.** A child running as the server's OS user can read its
   config files and `/proc/<pid>/environ` and log in as the server.
4. **The server owns every relation.** Proven on Postgres 16: a trigger the plugin role adds to its own table runs
   as the server's (superuser) login when the server writes that table. Views, defaults, index expressions and
   policies behave the same.
5. **Structured data API first; raw SQL is an opt-in capability**, shown at install, T2 only.
6. **Manifest and consent flow before any third-party plugin exists.**
7. **The server owns timing for third-party plugins**: declared schedules and webhooks wake the plugin; no
   plugin-side timers in an idle-stopped process.
8. **Express stays in the plugin process** (streaming for uploads and downloads); bare `http` is a later option
   if memory matters.

## Design

### A. Manifest and capabilities

The server never `require`s a third-party plugin. It reads the manifest as data:
- types, routes, `openRoutes`, `longRoutes`, declared schedules and webhooks;
- capabilities, for example `sources:read:<source>`, `sources:write:own`, `db:sql`, `network:<hosts>`,
  `routes:open`, `tasks`, `storage`, `shell:<tool>`, `clickhouse`;
- resource requests within operator caps (memory, CPU, connections).

A host member with no declared capability is absent from that plugin's `host`, not merely refused.

### B. Install, consent, update

- Admin-only install; the consent view lists every capability, every open route and raw SQL prominently.
- An update that adds a capability or an open route needs new consent; the old version stays active until then.
- Signed, prebuilt, checksummed bundles pinned by hash; no `npm install` lifecycle scripts run for a hub plugin.
- An operator switch per server: refuse T2 plugins from the hub, or allow them.
- Review can earn a "verified" badge; it is not the security control.

### C. Process and OS confinement

- Started on the first request or event, with a readiness handshake and a bounded wait (about 10 s); stopped
  after some minutes idle; crash backoff (1 s doubling to 30 s, give up after more than five crashes in 60 s,
  as EmDash does), with the give-up shown in the admin.
- On Linux, launched as a systemd transient unit: `DynamicUser`, `ProtectSystem=strict`, `ProtectHome`,
  `PrivateTmp`, `NoNewPrivileges`, `MemoryMax`, `CPUQuota`, a private working and scratch directory.
- Environment allowlist (`PATH`, `HOME`, `TMPDIR`, `LANG`, …) plus the plugin's own credentials only.
- Network: the plugin's own Postgres login and the server's socket; other localhost services and outbound hosts
  only as declared.
- Node `--permission` as an extra layer where it fits (never the boundary).
- `register(host)` runs in the child; it reports worker and schedulable names back.

### D. The split host

- `host.db` connects directly, having **logged in** as the plugin's role (never `SET ROLE`, which the plugin can
  undo); only present with `db:sql`.
- A structured source API (read, query with pagination and server-side limits, insert/update/delete in the
  plugin's own sources, declared reads of others) carried over the channel and executed by the server.
- `host.metadata`, `host.auth`, `host.tasks`, `host.storage`, `host.log` are messages to the server, which checks
  them against the manifest and runs them with its own rights.

### E. Postgres

- One plain login per plugin (`dms_plugin_<name>`): no `CREATEROLE`, `CREATEDB`, predefined roles, `CREATE` on
  the database, or ownership of any relation.
- Source tables are created and altered only through `host.metadata`, owned by a no-login owner role; the plugin
  gets `SELECT/INSERT/UPDATE/DELETE` on its own sources' tables, `SELECT` on declared reads, no `TRIGGER` or
  `REFERENCES`. Full rights only in its scratch schema, which is on no other role's `search_path`.
- `USAGE` on `plpgsql` and `sql` revoked from `public` (checked: the plugin then cannot create a function).
- The server reads third-party sources through a low-privilege reader login, never its main login; the same for
  maintenance (`VACUUM`, `REINDEX`, `REFRESH`).
- Grants computed in one function from the catalog; a periodic audit compares `pg_class` ACLs and ownership
  with what the catalog implies.
- Limits from outside the session: `CONNECTION LIMIT` per role, a watchdog that cancels long queries (a role's
  `statement_timeout` is only a default the plugin can override; checked), `temp_file_limit`, a tablespace with
  a quota for heavy sources.
- Known residue, accepted and monitored: `NOTIFY` and advisory locks need no grant (checked), so the server must
  not trust either from a shared channel; large objects and temp tables can be created by any role (checked);
  catalog names and function source are readable by any role (checked).
- Startup checklist: `CREATE` on `public` revoked (fresh PG15+ default; upgraded clusters are not),
  `lo_compat_privileges` off, server's own login not a superuser, server-owned `SECURITY DEFINER` functions with
  pinned `search_path` and `EXECUTE` revoked from `public`.
- ClickHouse: a user per plugin with grants, or no ClickHouse for third parties.
- SQLite: process and OS boundary only; T2 with `db:sql` is a Postgres feature.

### F. Routes through the server

- The plugin's Express app listens on a per-plugin Unix socket readable only by the server and that plugin's user.
- The server authenticates, then forwards to `/dama-admin/:pgEnv/<type>/*` with cookies, `Authorization` and
  CSRF headers stripped and any inbound identity header removed; the user and a per-plugin secret travel in
  server-set headers.
- Responses: `X-Content-Type-Options: nosniff` and a sandboxing CSP; HTML, JS and SVG refused unless the manifest
  declares and the admin approves them.
- Body-size and time caps except on declared `longRoutes`; `openRoutes` listed in consent.

### G. Workers, schedules, rules

- Task workers fork under the plugin's OS user and Postgres login with only its credentials in the environment.
- The schedules sweep stays in the server and calls `buildDescriptor` / `preflight` in the plugin process.
- `start`/`stop` timers are not available to T2 plugins (decision 7); a declared schedule replaces them.
- Source table `rules` from third-party plugins are refused (plugin DDL that later runs as other users).

## Phases

Built 2026-12-14 (overnight, autonomously). Code in `packages/dms-server/src/plugins/isolation/`; guide
`documentation/isolated-plugins.md`.

- [x] **P0. Postgres checks and the checklist.** `tests/test-plugin-isolation-pg.js` keeps the three facts true
  (trigger runs as the writer, `RESET ROLE`, timeout override) and tests the defences. `pg.js checklist` / `harden`;
  `src/scripts/plugin-isolation-check.js <pgEnv> [--apply] [--plugin <name>]` (dry run by default).
- [x] **P1. Manifest schema and consent.** `isolation/manifest.js`: `isolation`, `permissions.capabilities`,
  `sourcesRead`, `openRoutes`, `activeContent`, `server`, `resources`; checked in `validateManifest`; packed by
  `dms plugin pack`. Consent reuses the existing activation check (`store.js activationWriteCheck`): capabilities are
  permissions, so an update adding one is refused (409) until accepted. The admin's list and the 409 prompt now show
  each permission in words (`describePermission`), and "runs isolated". Operator switches: `DMS_PLUGIN_ISOLATED=refuse`,
  `DMS_PLUGIN_REQUIRE_ISOLATION=1`.
- [x] **P2. Process supervisor with OS confinement.** `launcher.js`: bubblewrap (new PID/IPC/UTS namespaces, a
  filesystem of /usr, libraries, a few /etc files, Node, the two node_modules it needs, the release read-only, its
  data and socket folders; no network unless `sql` or `egress`), wrapped in `systemd-run --user --scope` with
  `MemoryMax`, `CPUQuota`, `TasksMax` when available; `none` only when set explicitly. `supervisor.js`: on-demand
  start with a readiness handshake, idle stop, crash backoff 1 s → 30 s, give-up after more than five in a minute,
  `reset` / `stop` from the admin (`POST /_dms/plugins/:name/isolation/:action`), state in the manage view.
  Cold start measured: 130–165 ms on this machine.
- [x] **P3. Split host and route proxy.** `rpc.js` (request/response over the IPC channel), `child.js` (builds the
  host from the accepted capabilities, runs `register`, serves on a 0600 Unix socket that needs the per-process
  secret), `hostServer.js` (the server side of every call), `proxy.js` (strips cookies, Authorization, CSRF and
  `x-dms-plugin-*`; request id instead of a user the plugin could forge; Set-Cookie dropped; nosniff + sandbox CSP;
  HTML/SVG/JS/XML refused without `activeContent`; body cap and 30 s outside long routes), `register.js` (the data-type
  definition built from the manifest; the code is never `require`d by the server).
- [x] **P4. Postgres role per plugin.** `pg.js`: plain login with a new password per start and a connection limit,
  `dms_plugin_owner` owns all source tables, `plugin_<name>` data schema, `plugin_<name>_scratch`, `createTable`,
  `adoptTable` (under ACCESS EXCLUSIVE: drops triggers, rules, policies, defaults/identity, CHECK/FK/exclusion
  constraints, expression and partial indexes; refuses views, generated columns, inheritance and the plugin's own
  types), `syncGrants` from the catalog (re-run after view changes), `audit`, `watchdogPass` (every 10 s,
  `DMS_PLUGIN_QUERY_MAX_MS`), sessions ended on stop. Roles only on `DMS_PLUGIN_PGENVS`.
- [x] **P5. Structured source API** (`sourcesApi.js`): `list`, `query`, `insert`, `update`, `delete` with column checks,
  bind parameters, required filters on writes, 1000 rows, 15 s statement timeout; own sources write, declared reads.
- [x] **P6. Workers and schedules** run in the plugin's process (see deviation 1); `buildDescriptor` / `preflight`
  over the channel; only declared workers can be queued or reported.
- [x] **P7. Pilot.** The probe plugin (`tests/fixtures/plugins/iso_probe`) as `iso_probe` (SQLite, no SQL) and
  `iso_sql` (Postgres, with SQL): `tests/test-plugin-isolation.js` (18) and `tests/test-plugin-isolation-sql.js` (21).

### Deviations from the plan

1. **Workers run in the plugin's long-lived process, not a fork per task.** Same sandbox and login, so the same
   boundary; simpler, and the process counts as busy while a task runs. Correction to the earlier analysis:
   data-type workers did NOT already fork. `startTaskWorker` (dama/tasks/index.js) calls the handler inside the
   server; only the built-in gis/csv workers fork through `worker-runner.js`.
2. **No separate OS user per plugin.** That needs root (systemd `DynamicUser` or pre-made users). bubblewrap gives a
   separate PID and mount namespace under the same uid instead: the server's process, `/proc/<pid>/environ` and its
   files are out of reach (tested). What the same uid still allows: when the network is shared (`sql` or `egress`),
   abstract Unix sockets and localhost services are reachable.
3. **The reader login was not built.** Its purpose was reading plugin-controlled tables safely; with every source
   table server-owned and stripped by adoption, and the plugin unable to add triggers or own relations, there is
   nothing plugin-written left to run when the server reads them.
4. **`start()` still runs** in the plugin process at each start (not refused); its timers die with idle stop. The
   guide says to declare a schedule instead.

## Security review (2026-12-14) and fixes

An independent agent attacked the built code (proof scripts in the session scratchpad, not kept). It reproduced 7
findings, two of them critical: each let a plugin run SQL as the server's own login. All fixed the same night, each
with a regression test that replays the attack:

| # | Finding | Fix | Test |
|---|---|---|---|
| 1 critical | `adoptTable` inspected by OID, then altered by name: a plugin holding the lock could swap a table with code-running DEFAULTs and CHECKs in under the name | lock by name first, then inspect (the name can no longer change); `lock_timeout` 5 s | `-pg`: the swap; the reviewer's own script now shows every default and CHECK stripped |
| 2 critical | a plugin named `owner` logged in as `dms_plugin_owner`, which owns every plugin's tables; `x_scratch` got plugin x's scratch schema | names `owner` and `*_scratch` reserved (pg.js and the manifest); an existing role without the server's mark is never turned into a plugin login | `-pg` |
| 3 high | Node's IPC reader buffers until a newline: a plugin could crash the server or pin ~0.5 GB | own framing on a socketpair (4-byte length, 8 MB cap; over it, the plugin is killed) | SQLite: a bad frame stops the plugin, not the server |
| 4 high | a manifest could declare a first-party worker path (`victim/load`) and receive its tasks | data type = plugin name, workers under `<name>/`, anything already registered refused | SQLite |
| 5 high | lineage calls skipped the pgEnv check; `../` in a pgEnv made the server open a config the plugin wrote | lineage calls checked; `resolveConfigPath` refuses names that are not `[A-Za-z0-9_.-]` or contain `..` | SQLite |
| 6 high | consent covered `permissions` only: dropping isolation, adding workers or long routes needed no re-acceptance | `releasePermissions(index)` adds `isolation:process` / `server:in-process`, workers, long routes, resources. Sites already on an in-process version are treated as having accepted `server:in-process` | SQLite |
| 7 medium | the plugin could replace its socket with a symlink and point the proxy at any Unix socket on the host | the server creates the listening socket in a folder the sandbox does not see and hands it over as fd 4 | SQLite: the folder is invisible inside |
| 8 medium | `Clear-Site-Data`, `Refresh`, `Link`, cross-site `Location` passed through | response header allow-list; `private` caching; missing content type → octet-stream | SQLite |
| 9 medium | unlimited concurrent host calls, unbounded OFFSET, log forging | 8 calls in flight (`DMS_PLUGIN_MAX_HOST_CALLS`), OFFSET ≤ 100000, one-line, rate-limited logs | SQLite (rpc unit) |
| 10 medium | without systemd-run, no memory/CPU caps, only logged | refused to start unless `DMS_PLUGIN_LIMITS=off` | — |
| 11 medium | `egress`/`sql` consent text named one host; the plugin gets the whole network | the text now says so | — |
| low | rpc handler lookup reached `Object.prototype`; `createDamaSource` took `user_id` / `authPermissions`; `createDamaView` took lineage pointing anywhere; `adopt` without `name` failed; lineage Maps crossed as `{}` | null-prototype handlers; fields dropped; rename skipped; Maps converted | partly |

Still open from the review:
- **12 (medium) `sourcesRead` matches by name**: anyone who can create a source with that name feeds data to the
  plugin. Pin reads to source ids at consent time.
- **6, the rest:** the server runs the plugin's `current` version whatever the sites accepted; consent for the
  server part is in effect the installer's (`install-plugins` on the hub). A hub-level "accepted" record per version
  would make it explicit.
- Storage has a per-file cap but no total quota per plugin.
- The sandbox binds the app's whole `node_modules` root and Node's install folder read-only; narrowing to the packages
  express and pg need is possible.
- `syncGrants` never revokes schema USAGE it granted earlier.
- bwrap inside Docker (the mercury deployment): not tried.

## Checks run (2026-12-14, this machine: Node 24, bubblewrap, systemd user scope; Docker postgres:17-alpine)

| Check | Result |
|---|---|
| `test-plugin-isolation-pg.js` (Postgres) | 14/14 |
| `test-plugin-isolation.js` (SQLite, bubblewrap + cgroup limits) | 18/18 |
| `test-plugin-isolation-sql.js` (Postgres pilot) | 21/21 |
| test-plugins, test-plugin-routes, test-plugin-rows, test-plugin-installer, test-datatypes, test-worker-env | 52, 18, 30, 10, 9, 5: all pass |
| After the review fixes: `test-plugin-isolation.js` / `-pg` / `-sql` | 25/25, 16/16, 21/21; the other suites unchanged (one expectation in test-plugin-routes updated for `server:in-process`) |

Not checked: the admin Plugins page in a browser (pill, labels, 409 prompt); a real hub install of an isolated
release end to end (`dms plugin pack` → installer → activation); `DMS_PLUGIN_SANDBOX=none` mode; macOS.

## Open items

Moved to [plugin-isolation-follow-ups.md](../current/plugin-isolation-follow-ups.md) when this task was closed (owner, 2026-12-14).


- A separate OS user per plugin on servers run as root (systemd service with `DynamicUser`, or `--uid` on bwrap via
  a setuid helper).
- Egress filtering when the network is shared (a proxy, or pasta/slirp with an allow-list).
- ClickHouse users per plugin (isolated plugins get none today).
- `host.sources` for T0 plugins too, so a plugin can move tiers without a rewrite.
- Upgraded (pre-PG15) clusters: the checklist flags `CREATE` on public; not tested on one.
- T1 (shared isolate runner): decide when there are enough simple third-party plugins.

## Open questions

- Pilot plugin: the aerth combat module or a purpose-built test plugin. (Built: a test plugin. The aerth combat
  module would be the first real one.)
- Development on macOS/Windows: no bubblewrap; `DMS_PLUGIN_SANDBOX=none`, documented as not a boundary.
- Where plugin bundles and per-plugin working directories live under `DMS_VAR_DIR`. (Built: `var/plugin-data/<name>`,
  `var/plugin-sockets/<name>`.)

## Testing checklist

- [x] P0 Postgres test passes on the Docker test database.
- [x] A T2 plugin cannot read the server's config or environment, or connect as any other role.
- [x] It cannot read or write another plugin's source or the catalog tables, and cannot create a trigger or function.
- [x] Forwarded requests carry no user cookies or tokens; a spoofed identity header is dropped.
- [x] Idle stop and cold start work; cold start time recorded (130–165 ms).
- [x] Crash backoff gives up (tested); the admin shows it (code only, not checked in a browser).
- [x] An update adding a capability waits for consent: the existing activation check, since capabilities are
  permissions (tested by test-plugin-rows for permissions in general, not with a capability specifically).
- [x] T0 data types unaffected: data-type and plugin test runs unchanged.
