# Building a static app

**The guide for app authors ships in the package: [`packages/dms/docs/static-apps.md`](../packages/dms/docs/static-apps.md).**
It is what an agent outside this repo reads (`docs_read dms/docs/static-apps.md` through the MCP server), so
keep the manifest, bridge, rules and example there, in one place. This skill adds only what a lab developer
needs on top: setting up the content origin and the CLI.

Design and decisions: `planning/tasks/current/static-app-pattern.md`. Code:
`packages/dms/src/patterns/static_app/`, server side `packages/dms-server/src/app_content/`.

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

