# Isolated server plugins (T2)

A server plugin we did not write runs in its own process, in an OS sandbox, with its own Postgres login. It
reaches the server only through the calls its manifest declares, and an admin accepts those before it runs.

- Design and status: `planning/tasks/completed/plugin-isolation-level-2.md`; open items in `planning/tasks/current/plugin-isolation-follow-ups.md`
- Why it is built this way (prior art, Postgres pitfalls, checks): `research/plugin-isolation-prior-art.md`
- Code: `packages/dms-server/src/plugins/isolation/`

First-party plugins (T0) still run inside the server with the full `host` (`plugins/host.js`). Nothing here
changes them.

## Tiers

| Tier | Who | Runs | Data |
|---|---|---|---|
| T0 native | us | inside the server | `host.db` raw SQL with the server's login |
| T1 light | later | capability API only, possibly one shared isolate runner | structured source API, no SQL |
| T2 heavy | third parties | own process, bubblewrap sandbox, cgroup limits, own Postgres login | structured API; raw SQL only with the `sql` capability |
| T3 container | optional | container or VM | as T2 |

## Writing one

The server entry is the same shape as any plugin: `{ name, version, api, register(host) }` returning
`{ routes, workers, schedulables, openRoutes, longRoutes, start, stop }`. Source table `rules` are refused.

The manifest (`package.json` → `dms`, packed into `index.json` by `dms plugin pack`) adds:

```json
"isolation": "process",
"permissions": {
  "capabilities": ["metadata", "sources", "tasks"],
  "sourcesRead": ["counties"],
  "openRoutes": ["POST /webhook"],
  "egress": ["api.example.com"]
},
"server": {
  "dataType": "probe",
  "workers": ["probe/load"],
  "schedulables": { "probe/load": { "label": "Load", "defaultCron": "0 3 * * *", "preflight": false } },
  "openRoutes": ["POST /webhook"],
  "longRoutes": ["POST /upload"]
},
"resources": { "memoryMb": 256, "cpuPercent": 50, "connections": 3 }
```

The server reads `server` instead of running the code. When the process starts it reports what `register` returned;
a worker or schedule the manifest does not list stops it from starting. An open route must also be in
`permissions.openRoutes`, so the admin sees it.

- Its data type is its own name (`server.dataType`, if given, must equal it), and every worker starts with
  `<name>/`. A name, data type or worker already registered on the server refuses the plugin.
- `owner` and names ending in `_scratch` are reserved (they would collide with the Postgres roles and schemas).
- What an admin accepts includes how the server code runs: `isolation:process` (or `server:in-process` for a plugin
  that is not isolated), each worker, each long route and each resource request. An update changing any of them asks
  again; one that drops isolation shows "runs its server code INSIDE the server".

### What `host` has

Only the members for declared capabilities exist. A call to a missing one is a `TypeError`, not a refusal.

| Capability | Members | Notes |
|---|---|---|
| (always) | `plugin`, `apiVersion`, `isolated: true`, `log`, `auth.requireUser`, `auth.requestUserId` | the user comes from the server, per request |
| `metadata` | `metadata.createDamaSource`, `createDamaView`, `updateDamaView`, `mergeDamaViewMetadata`, `updateDamaSource`, `mergeDamaSourceMetadata`, `deleteDamaView`, `deleteDamaSource`, `setAuthoritativeView`, `listOwnSources`, … | a source it creates is stamped `metadata.dms_plugin`; it may change only its own. Calls take `(values, pgEnv)`; there is no `db` handle to pass |
| `sources` | `sources.list(pgEnv)`, `query`, `insert`, `update`, `delete` | rows of its own sources' views, and reads of `sourcesRead`; filters required on writes; 1000 rows a call; 15 s per statement |
| `tables` | `tables.create(pgEnv, { name, columns })`, `tables.adopt(pgEnv, { from, name })` | Postgres. Tables live in `plugin_<name>`, owned by the server. `adopt` (needs `sql`) moves a table built in the scratch schema after stripping triggers, rules, policies, defaults, CHECKs and expression indexes |
| `sql` | `db.get(pgEnv)`, `db.credentials(pgEnv)`, `db.scratchSchema(pgEnv)` | logs in as `dms_plugin_<name>` on the pgEnvs in `DMS_PLUGIN_PGENVS`. It can create tables only in `plugin_<name>_scratch`, read and write rows of its own sources' tables and read declared sources. No functions, no DO blocks, no catalog |
| `tasks` | `tasks.queueTask`, `getTaskStatus`, `getTaskEvents`, `dispatchEvent`, `updateTaskProgress` | its own workers only. A worker's `ctx` has `task`, `pgEnv`, `db` (with `sql`), `host`, `dispatchEvent`, `updateProgress` |
| `storage` | `storage.write(path, bytes)`, `read`, `remove`, `exists`, `getUrl` | under `plugins/<name>/`, 50 MB a file |
| `auth` | `auth.requireCan`, `authorizeViewAction`, `authorizePublish`, `authorizeSourceWrite`, `holdsSourcePermission` | judged by the server for the user of the request being answered |
| `lineage` | `lineage.getViewLineage`, `getSourceLineage`, `parseDependencies` | |

Routes get `helpers` built from the same host (the in-process names: `requireUser`, `queueTask`, `getDb`, …).

### What it cannot do

- Read the server's files (config, `.env`, source), its environment or its process; see the user's home.
- Use the network, unless it has `sql` or declared `egress`. Then it gets **the whole host network** (localhost
  services, other databases): the egress list is not filtered yet, and the consent text says so.
- Set cookies, or answer HTML, SVG, JavaScript or XML on the site's address, unless the admin accepted
  `activeContent`. Only listed response headers pass (`content-*`, `etag`, `last-modified`, `vary`, `retry-after`,
  `accept-ranges`, `x-total-count`, and `location` to a path on the site); caching is always `private`; an answer
  with no content type goes out as `application/octet-stream`.
- Set who owns or may see a source it creates (`user_id`, `authPermissions` are dropped), or record lineage
  (`view_dependencies`, `produced_by` are dropped for now).
- Hold more than `DMS_PLUGIN_MAX_HOST_CALLS` (8) host calls at once, read past `offset` 100000, or log more than 100
  lines per 10 s (one line per message).
- See the folder holding its listening socket: the server creates the socket and hands it over as a file descriptor.
- Keep timers alive: the process stops when idle. Declare a schedule instead of `setInterval` in `start`.
- Use ClickHouse.

## Running one (operators)

1. Install bubblewrap (`bwrap`), and run the server as a user with a systemd user manager
   (`loginctl enable-linger <user>` for a service), which gives each plugin its memory and CPU limits. Without bwrap
   isolated plugins do not start, unless `DMS_PLUGIN_SANDBOX=none` (development only, **not a boundary**); without
   the user manager they do not start, unless `DMS_PLUGIN_LIMITS=off`. Inside a Docker container bwrap usually cannot
   create namespaces: not tested.
2. For plugins with `sql`: check each database and set `DMS_PLUGIN_PGENVS`:

   ```bash
   node src/scripts/plugin-isolation-check.js <pgEnv>            # what would need changing (dry run)
   node src/scripts/plugin-isolation-check.js <pgEnv> --apply    # revoke CREATE on public, plpgsql/sql from PUBLIC
   node src/scripts/plugin-isolation-check.js <pgEnv> --plugin <name>   # audit one plugin's login
   ```

   `--apply` changes the whole database: another login that writes functions needs `USAGE` on the language
   granted back by hand. A plugin login that could write functions is refused at start.
3. The admin's Plugins page shows an isolated plugin's state ("stopped after crashes"); an installer resets it
   with `POST /_dms/plugins/<name>/isolation/reset` (or `/stop`).
4. Switches: `DMS_PLUGIN_ISOLATED=refuse` loads no isolated plugin; `DMS_PLUGIN_REQUIRE_ISOLATION=1` loads only
   isolated ones. Limits and timings: `documentation/dms-server-env.md`, "DMS_PLUGIN_*".

## Lifecycle

Started by the first request, task or schedule hook (about 150 ms on a dev machine). Stopped after
`DMS_PLUGIN_IDLE_MS` with nothing in progress. A crash: retried after 1 s, doubling to 30 s; more than five in a
minute and it stays stopped until reset. At every start its Postgres password is new, its grants are recomputed from
the catalog and its old sessions are ended.
