# `dms plugin` CLI: install, switch and activate plugins from a terminal

**Initiatives:** [plat_tenant_hub](../../../../../planning/initiatives/plat_tenant_hub.md) · **Status:** next · **Created by:** amuro@albany.edu · **Edited by:** —

**Topic:** cli / dms-server · **Started:** 2026-11-29

## Objective

Everything after `dms plugin pack` (install a release on a server, make a version current, turn a plugin on for a
site, see what's running) is done today only through two admin pages: **Settings → Server plugins**
(`/list/settings/server_plugins`) and **Settings → Plugins** (`/list/settings/plugins`). The owner asked
(2026-11-29, installing the `wcdb` plugin on hub.wcdb.fm): "Can we create tools so we can do this with a cli". Add
`dms plugin` commands over the server's existing routes, so a plugin can be released, installed and activated from a
terminal or by an agent.

Split out of [dms-plugin-system.md](./dms-plugin-system.md), whose design already lists `install <url|name>` among the
`dms plugin` commands (section 1, "The package"); it inherits that task's initiative, `plat_tenant_hub`. Host-side
tooling for the WCDB hub (a restart command, a one-shot release-and-install) is in
`dms-template/planning/wcdb/tasks/current/hub-wcdb-plugin-and-site-copy.md`.

## Scope

**In:**
- Signing the CLI in: today it only reads `DMS_AUTH_TOKEN`.
- Commands over the existing routes: the installed view, install, current version, a site's activations, activate /
  deactivate, with the permission confirmation the Plugins card has.
- The server gap found the same day: an activation doesn't refresh the server render (below, Phase 3).

**Out:** a `restart` command (restarting is the host's: Docker, `deploy.sh`, systemd, see dms-plugin-system.md D2);
`publish` to GitHub releases (D8); signature checks (deferred by the owner); uninstall.

## Current state (dms `e9346d48`)

**Server routes** (all judged whatever `DMS_AUTH_MODE` says):

| Route | What | Who |
|---|---|---|
| `GET /_dms/plugins/manage` | installed plugins: versions, current, running server version, `restartNeeded`, contributes, permissions, source, date | `install-plugins` on the hub (DMS_APP) site row |
| `POST /_dms/plugins/install { url }` | fetch, check, store a release; write the `plugin` row; 409 while another install runs | same |
| `POST /_dms/plugins/:name/current { version }` | make an installed version current (server code runs it after a restart) | same |
| `GET /_dms/plugins/host?app=` | `{ hub }`: whether this server is that app's hub (public) | — |
| `GET /_dms/apps/:app/plugins` | installed plugins + the site's activation rows | `manage-tenants` on the hub, or `activate-plugins` on the site row |
| `POST /_dms/apps/:app/plugins/set { plugin, enabled?, version?, acceptPermissions? }` | create/update the site's activation; 409 `{ newPermissions }` when the version asks for permissions not yet accepted | same |

(`/tenants/:tenant/plugins` and `/hub/plugins` are the same pair on a multi-tenant server.)

**CLI:** `dms plugin validate | build | pack` (offline). `src/config.js` reads `DMS_AUTH_TOKEN`; `src/client.js`
sends it as `Bearer`. There is no login command; the transportny QA tools log in themselves
(`src/themes/transportny/qa_skills/tools/lib/cr.mjs getToken`: `POST <host>/login { email, password }` →
`user.token`, cached 0600 per host/app/email, re-minted when expired).

**Server render gap:** `dms-server/src/plugins/activations.js` writes the activation row and the site row's
`plugin_activations` with change_log entries but no change notice, and the SSR route cache is dropped only by
`noteChange` for site/pattern/theme/dmsenv rows (`render/ssr2/dataVersions.js`; the 5-minute `maxAgeMs` refreshes
page data, not routes). Seen on hub.wcdb.fm 2026-11-29: activated at 20:33 UTC, server render had no plugin until a
restart.
The same gap hits any write that doesn't go through the running server's dms controller: scripts writing the DB
directly, and `pgEnvs.attach`, which uses its own controller instance. Seen on opdgig 2026-12-02: a pattern's
`authPermissions` written by script stayed as the old `no_access` stub in the anonymous route cache
(`ssr2/handler.jsx routeCache`, no TTL) until an admin re-save. Phase 3 should cover attach too, and the cache may
want a TTL as a backstop (moved here from `plat_nydos_gateway` when it closed).

## Proposed design

### 1. Signing in

- New `src/auth.js` `getAuthToken(config)`: `DMS_AUTH_TOKEN` (or `--token`) if set and not expired; else a cached
  token for this host + email if fresh; else `POST <host>/login` with `DMS_EMAIL` / `DMS_PASSWORD` (env, or the
  `.dmsrc` / `--email`; the password only ever from env or a prompt, never a flag or a file the CLI writes). Cache in
  `~/.config/dms/tokens.json` (0600), keyed host + email. Port of `cr.mjs getToken` (its tests too).
- `dms login [--email]` (prompts for the password on a TTY), `dms logout`, `dms whoami`. Every command that needs
  a token calls `getAuthToken`; existing commands keep working unchanged with `DMS_AUTH_TOKEN`.

### 2. Commands

```
dms plugin installed                          # GET /_dms/plugins/manage: name, versions, current, running, restart needed
dms plugin install <index.json URL>           # POST /_dms/plugins/install; prints what it contributes and asks for, and
                                              #   "server code runs after a restart" when it has one
dms plugin current <name> <version>           # POST /_dms/plugins/:name/current
dms plugin site [--app <app>]                 # GET /_dms/apps/:app/plugins: the site's activations (default: config app)
dms plugin activate <name> [--version <v>] [--accept-permissions] [--app <app>]
                                              # POST …/plugins/set { enabled: true, version }; on 409 newPermissions:
                                              #   list them and exit 2 unless --accept-permissions (on a TTY: ask)
dms plugin deactivate <name> [--app <app>]    # POST …/plugins/set { enabled: false }
```

- Output through the CLI's formatters (`--format json|table`), errors as the server's `{ error }` with the HTTP
  status; exit codes: 0 ok, 1 refused/failed, 2 needs confirmation.
- Writes apply directly, like the admin pages (they're validated and judged by the server; there's nothing to
  preview that `installed` / `site` don't show). `--dry-run` on `install` / `activate` prints the request only.
- `dms plugin install` refuses a non-`index.json` URL client-side, and checks `GET /_dms/plugins/host?app=` first, so
  pointing at a site that isn't its server's hub says so instead of a bare 403.
- Docs: `cli/docs/README.md` "Plugin" section (the whole flow: build → pack → publish the files → install → current →
  restart → activate), and the plugin README template.

### 3. Server: an activation refreshes the server render

`activations.js` (and the `current` route, which changes what a site's activation without a version resolves to)
calls the same change notice the controller's writes send (`createSyncRoutes._notifyChange` → the SSR handler's
`noteChange(app, 'site')`), so routes are rebuilt and browsers get the change live. Test: activate through the route →
the next server render of that app includes the plugin, with no restart.

## Phases

### Phase 1: Sign-in (`getAuthToken`, `dms login/logout/whoami`) — NOT STARTED
### Phase 2: The six `dms plugin` commands, tests against a throwaway dms-server (as `test/plugin.js` does) — NOT STARTED
### Phase 3: Activation change notice (server) + test — NOT STARTED
### Phase 4: Docs; first use on hub.wcdb.fm (wcdb 1.0.1: install, activate, restart, check) — NOT STARTED

## Files requiring changes

| File | Change |
|---|---|
| `packages/dms/cli/src/auth.js` (new) | `getAuthToken`, token cache |
| `packages/dms/cli/src/config.js` | email / token sources |
| `packages/dms/cli/src/commands/plugin.js` | `installed`, `install`, `current`, `site`, `activate`, `deactivate` |
| `packages/dms/cli/src/commands/auth.js` (new) | `login`, `logout`, `whoami` |
| `packages/dms/cli/bin/dms.js` | register the commands |
| `packages/dms/cli/test/plugin.js`, `test/auth.js` (new) | tests |
| `packages/dms/cli/docs/README.md` | Plugin + Auth sections |
| `packages/dms-server/src/plugins/activations.js`, `plugins/routes.js` | change notice on activation / current |
| `packages/dms-server/tests/test-plugin-routes.js` | the render-refresh test |

## Testing checklist

- [ ] `dms login` with `DMS_EMAIL`/`DMS_PASSWORD`: token cached 0600; reused while fresh; re-minted when expired;
      `DMS_AUTH_TOKEN` wins; a wrong password says so and writes nothing.
- [ ] Against a throwaway server: `install` (signed out → 401; signed in → installed, `restartNeeded` reported),
      `installed`, `current`, `site`, `activate` (new permissions → exit 2; `--accept-permissions` → on),
      `deactivate`.
- [ ] Activation refreshes the server render with no restart (Phase 3 test).
- [ ] Live on hub.wcdb.fm: wcdb 1.0.1 installed and activated from the terminal.

## Progress log

- 2026-11-29 — created at the owner's request while installing wcdb on hub.wcdb.fm; split out of
  `dms-plugin-system.md` (which lists `install` in its CLI design), so linked to its initiative `plat_tenant_hub`.
