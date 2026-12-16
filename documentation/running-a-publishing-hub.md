# Running a publishing hub

What a multi-tenant dms-server needs so that strangers can sign up, get a site, and publish static apps from a
terminal (`dms publish`) or an agent (the remote MCP connector). The person's side is
`packages/dms/docs/publishing.md`; the design is `planning/tasks/current/publish-to-the-hub.md`. Every variable is
described in full in [dms-server-env.md](./dms-server-env.md).

These are settings notes, not deploy steps: how a particular hub is deployed is its operator's business.

## Settings

| Setting | Value | Why |
|---|---|---|
| `DMS_MULTI_TENANT` and `VITE_DMS_MULTI_TENANT` | `1` | Tenants on subdomains. The `VITE_` twin is read when the client is built, so set it before `npm run build`. |
| `DMS_ROOT_DOMAIN` and `VITE_DMS_ROOT_DOMAIN` | the hub's domain, e.g. `example.org` | Hosts are read as `<tenant>.<root>`. Same build-time note. |
| `DMS_AUTH_MODE` | `enforce` | Sign-up no longer needs anonymous writes (`POST /tenants/signup`), so nothing legitimate depends on `log`. In `log`, anyone can write the hub's own rows. |
| `DMS_APP_CONTENT_ORIGIN` | a template with `{app}` and `{instance}`, e.g. `https://{app}--{instance}.usercontent.example.net` | One origin per static app, so apps can't read each other's browser storage. Prefer a separate registrable domain from the hub's. Without placeholders every app shares one origin. |
| `DMS_PUBLIC_URL` | **unset** | A fixed URL would make every tenant's bare `/mcp` the hub's. Let the proxy pass `X-Forwarded-Host` and `X-Forwarded-Proto`. |
| `SMTP_*` | a working mail server | With mail, a new tenant must confirm their address before publishing. Without it, tenants are marked unverified and can publish. |
| `DMS_SIGNUP_URL` | only if the hub's sign-up page isn't at `<root><DMS_AUTH_PATH>/signup` | What `dms signup` and the MCP's `hub_signup_link` hand out. |
| `DMS_SIGNUP_LIMIT_PER_IP`, `_PER_EMAIL`, `_WINDOW_MINUTES` | defaults 10, 5, 60 | Sign-up limits, stored in the database. |

`@availabs/dms-mcp` must be installed beside dms-server for `/mcp` to exist.

## DNS and certificates

- `*.<root>` for tenants. Tenant names may contain `_`, which some DNS and certificate tooling rejects; check
  yours before opening sign-up.
- The content origin's wildcard (`*.usercontent.example.net` in the example). App labels are one DNS label
  (`<app>--<instance>`, with `_` written `-u` and `-` written `-h`), so a one-level wildcard certificate covers
  every app.

## After setup

- Run `dms-server formats --apply` for the hub's app. Tenant sites are not registered by it yet, so they run on
  the rules stamped on their rows (a known gap, listed in the task).
- Check: a signed-out `dms.data.create` against the hub's site row returns 401.

## Checked locally

The whole flow was run on a local hub (root `localhost`, origins on `*.localhost`, `enforce`): sign-up in a
browser, `dms login` + `dms publish` + a second publish + `dms rollback`, a fresh agent publishing through bare
`/mcp` on the tenant's host, and two tenants' apps isolated from each other (task P6).
