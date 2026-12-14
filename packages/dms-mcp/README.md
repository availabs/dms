# @availabs/dms-mcp

An MCP server (stdio) that lets an agent work on a DMS app as a signed-in user: it reads the guides the
DMS packages ship, reads the site, and writes the files and reads the data of `static_app` patterns. Every
write is an ordinary row write, judged by the server like the user's own, and marked `agent` in change
history.

## Configure

In the app folder (an app made with `create-dms-app` has this already), `.mcp.json`:

```json
{
  "mcpServers": {
    "dms": { "command": "npx", "args": ["dms-mcp"] }
  }
}
```

The server works on the site the app folder names:

| Setting | From | Default |
|---|---|---|
| host | `DMS_HOST`, `.dmsrc` `host` | `http://127.0.0.1:<PORT from .env, else 3001>` |
| app | `DMS_APP`, `.dmsrc` `app` | `VITE_DMS_APP` in `.env` |
| site type | `DMS_TYPE`, `.dmsrc` `type` | `VITE_DMS_TYPE` in `.env`, else `site` |
| token | `DMS_AUTH_TOKEN` | the session file below |

To point it elsewhere, add `"env": { "DMS_HOST": "http://127.0.0.1:4892" }` to the server's entry.

## Sign-in

The agent never handles a password. `dms_login` returns an address and a code; the user opens the address
in a browser where they are signed in to the site (the auth pattern's `/auth/device` page), checks the code
and approves. `dms_login_status` then reports `approved`, and the token is kept in
`.dms/agent-session.json` in the app folder (mode 0600; `DMS_MCP_SESSION` names another file). The token
is an ordinary session token: it lasts like a browser sign-in, and "Sign out of all devices" ends it.
`dms login` in the CLI uses the same flow and file, and the CLI uses that token when `DMS_AUTH_TOKEN` is
not set.

## Tools

| Tool | What |
|---|---|
| `dms_login`, `dms_login_status`, `dms_logout`, `dms_whoami` | the browser-approval sign-in |
| `docs_list`, `docs_read` | the guides in the installed `@availabs/*` packages and the app's `AGENTS.md` |
| `site_tree`, `pattern_list` | the site and its patterns |
| `static_app_create` | add a `static_app` pattern (needs a site admin's rights) |
| `static_app_list_files`, `static_app_read_file`, `static_app_write_file`, `static_app_delete_file` | one file row |
| `static_app_push_dir` | make an app's files match a local folder |
| `static_app_url` | where to open the app |
| `static_app_check` | check an app before calling it done: manifest, entry, bridge, declared kinds, served |
| `rows_list`, `rows_get` | an app's `record` rows, as the user may read them |

A file is the row `{app instance}|file` with `data = { path, content, encoding, mime, size, sha256 }`;
app data is `{app instance}|record`. A refused write comes back as an error naming the missing permission.

## Device sign-in endpoints (dms-server)

| Route | Body | Answer |
|---|---|---|
| `POST /device/start` | `{ project, client_name?, verification_base? }` | `{ device_code, user_code, verification_url?, verification_path, interval, expires_in }` |
| `POST /device/show` | `{ token, user_code }` | `{ client_name, project, user_code, state, expires_in }` |
| `POST /device/approve` | `{ token, user_code }` | `{ message }` |
| `POST /device/deny` | `{ token, user_code }` | `{ message }` |
| `POST /device/token` | `{ device_code }` | `{ state: 'pending' \| 'slow_down' \| 'denied' \| 'expired' }` or `{ state: 'approved', token, user }` |

Codes last 10 minutes and work once; only a hash of the device code is stored; approve, show and deny need
the user's own session token for the same project.

## Writing a static app

Read `docs_read dms/docs/static-apps.md` first: the manifest (`dms-app.json`), the bridge
(`/_app/_dms/bridge.js`, `dms.rows(kind)`), who may change which records, and a complete example.
Finish with `static_app_check`.
