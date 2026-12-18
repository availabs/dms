# Building a static app

**The guide for app authors ships in the `@availabs/dms` package as its `static-apps` doc; a copy is in
[`examples/documentation/static-apps.md`](./examples/documentation/static-apps.md).**
It is what an agent outside this repo reads (`docs_read dms/docs/static-apps.md` through the MCP server), so
the manifest, bridge, rules and example live there, in one place. This skill adds only what a lab developer
needs on top: setting up the content origin and the CLI.

The pattern type is `static_app`; dms-server serves the app files itself (its `app_content` module), on a
separate origin (§1).

## CLI / connector

| Step | CLI (repo or app folder) | Connector tool |
|---|---|---|
| Set up the content origin ([§1](#1-the-server-needs-a-content-origin)) | server config (`DMS_APP_CONTENT_PORT`, `DMS_APP_CONTENT_ORIGIN`) | not through the connector: the server's setup |
| Add the pattern | Admin → Add pattern → Static app, or `dms publish <dir>` (creates it) | `static_app_create { name, base_url }` |
| Write the files | `dms app push <dir> --pattern <p> [--prune] [--dry-run]`; `dms app pull`, `dms app ls` | `static_app_write_file` / `static_app_read_file` / `static_app_delete_file` / `static_app_list_files`; `static_app_push_dir` (local connector only) |
| Check it | — | `static_app_check` |
| Publish a version | `dms publish [dir] [--note]`; `dms releases`, `dms rollback [version]` | `static_app_publish` (ask first), `static_app_releases`, `static_app_rollback` |
| Show it | `dms preview` | `static_app_url`, `static_app_preview`, `page_screenshot { app, file }` |
| Read its records | — | `rows_list { app, kind }`, `rows_get` |

## 1. The server needs a content origin

App files are served from another origin, so an app's scripts can never read the site's sign-in token or
its page. dms-server opens it on `DMS_APP_CONTENT_PORT` (the `dms-server` launcher sets the server's port
+ 1 for a local setup). Behind a proxy, give the public address with `DMS_APP_CONTENT_ORIGIN`
(e.g. `https://apps.example.org`) and route it to that port. Without either, an app page says the server
isn't set up to show apps.

## 2. Add the pattern

Admin → Add pattern → **Static app**. Name and Base URL as for any pattern (e.g. `hello` → `/hello`).
Starting grants: `public` may view the app (`view-app`), signed-in users may use its records (`use-app`).
Site admins may change its files (`edit-app`) and every record (`manage-records`).

## 3. Push it

```bash
dms app push ./hello --pattern Hello --dry-run   # what would change
dms app push ./hello --pattern Hello             # writes {instance}|file rows; --prune deletes the rest
dms app ls --pattern Hello
dms app pull ./copy --pattern Hello
```

Pushing needs `edit-app` on the pattern (a site admin's token). Files are matched by path and skipped
when the sha256 hasn't changed.

## Rows, for tools that write them directly

- `<instance>|file`: `{path, content, encoding: 'utf8'|'base64', mime?, size, sha256}`. The server checks
  the path (relative, no `..`, no `\`), the size (10 MB) and a unique path, and computes `size`,
  `sha256` and `mime` itself.
- `<instance>|record`: `{kind, owner_user_id?, ...app fields}`.

