# Running third-party server plugins safely: prior art and a check of the DMS Level 2 design

Researched 2026-12-13. Claims marked **[fetched]** were read from the linked primary source in this session. Claims marked **[memory]** are from general knowledge and were not re-verified today. Sections headed "Analysis" are my own reasoning, not something a source says.

## 1. Executive summary (verdict first)

**The direction is right, but Level 2 as described is crash isolation plus credential reduction, not yet a security boundary.** Three things must be added before it can hold third-party code:

1. **OS confinement belongs in Level 2, not Level 3.** A child process running as the same OS user as the server can read the server's `.env`/config files and `/proc/<server pid>/environ`, so it can pick up the server's DB login and skip its own Postgres role entirely. Windmill's docs name exactly this exposure for unisolated jobs. At minimum: a separate uid per plugin (or systemd `DynamicUser`/bubblewrap/nsjail), a scrubbed environment (EmDash passes only `PATH, HOME, TMPDIR, TMP, TEMP, LANG, LC_ALL` to its sandbox child), and a `pg_hba.conf` that does not let a local process log in as another role.
2. **The server must never execute plugin-controlled database objects with its own login.** In Postgres, triggers, view functions, column defaults, index expressions and RLS policies run with the privileges of whoever touches the table, not of whoever wrote them. If a plugin role owns its source tables and the server later reads or writes them with a powerful login, the plugin runs code as the server. This is the mechanism behind the Wiz cloud-Postgres escalations. It is the biggest gap in "process + role per plugin".
3. **The HTTP proxy needs rules in both directions.** Strip the user's cookies/Authorization before forwarding (EmDash strips "credential, cookie, and CSRF headers" from every sandboxed request), and constrain what a plugin can send back on the main origin (EmDash rejects HTML/JS/SVG from raw plugin routes), otherwise a plugin response is stored XSS against a logged-in admin.

**What prior art reinforces:**
- A single `host` door with capability objects (EmDash `ctx.*`, Cloudflare bindings, go-plugin interfaces).
- Process per plugin with RPC back to the host (go-plugin, Grafana, Mattermost, VS Code, Nextcloud ExApps).
- Rejecting `worker_threads` and in-process "sandboxes" (Node's own docs: the permission model "does not protect against malicious code"; Figma abandoned a same-VM sandbox after escapes).
- Two tiers: trusted in-process "native" code and sandboxed third-party code (EmDash and Directus both ship exactly this split).
- On-demand start with idle stop behind a proxy (Fly, Knative, EmDash's lazily started workerd).

**What prior art does differently and we should consider:**
- **No platform that sandboxes third-party CMS plugins gives them raw SQL on the shared database.** EmDash, Directus and Shopify give a structured API; Atlassian Forge gives SQL but on a separate database per installation, through an SDK with a statement policy and hard limits. Raw SQL for third parties should be an explicit, high-risk capability, not the default.
- **Declared capabilities, consent at install, a capability diff on update, signed releases.** EmDash is the best current model.
- **A light tier for simple plugins.** EmDash runs all sandboxed plugins inside one `workerd` child process (isolates of a few MB each) instead of 45-68 MB per plugin. That only works if plugins use a capability API and no Node libraries or native tools, so it suits route/hook plugins and not ETL.

**Suggested shape:** four tiers. T0 native in-process (first-party, as today). T1 "light" capability-only plugins (structured data API, no SQL, no Node; isolate or shared low-privilege runner). T2 "heavy" process + uid + Postgres role + OS confinement, for plugins that need SQL, Node libraries and gdal/psql. T3 container/VM for operators who want it. One manifest format across all tiers so a plugin's declared capabilities, not its runtime, are what the admin approves.

## 2. EmDash

**What it is.** A CMS from Cloudflare, announced April 2026 as "the spiritual successor to WordPress", "a full-stack serverless JavaScript CMS built on Astro 6.0", MIT licensed. 1.0 shipped 2026-09-28 with a plugin registry. Runs on Cloudflare (D1/R2) or any Node.js server (SQLite, PostgreSQL, libSQL). [fetched: https://blog.cloudflare.com/emdash-wordpress/ , https://github.com/emdash-cms/emdash , https://blog.cloudflare.com/emdash-cms-plugin-registry/ ]

**Isolation.** "each plugin runs in its own isolated sandbox", a Dynamic Worker (V8 isolate) loaded through Cloudflare's Worker Loader. "On Node.js, EmDash starts workerd — the open-source Workers runtime — as a separate process" and runs each plugin as a service inside it. [fetched: registry post]. Node details [fetched: https://docs.emdashcms.com/deployment/plugin-sandbox/ ]:
- workerd starts on first request, waits up to 10 s for plugin services. "the channel back to the server is a Unix domain socket".
- The child's environment is an allowlist (`PATH, HOME, TMPDIR, TMP, TEMP, LANG, LC_ALL`), so server secrets stay out by default.
- Crash policy: restart delay 1 s doubling to 30 s; after more than five crashes in 60 s it stops retrying.
- All plugins share one workerd process. On a wall-time overrun the runner "force-stops and restarts workerd with the loaded plugins", and "recovery interrupts other in-flight calls and resets their in-memory state".

**Limits** (per invocation) [fetched, same page]:

| Limit | Default | Cloudflare | Node.js |
|---|---|---|---|
| CPU | 50 ms | enforced | not enforced |
| Subrequests (incl. every bridge call) | 30 | enforced | not enforced |
| Memory | 128 MB | not enforced per plugin | not enforced |
| Wall time | 30 s | enforced | enforced |

**Two formats** [fetched: https://docs.emdashcms.com/plugins/creating-plugins/choosing-a-format/ ]. *Sandboxed*: "Signed release in the plugin registry", one-click install. *Native*: an npm package the operator adds to config and redeploys; runs in "Same process as your Astro site"; its context is "Gated by `PluginContext`, but not a security boundary"; "Native plugins have the same access as the host site." This is exactly our Level 1 / Level 2 split. Running sandboxed plugins in-process (`sandbox: false`) is a debugging aid: "Do not deploy `sandbox: false` to production."

**Capabilities** [fetched: https://docs.emdashcms.com/plugins/creating-plugins/capabilities/ ]. About 25 named capabilities declared in a manifest (`emdash-plugin.jsonc`): `content:read`, `content:write`, `content:publish`, `media:read`, `media:bytes:read`, `media:write`, `users:read`, `email:send`, `network:request` (restricted to `allowedHosts`), `network:request:unrestricted` (still blocks private addresses and rechecks redirects), hook-registration capabilities, and so on. "Calling a method on an undeclared capability isn't possible — there's no object there." "Direct `fetch()` and other network primitives are blocked by the runner."

**Data access.** No database access at all. Plugins get their own KV and document storage without declaring anything, scoped by plugin id; collections and indexes are declared in the manifest; queries on non-indexed fields are rejected; query limit max 100. "EmDash generates the dialect-specific SQL for SQLite, D1, and PostgreSQL." [fetched: https://docs.emdashcms.com/plugins/creating-plugins/storage/ ]

**Routes** [fetched: https://docs.emdashcms.com/plugins/creating-plugins/api-routes/ ]. Mounted at `/_emdash/api/plugins/<slug>/<route>`. "Plugin routes are authenticated by default"; `public: true` routes are reviewed at install and need fresh consent if they change. The handler gets "a portable `{ url, method, headers }` record"; credential, cookie and CSRF headers are stripped. Bodies are **buffered, not streamed** (1 MiB default, 8 MiB max; raw responses up to 8 MiB). "Raw routes cannot serve active same-origin content."

**Publishing and trust** [fetched: registry post, https://docs.emdashcms.com/plugins/installing/ ]. The registry is built on AT Protocol: "The package and release records are signed by the publisher and stored in the publisher's own account." EmDash verifies checksum, name, version, requested access and build provenance. There is no manual review; moderation only hides catalog entries. Install needs an admin with `plugins:manage`; "The consent dialog shows every permission declared by the plugin." "Registry updates require another confirmation when they add permissions" or when "a route changes from authenticated to public", and the old version stays in place until approved.

**Admitted limits** [fetched: capabilities page]. "A plugin with `content:write` can edit any content, not only its own." "Don't use the sandbox as a confidentiality boundary against the operator running it." And workerd's own README: "`workerd` is not a hardened sandbox... Run possibly-malicious code inside a virtual machine or another secure sandbox." [fetched: https://github.com/cloudflare/workerd ] So EmDash on Node is weaker than EmDash on Cloudflare, by its own sources.

**Takeaways for DMS.** EmDash validates: the host door, the native/sandboxed split, a manifest with consent and diff-on-update, env scrubbing, Unix socket back-channel, crash backoff. It also shows the price of the isolate route: no SQL, no streaming, no Node libraries, 8 MiB bodies. None of our ETL plugins could run there.

## 3. Isolate and language-level sandboxes

- **Cloudflare Workers / Dynamic Workers.** "An isolate takes a few milliseconds to start and uses a few megabytes of memory"; containers take "hundreds of milliseconds to boot and hundreds of megabytes". Capabilities are bindings passed in `env`; `globalOutbound: null` blocks the network; limits `cpuMs` and `subRequests` per invocation. Cloudflare says isolates are "a more complicated attack surface than hardware virtual machines" and "security bugs in V8 are more common than security bugs in typical hypervisors", so production adds a second sandbox (namespaces + seccomp), cordons by trust level, a patch gap under 24 hours, and Spectre defences. No filesystem, no native code. [fetched: https://blog.cloudflare.com/dynamic-workers/ , https://developers.cloudflare.com/workers/reference/security-model/ , https://developers.cloudflare.com/dynamic-workers/usage/limits/ ] Self-hosted workerd has none of the extra layers.
- **isolated-vm.** "Use of `isolated-vm` to run untrusted code does not automatically make your application safe." Leaked host objects are "a springboard back into the nodejs isolate". Memory limit "is more of a guideline"; "A determined attacker could use 2-3 times this limit". "It's a good idea to keep instances of `isolated-vm` in a different nodejs process than other critical infrastructure." In maintenance mode. [fetched: https://github.com/laverdet/isolated-vm ]
- **Node permission model (`--permission`).** Stable since 22.13, but: "This feature does not protect against malicious code... The permission model implements a 'seat belt' approach". Useful as a cheap extra layer on a plugin process (deny fs outside its dir, deny child processes for light plugins), never as the boundary. [fetched: https://nodejs.org/api/permissions.html ]
- **Deno.** Permission flags are per process: "It is not possible for different modules to have different privilege levels within the same thread." `--allow-run` effectively leaves the sandbox; FFI too. For untrusted code Deno itself recommends adding "`chroot`, `cgroups`, `seccomp`" or a microVM. [fetched: https://docs.deno.com/runtime/fundamentals/security/ ] Supabase Edge Functions run on a Deno-based runtime with one V8 isolate per function [fetched: https://supabase.com/docs/guides/functions/architecture ].
- **Figma.** Used a same-VM Realms shim; "several independent vulnerabilities" allowed escape because it "uses the same JavaScript VM for all code both inside and outside the sandbox". Moved to QuickJS compiled to WebAssembly: "somewhat slower... but intrinsically more secure". Figma does not rely on review for security because "audits can produce false negatives". [fetched: https://www.figma.com/blog/an-update-on-plugin-security/ ]
- **SES / MetaMask Snaps.** Snaps run in an iframe + LavaMoat + SES `lockdown()`, with permissions ("endowments") declared in a manifest. [search summary of https://docs.metamask.io/snaps/learn/about-snaps/execution-environment and https://osec.io/blog/metamask-snaps ; not read in full]
- **Directus sandboxed extensions.** Sandboxed API extensions "run in an isolated environment and must request permission scopes". The sandbox "only has access to JavaScript standard built-in objects"; even `console` and `setTimeout` are missing. Scopes in `package.json`: `log`, `sleep`, `request` with allowed methods and URL patterns. No database access and no third-party modules. Marketplace: `MARKETPLACE_TRUST` is `sandbox` (default) or `all`; unsandboxed API extensions are not offered by default. [fetched: https://directus.com/docs/guides/extensions/api-extensions/sandbox ; marketplace setting from search summary of Directus docs]. The engine is isolated-vm [memory, unverified today].

## 4. WebAssembly plugin systems

- **Shopify Functions.** Wasm modules, 256 KiB max, a dynamic instruction-count limit, input via a declared GraphQL query. [search summary of https://shopify.dev/docs/apps/build/functions ; no network access and the time limit are memory, unverified today]
- **Zed.** Extensions are Rust compiled to Wasm, run in Wasmtime with WIT interfaces. Language servers (native binaries) are launched by the host as ordinary processes from a command the extension returns, so the heavy native part sits outside the sandbox. [fetched: https://zed.dev/blog/zed-decoded-extensions ] That is the same light/heavy split we would need.
- **Extism.** Manifest with `allowed_hosts`, `memory.max_pages`, `timeout_ms`; host functions are the only capabilities. [search summary of SDK docs]
- **Fit for DMS.** Poor for the ETL tier: no psql/ogr2ogr/gdal, no Node libraries, no child processes. Plausible only for a small pure-function tier (format functions, validators, transforms).

## 5. Process-per-plugin systems

- **HashiCorp go-plugin (Terraform, Vault).** "launching subprocesses and communicating over RPC". "Plugins can't crash your host process". "Plugins can be relatively secure: The plugin only has access to the interfaces and args given to it, not to the entire memory space of the process." Checksums and TLS are available. Bidirectional: the plugin "can call back into the host process". [fetched: https://github.com/hashicorp/go-plugin ] Note "relatively": the subprocess still has the OS user's full rights.
- **Grafana backend plugins.** "The Grafana server launches each plugin backend as a subprocess and communicates with it over gRPC." Capabilities: query data, resources (custom HTTP requests proxied through Grafana's API), health, metrics, streaming. [fetched: https://grafana.com/developers/plugin-tools/key-concepts/backend-plugins/ ] Trust comes from signing, not sandboxing: unsigned plugins are not loaded; public plugins are reviewed before signing; levels are private, community, commercial. [search summary of https://grafana.com/docs/grafana/latest/administration/plugin-management/plugin-sign/ ] Grafana's attempt at a frontend sandbox is deprecated and "will be removed in Grafana 13.4". [fetched: https://grafana.com/docs/grafana/latest/administration/plugin-management/plugin-frontend-sandbox/ ]
- **Mattermost.** Plugins "are intentionally powerful and not artificially sandboxed in any way and effectively become part of the Mattermost server", with "full access to your server configuration and thus also to your Mattermost database". Marketplace plugins must be signed by a key the server trusts. [search summary of https://docs.mattermost.com/developers/integrate/plugins/using-and-managing-plugins ] Subprocess via go-plugin is [memory].
- **VS Code.** Extensions run in a separate extension host with lazy activation events; "The extension host has the same permissions as VS Code itself." Trust is a publisher-trust prompt at install, verified publishers, marketplace malware scanning and signing. [fetched: https://code.visualstudio.com/api/advanced-topics/extension-host , https://code.visualstudio.com/docs/configure/extensions/extension-runtime-security ]
- **Nextcloud ExApps (AppAPI).** The closest match to our proxy design. Classic apps are in-process PHP; ExApps run "as Docker containers". Nextcloud (or its HaRP proxy) validates the user, then forwards to the ExApp with app-auth headers (`EX-APP-ID`, `AUTHORIZATION-APP-API` = base64 `userid:secret`, a shared secret per app). ExApps must declare which routes are reachable through the proxy, with methods and an access level. Containers need no ports exposed to the host. [fetched: https://docs.nextcloud.com/server/latest/admin_manual/exapps_management/AppAPIAndExternalApps.html ; headers from search summary of https://docs.nextcloud.com/server/stable/developer_manual/exapp_development/tech_details/Authentication.html ]
- **Windmill.** Runs user scripts in worker processes; without isolation scripts can read the worker's memory and environment through `/proc/$pid/mem` and `/proc/$pid/environ`. Options: PID namespace via `unshare`, nsjail, or "agent workers" that "Do not have direct database access" and talk to the server only over the API. Isolation is off by default in the binary. [fetched: https://www.windmill.dev/docs/advanced/security_isolation ]
- **Atlassian Forge.** Moved off its earlier isolate sandbox to a native Node.js runtime on a "secure VM environment", 512 MB and 25 s per invocation; egress only to domains declared in the manifest (`BLOCKED_EGRESS` otherwise). [search summary of https://developer.atlassian.com/platform/forge/limits-invocation/ and https://developer.atlassian.com/platform/forge/runtime-egress-permissions/ ] **Forge SQL**: "provisions a single database instance per installation"; restricted statements return `SQL_POLICY_VIOLATION`; "Each SQL statement can only contain a single query"; SELECT timeout 5 s, DML 10 s, 16 MiB per query, 1 GiB data, 150 DML requests/s. [fetched: https://developer.atlassian.com/platform/forge/storage-reference/sql/ ]
- **Salesforce Apex.** Per-transaction governor limits (10 s CPU, 6 MB heap, 100 SOQL queries synchronous); packages that passed AppExchange security review get their own counters for most limits. [search summary of Salesforce Apex governor limits docs, older versions]
- **No isolation at all:** WordPress (Cloudflare cites Patchstack: "96% of security issues for WordPress sites originate in plugins" [fetched, EmDash launch post]); Strapi, Payload, Ghost, Backstage, Jenkins plugins all run in the host process [memory, unverified today]. Chrome MV3 moved extensions to event-driven service workers that the browser stops when idle, replacing timers with an alarms API [memory].

## 6. Postgres roles as the plugin boundary

**What the docs say** [all fetched from postgresql.org unless marked]:
- Triggers: "any triggers added to a table or view will be executed with the privileges of users who modify it." Foreign keys: a creator "can arrange for enforcement of that foreign key to call an arbitrary function... with the privileges of the table owner." (https://www.postgresql.org/docs/current/ddl-priv.html)
- Views: "Views are invoked with the privileges of the view owner", but functions inside them run as the caller [PostgREST docs fetched: https://docs.postgrest.org/en/stable/explanations/db_authz.html ; the function part is memory].
- Defaults to PUBLIC: "`CONNECT` and `TEMPORARY`... for databases; `EXECUTE` privilege for functions and procedures; and `USAGE` privilege for languages and data types". So every role can create temp tables, call every function, and write plpgsql unless revoked.
- `public` schema: safe by default only on clusters created on PG15+; "In databases upgraded from PostgreSQL 14 or earlier, everyone has that privilege on the schema `public`." "adding a schema to `search_path` effectively trusts all users having `CREATE` privilege on that schema." (https://www.postgresql.org/docs/current/ddl-schemas.html , https://wiki.postgresql.org/wiki/A_Guide_to_CVE-2018-1058:_Protect_Your_Search_Path)
- SECURITY DEFINER: "search_path should be set to exclude any schemas writable by untrusted users", with `pg_temp` last, and revoke the default PUBLIC execute. (https://www.postgresql.org/docs/current/sql-createfunction.html)
- `pg_read_server_files`, `pg_write_server_files`, `pg_execute_server_program` (COPY ... PROGRAM): "could be used to gain superuser-level access". (https://www.postgresql.org/docs/current/predefined-roles.html)
- RLS: superusers, `BYPASSRLS` roles and table owners bypass it; unique and foreign key checks "always bypass row security", which leaks existence. (https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
- Large objects have owners and grants since 9.0, unless `lo_compat_privileges` is on. (https://www.postgresql.org/docs/current/lo-implementation.html) Any role can create them [memory], which is both a disk-fill vector and a way around "no hidden private tables".

**What went wrong elsewhere.** Wiz broke tenant isolation in several managed Postgres services. Root cause: vendors gave low-privileged users admin-like powers. On Cloud SQL, changing a table's owner and then running a maintenance command "implicitly invokes the index functions with the table owner's permissions". On Azure, `CREATEROLE` led to `pg_execute_server_program` and `COPY ... FROM PROGRAM`. Their lesson: "introducing admin capabilities to low-privileged users is risky", and "a service with strictly enforced isolation is more resilient". [fetched: https://www.wiz.io/blog/the-cloud-has-an-isolation-problem-postgresql-vulnerabilities ]

**Analysis: is role-per-plugin sound?** Yes for confining what the *plugin's own connection* can do, provided the role is plain (no CREATEROLE, CREATEDB, no predefined roles, no CREATE on the database, no ownership transfer, no event triggers). It is the standard pattern behind PostgREST and Supabase. The hazards are on the other side, when trusted code meets plugin-made objects:

1. **Server touches plugin-owned relations.** DMS serves catalog sources to users, so the server will read plugin tables. A plugin that owns a relation can replace it with a view that calls a function, add a trigger, a default, an expression index, or an RLS policy. Each runs as the server's login. Mitigations, in order of strength: (a) the plugin role never owns relations: the server creates source tables through `host.metadata`, owns them with a no-login owner role, and grants the plugin only DML (no TRIGGER, no REFERENCES); DDL goes through the host. (b) The server reads third-party sources on a separate connection logged in as a low-privilege reader role, never its main login. (c) Revoke `USAGE` on `plpgsql` and `sql` languages from third-party roles so they cannot write functions. (a)+(b) together is the safe default; the same applies to `VACUUM`/`REINDEX`/`REFRESH` run by an admin role. Existing built-in functions callable inside a view are a residual risk to test.
2. **`rules` (DDL installed on tables)** is the same hazard by design: plugin-supplied DDL that later runs under other users. It needs server-side validation or should be first-party only.
3. **`SET ROLE` is not a boundary.** If the server ever runs plugin-supplied SQL on its own connection after `SET ROLE plugin_x`, the SQL can `RESET ROLE` [memory; https://www.postgresql.org/docs/current/sql-set-role.html ]. Plugin SQL must run on connections that *logged in* as the plugin role.
4. **Resource limits are weak.** `statement_timeout`, `work_mem`, `idle_in_transaction_session_timeout` set with `ALTER ROLE ... SET` are defaults the session can override [search summary; mailing-list posts are old, behaviour is memory]. Enforceable from outside: `CONNECTION LIMIT` per role, `temp_file_limit` (superuser-only setting), a server-side watchdog that cancels the role's long queries, and disk quotas via tablespace placement. A plugin can still fill disk, hold locks on its own tables, or keep a transaction open and block vacuum. Postgres has no per-role CPU/memory governor.
5. **Shared namespaces.** `NOTIFY` on any channel and advisory locks need no privilege [memory]. If dms-server uses LISTEN/NOTIFY or advisory locks for tasks, a plugin role can spoof or starve them.
6. **Catalog visibility.** Any role can list all table, column and function names and read function source from `pg_catalog` [memory]. Not a data leak, but not secret either.
7. **Scratch schema.** Never put a plugin's scratch schema on any other role's `search_path`.
8. **"Tables can be anywhere"** makes grants error-prone. Drive all grants from the catalog in one function, and run a periodic audit that compares actual `pg_class` ACLs and ownership to what the catalog implies.
9. **ClickHouse** needs the same treatment (a per-plugin user with grants), or third-party plugins do not get it.
10. **The server's own login** should not be a superuser, so that a mistake in items 1-3 does not reach `COPY PROGRAM`.

## 7. Comparison table

| System | Boundary | Capability model | Data access | Limits | Idle / cold start | HTTP across boundary | Trust model |
|---|---|---|---|---|---|---|---|
| EmDash (sandboxed) | V8 isolate; on Node one shared workerd child | ~25 manifest capabilities, admin consent, diff on update | Own KV/doc store; content API; no SQL | 50 ms CPU, 30 subrequests, 30 s wall (Node: wall only) | workerd lazy-started; isolates ms | Buffered, 8 MiB, no active content, auth headers stripped | Signed releases (atproto), no review |
| EmDash (native) | none | advisory only | full | none | n/a | in-process | operator installs from npm |
| Directus sandbox | isolate | `log`, `sleep`, `request` scopes | none | [unverified] | n/a | endpoint handlers in sandbox | marketplace = sandboxed only by default |
| Cloudflare Dynamic Workers | isolate + process sandbox + cordons | bindings in `env`, `globalOutbound` | only via bindings | `cpuMs`, `subRequests` | ms, few MB | fetch/RPC, streaming | host decides |
| Atlassian Forge | VM per invocation | manifest scopes + egress allowlist | KVS; SQL on a DB per install with policy | 25 s, 512 MB; SQL 5-10 s | serverless | platform-mediated | marketplace review |
| Shopify Functions | Wasm | declared input query | read-only input | 256 KiB, instruction count | n/a | none | app review |
| Grafana backend | subprocess, gRPC | fixed service interfaces | plugin holds its own datasource creds | none | long-lived subprocess | resources + streaming over gRPC | signing + review |
| Mattermost | subprocess [memory] | none: "not artificially sandboxed" | full DB via config | none | long-lived | hooks | signing, labels |
| VS Code | extension host process | none | user's full rights | none | lazy activation | n/a | publisher trust prompt, scanning |
| Nextcloud ExApps | container | declared proxy routes, scopes | via Nextcloud API | container limits | long-lived | proxied with shared-secret app auth | app store |
| Windmill | process; optional nsjail | n/a | agent workers: API only | nsjail limits | per job | n/a | workspace users |
| WordPress, Strapi, Payload | none | none | full | none | n/a | in-process | reputation |
| **DMS Level 2 (as proposed)** | process + PG role | `host` object over IPC | raw SQL under own role; catalog via host | none yet | on demand, idle stop, ~45-68 MB | proxied over local socket, signed user header | not yet defined |

## 8. Answers to the specific design questions

**Is process + Postgres role per plugin sound?** Sound as the *heavy* tier once it also has: separate uid and scrubbed env; `pg_hba` that pins each role to its own credentials; plugin roles that do not own relations (or a server that never touches them with its main login); real logins instead of `SET ROLE`; outside-enforced resource limits. Without those it is roughly Grafana/Mattermost-grade: protects against bugs, not against malice.

**Is proxy + on-demand/idle a known pattern?** Yes: Nextcloud ExApps, Grafana resources, Fly autostart ("Fly Proxy starts a stopped Machine and routes the request to it"; "A cold start takes about 2 seconds or more"; `min_machines_running` keeps a floor [fetched: https://docs.fly.io/launch/autostop-autostart ]), Knative scale-to-zero with a 30 s grace bound and a pod retention period [fetched: https://knative.dev/docs/serving/autoscaling/scale-to-zero/ ], systemd socket activation [memory]. What others do about cold start: hold the first request with a bounded wait (EmDash: 10 s), a readiness handshake, an idle window of minutes rather than seconds, an opt-in "keep warm" floor, crash backoff with a give-up threshold, and event-driven wakeups instead of in-process timers (Chrome MV3 alarms). For DMS that means `start`/`stop` background timers cannot exist in an idle-stopped plugin: third-party plugins should declare schedules and webhooks, and the server wakes them. A bare Node start is a few hundred ms plus module load, so cold start should be well under Fly's 2 s [estimate, not measured].

**Isolates or Wasm for the third-party tier?** Not for current plugins: raw SQL, Node libraries and gdal/ogr2ogr/psql rule them out, and the self-hosted options are explicitly not hardened (workerd, isolated-vm). They are a good fit for a future light tier, where the saving is real: one runner process for all light plugins instead of 45-68 MB each. EmDash's `@emdash-cms/sandbox-workerd` (MIT) is a working reference for workerd-as-child-process on Node.

**Should `host.db` raw SQL be offered to third parties?** Not by default. Offer (1) a structured source API (read/query/insert into the plugin's own sources, declared reads of others, with pagination and server-side limits), and (2) raw SQL as a separate declared capability, shown prominently at install, only in the heavy tier, only under the plugin's own login. Forge shows a middle path worth copying if SQL goes through the host: single statement per call, statement policy, hard timeouts and row/byte caps enforced by the server.

**Trust tiers and publishing.** Copy EmDash's install flow: manifest capabilities; admin-only install; consent dialog; capability diff and re-consent on update, old version kept until approved; unauthenticated routes (`openRoutes`) listed in the consent and re-consented when added. Copy Directus's operator switch (`MARKETPLACE_TRUST=sandbox|all`) so a site can refuse heavy-tier plugins from the hub. Ship plugins as prebuilt, checksummed, signed bundles pinned by hash, and never run `npm install` lifecycle scripts for a hub plugin in the server's context. Review is useful for a "verified" badge but, per Figma, must not be the security control.

## 9. Risks and gaps in the current design

1. Same-uid child process can read the server's secrets (highest).
2. Server executing plugin-owned triggers/views/defaults/policies with its own login (highest).
3. Forwarding user cookies/tokens to the plugin; plugin responses with active content on the admin origin.
4. `schedulables` hooks (`buildDescriptor`, `preflight`) and `start`/`stop` currently run in the server process; for third parties they must move into the plugin process.
5. `workers` already fork, but must fork under the plugin's uid and role, with only the plugin's credentials in env.
6. `rules` DDL is plugin-authored code that runs under other users.
7. Signed user header: prefer a per-plugin Unix socket with file permissions plus a per-plugin secret; strip any inbound copies of the identity header; the plugin must not be reachable except through the server.
8. No resource limits yet: add cgroup memory/CPU caps per plugin process (systemd or cgroup v2 directly), connection limit, query watchdog, request body and time caps at the proxy.
9. Local network: a plugin process can reach every localhost service (Postgres with other credentials, ClickHouse, the server's internal ports, cloud metadata). Needs network rules or at least credentials on everything.
10. Capabilities are coarse unless declared reads are per source; EmDash admits the same weakness for `content:write`.
11. Postgres resource exhaustion cannot be fully prevented inside one cluster; accept and monitor, or put heavy third-party sources in a separate tablespace with a quota.
12. Memory: N third-party plugins x 45-68 MB when active. Dropping Express in the child for a bare `http` server would bring it closer to the 45 MB figure while still streaming.

## 10. Recommendations, ranked

1. **Fold OS confinement into Level 2**: uid per plugin, env allowlist, private working dir, cgroup limits, no access to server files. On Linux, a systemd transient unit with `DynamicUser`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `NoNewPrivileges`, `MemoryMax` gives most of Level 3 at no memory cost [directives fetched: https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html ]. Keep containers as the optional Level 3.
2. **Make relation ownership server-side.** Plugin roles get DML on their source tables and full rights only inside the scratch schema; table creation and alteration go through `host.metadata`. Read third-party sources through a low-privilege reader login. Never `SET ROLE` for plugin SQL.
3. **Define the manifest and consent flow now**, before any third-party plugin exists: capabilities (`sources:read:<id>`, `sources:write:own`, `db:sql`, `network:<hosts>`, `routes:open`, `tasks`, `storage`, `shell:<tool>`), install consent, diff on update. Make it runtime-agnostic.
4. **Harden the proxy**: strip credentials inbound, pass identity out-of-band, restrict response content types or serve plugin routes with `nosniff` + a sandboxing CSP, cap body size and time on non-`longRoutes`, list `openRoutes` in consent.
5. **Lifecycle**: on-demand start, readiness handshake, idle stop after minutes, crash backoff with give-up (EmDash's numbers are a reasonable start), server-driven schedules and webhooks instead of plugin timers.
6. **Structured data API first, raw SQL as an opt-in capability** in the heavy tier only.
7. **Postgres hygiene checklist** run at server start: `public` schema CREATE revoked, `lo_compat_privileges` off, no predefined roles on plugin roles, default PUBLIC execute revoked on server-owned SECURITY DEFINER functions with pinned `search_path`, connection limits set, ACL audit against the catalog.
8. **Signed, prebuilt bundles and an operator trust switch** for the hub; verified-publisher badge as a signal only.
9. **Later: a light tier** for route/hook plugins that only use the capability API, hosted together in one isolate runner (workerd child, as EmDash does) or one shared low-privilege Node process. Decide once there are enough simple third-party plugins for the memory to matter.

Trade-off summary: items 1-2 cost design work but no runtime; item 6 costs plugin-author convenience; item 9 costs a second runtime to maintain and is only worth it at scale.

## 11. Not verified in this session

- Directus's engine (isolated-vm) and its memory/timeout settings.
- Shopify Functions' network ban and time limit; Mattermost's use of go-plugin; Strapi/Payload/Ghost/Backstage/Jenkins in-process claims; Chrome MV3 details; systemd socket activation.
- Postgres behaviours stated from memory: session override of `statement_timeout`/`work_mem`, unprivileged `NOTIFY` and advisory locks, catalog visibility, `RESET ROLE`, any-role large-object creation. Each is easy to confirm with a five-minute test against a scratch role and should be tested before the design relies on it.
- Whether a view built only from built-in functions can do damage when read by a privileged login (recommendation 2 avoids depending on the answer).
- Node cold-start time for a DMS plugin process (estimate only).

## 12. Checked afterwards against Postgres 16 (2026-12-13)

Run in a throwaway `postgres:16` container with a plain login role standing in for a plugin.

| Claim | Result |
|---|---|
| A trigger on a plugin-owned table runs as whoever writes the table | Confirmed: an insert by the server's superuser login ran the plugin's trigger as `postgres`, superuser on |
| `SET ROLE` is not a boundary | Confirmed: `SET ROLE plug; RESET ROLE` returns to `postgres` |
| A role's `statement_timeout` is only a default | Confirmed: the plugin set it back to 0 in its own session |
| `NOTIFY` and advisory locks need no grant | Confirmed |
| Any role can create large objects and temp tables | Confirmed |
| Any role can read other tables' names and function source | Confirmed |
| No `CREATE` on `public` on a fresh PG15+ cluster | Confirmed (upgraded clusters were not tested) |
| Revoking `plpgsql` from `public` stops a plugin writing functions | Confirmed |
