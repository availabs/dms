# Plugin isolation follow-ups (optional): what Level 2 left open

**Initiatives:** [plat_tenant_hub](../../../../../planning/initiatives/plat_tenant_hub.md) · **Status:** todo (optional; none of this blocks using isolated plugins locally) · **Created by:** amuro@albany.edu · **Edited by:** —

Split out of [plugin-isolation-level-2.md](../completed/plugin-isolation-level-2.md) when that task was closed
(owner, 2026-12-14). Level 2 works on this machine: T2 plugins run in their own bubblewrap sandbox with systemd
limits and their own Postgres login, behind the hardened proxy, and the security review's findings are fixed.
These are the items it did not cover. Pick them up as the hub starts taking third-party server plugins.

## Security hardening

- [ ] **Pin declared reads to source ids.** `sourcesRead` matches by source name, so anyone who can create a source
  with that name can feed the plugin data. Resolve names to ids at consent time and store the ids.
- [ ] **The server runs the plugin's `current` version, not the version the site accepted.** Consent for the server
  part is in effect the installer's. Either run the newest version every active site has accepted, or make server
  consent server-wide and say so in the install flow.
- [ ] **A total storage quota per plugin** (data folder and its Postgres schemas). Today only per-call limits apply.
- [ ] **Narrow the read-only `node_modules` binds** in the sandbox to what the plugin's bundle needs.
- [ ] **`syncGrants` never revokes schema `USAGE`** when a declared read is removed; table grants are revoked.
- [ ] **A separate OS user per plugin** on servers run as root (systemd `DynamicUser`, or `--uid` through a setuid
  helper). Today plugins run as the server's user, confined by bubblewrap.
- [ ] **Egress filtering.** A plugin allowed its database or an outside host gets the whole host network; filter to
  the declared hosts (a proxy, or pasta/slirp with an allow-list).

## Coverage

- [ ] **ClickHouse for T2:** a ClickHouse user per plugin with grants on its databases (isolated plugins get none).
- [ ] **`host.sources` for T0 plugins**, so a plugin can move tiers without a rewrite.
- [ ] **T1 (shared isolate runner):** decide when there are enough simple third-party plugins to justify it.

## Not yet tried

- [ ] bubblewrap inside Docker (the mercury container): which flags or seccomp profile it needs.
- [ ] macOS and Windows development: `DMS_PLUGIN_SANDBOX=none`, documented as not a boundary; not run.
- [ ] An upgraded (pre-PG15) cluster: the check script flags `CREATE` on `public`; not run on one.
- [ ] The admin's plugin page in a browser: the "stopped after crashes" pill and the reset and stop actions.
- [ ] The full hub flow end to end: publish an isolated plugin, install it on a site, accept, update with a new
  capability, re-accept.
- [ ] `tests/test-config-dirs.js` under the `no-remote-dms.js` preload throws "No configuration file found" for a
  temporary config (passes 8 of 8 on its own). Probably older than Level 2; confirm and fix.
